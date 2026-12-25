const env = (k: string) => Deno.env.get(k) || "";
const db = env("SUPABASE_URL") + "/rest/v1/";
const key = env("SUPABASE_SERVICE_ROLE_KEY");
const headers = {
  "content-type": "application/json",
  apikey: key,
  authorization: "Bearer " + key,
};
const cors = {
  "access-control-allow-origin": "https://seiszn.in",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers":
    "authorization, apikey, content-type, x-client-info, x-seiszn-session",
  "cache-control": "no-store",
};
const json = (x: unknown, status = 200) =>
  Response.json(x, { headers: cors, status });
const configured = (...names: string[]) => names.every((k) => !!env(k));
const pay =
  env("RAZORPAY_KEY_ID").startsWith("rzp_live_") &&
  configured(
    "RAZORPAY_KEY_ID",
    "RAZORPAY_KEY_SECRET",
    "RAZORPAY_WEBHOOK_SECRET",
  );
const ship = configured("SHIPROCKET_EMAIL", "SHIPROCKET_PASSWORD");
const bytes = new TextEncoder();
async function signature(secret: string, payload: string, sig: string) {
  if (!secret || !/^([a-f0-9]{2}){32}$/i.test(sig)) return false;
  const k = await crypto.subtle.importKey(
    "raw",
    bytes.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    k,
    Uint8Array.from(sig.match(/../g)!, (x) => parseInt(x, 16)),
    bytes.encode(payload),
  );
}
type Data = Record<string, any>;
const uuid = (v: string) =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    v,
  );
const hash = async (x: string) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes.encode(x))),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
async function data(
  route: string,
  payload?: Data,
  method = payload ? "POST" : "GET",
) {
  const r = await fetch(db + route, {
    method,
    headers: { ...headers, Prefer: "return=representation" },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  if (!r.ok) {
    let x = await r.json();
    throw new Error(x.message === "rate" ? "rate" : "database");
  }
  return r.json();
}
const rpc = (name: string, b: Data) => data("rpc/seiszn_" + name, b);
async function razor(path: string, b?: Data) {
  const r = await fetch("https://api.razorpay.com/v1/" + path, {
    method: b ? "POST" : "GET",
    headers: {
      Authorization:
        "Basic " +
        btoa(env("RAZORPAY_KEY_ID") + ":" + env("RAZORPAY_KEY_SECRET")),
      "content-type": "application/json",
    },
    body: b ? JSON.stringify(b) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw Error("provider");
  return r.json();
}
async function courier(path: string, b: Data, token = "") {
  const r = await fetch("https://apiv2.shiprocket.in/v1/external/" + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(b),
    signal: AbortSignal.timeout(14000),
  });
  if (!r.ok) throw Error("courier");
  return r.json();
}
async function identify(token: string) {
  const r = await fetch(env("SUPABASE_URL") + "/auth/v1/user", {
    headers: { apikey: key, Authorization: "Bearer " + token },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) return null;
  const user = await r.json();
  if (
    !uuid(user.id) ||
    !user.email_confirmed_at ||
    user.is_anonymous ||
    !user.email
  )
    return null;
  return {
    id: user.id,
    admin:
      user.email.toLowerCase() === "admin@seiszn.in" &&
      user.app_metadata?.provider === "email",
  };
}
const saleOf = (o: Data) => [o.seiszn_sales].flat()[0];
const fields =
  "id,status,order_no,awb,courier,total,razorpay_order_id,seiszn_sales!inner(method,account_id,request_id,created_at,last_failure_at,payment_alert)";
const readOrder = async (id: string) =>
  (await data("orders?select=" + fields + "&id=eq." + id))[0];
function summary(o: Data) {
  const s = saleOf(o);
  return {
    id: o.id,
    no: o.order_no,
    status: o.status,
    method: s.method,
    total: o.total,
    awb: o.awb,
    courier: o.courier,
    created: s.created_at,
    expires: Date.parse(s.created_at) + 1800000,
    failed: !!s.last_failure_at,
    review: !!s.payment_alert,
  };
}
// Check the gateway before resuming checkout or releasing reserved inventory.
async function reconcile(o: Data) {
  if (o.status !== "pending" || saleOf(o).method !== "Prepaid")
    return summary(o);
  const expired = Date.now() >= summary(o).expires;
  let waiting = false;
  if (o.razorpay_order_id) {
    if (!pay) throw Error("provider");
    const result = await razor("orders/" + o.razorpay_order_id + "/payments");
    if (!Array.isArray(result.items)) throw Error("provider");
    const payments = result.items.filter(
      (p: Data) => p.order_id === o.razorpay_order_id,
    );
    if (payments.length !== result.items.length) throw Error("provider");
    const captured = payments.find(
      (p: Data) => p.status === "captured" && p.captured,
    );
    if (captured) {
      if (
        captured.currency !== "INR" ||
        captured.amount !== o.total * 100 ||
        !captured.id
      )
        throw Error("provider");
      await rpc("capture", {
        gateway: o.razorpay_order_id,
        pay_id: captured.id,
        paise: captured.amount,
      });
      return summary(await readOrder(o.id));
    }
    waiting = payments.some((p: Data) => p.status !== "failed");
    if (!waiting && payments.length && !saleOf(o).last_failure_at) {
      await data(
        "seiszn_sales?order_id=eq." + o.id,
        { last_failure_at: new Date().toISOString() },
        "PATCH",
      );
    }
  }
  if (expired && !waiting) await rpc("release", { target: o.id });
  return { ...summary(await readOrder(o.id)), waiting };
}
async function expireOrders() {
  const cutoff = new Date(Date.now() - 1800000).toISOString();
  const expired = await data(
    "orders?select=" +
      fields +
      "&status=eq.pending&seiszn_sales.method=eq.Prepaid&seiszn_sales.created_at=lt." +
      cutoff +
      "&order=created_at.asc&limit=10",
  );
  await Promise.allSettled(expired.map(reconcile));
}
async function admin(b: Data) {
  const select =
    "select=id,order_no,status,customer_name,phone,email,address,city,state,pincode,subtotal,shipping,total,created_at,shiprocket_order_id,shiprocket_shipment_id,awb,ship_error,order_items(variant_id,product_title,color,size,price,qty),seiszn_sales!inner(method,fulfillment,payment_alert,last_failure_at,cod_fee)";
  if (b.action === "list") {
    return json({
      orders: await data(
        "orders?" + select + "&order=created_at.desc&limit=100",
      ),
      ship,
    });
  }
  if (!uuid(b.id)) return json({ error: "Invalid order" }, 400);
  if (b.action === "cancel") {
    const order = await readOrder(b.id);
    if (!order || saleOf(order).method !== "COD")
      return json({ error: "Only COD orders can be cancelled here." }, 409);
    return json({ ok: (await rpc("release", { target: b.id })) === 1 });
  }
  if (
    b.action !== "ship" ||
    !ship ||
    !Number.isInteger(b.grams) ||
    b.grams < 10 ||
    b.grams > 30000
  ) {
    return json(
      { error: "Check Shiprocket credentials and packed weight." },
      400,
    );
  }
  const [o] = await data("orders?" + select + "&id=eq." + b.id);
  const sale = Array.isArray(o?.seiszn_sales)
    ? o.seiszn_sales[0]
    : o?.seiszn_sales;
  if (
    !sale ||
    o.shiprocket_order_id ||
    o.status !== (sale.method === "COD" ? "pending" : "paid")
  )
    return json({ error: "Order unavailable" }, 409);
  const auth = await courier("auth/login", {
    email: env("SHIPROCKET_EMAIL"),
    password: env("SHIPROCKET_PASSWORD"),
  });
  if (!auth.token) throw Error("courier");
  const claim = "seiszn_sales?order_id=eq." + b.id;
  if (
    !(
      await data(
        claim + "&fulfillment=eq.unpacked",
        {
          fulfillment: "submitting",
        },
        "PATCH",
      )
    ).length
  ) {
    return json(
      { error: "Shipment already requested. Check Shiprocket." },
      409,
    );
  }
  try {
    const [latest] = await data("orders?select=status&id=eq." + b.id);
    if (latest.status !== o.status) throw Error("changed");
    const parcel = await courier(
      "orders/create/adhoc",
      {
        order_id: o.order_no,
        order_date: new Date(Date.parse(o.created_at) + 19800000)
          .toISOString()
          .slice(0, 16)
          .replace("T", " "),
        pickup_location: env("SHIPROCKET_PICKUP") || "seiszn kovur",
        billing_customer_name: o.customer_name.split(" ")[0],
        billing_last_name: o.customer_name.split(" ").slice(1).join(" "),
        billing_address: o.address,
        billing_city: o.city,
        billing_pincode: o.pincode,
        billing_state: o.state,
        billing_country: "India",
        billing_email: o.email,
        billing_phone: o.phone,
        shipping_is_billing: true,
        order_items: o.order_items.map((i: Data) => ({
          name: [i.product_title, i.color, i.size].filter(Boolean).join(" / "),
          sku: i.variant_id,
          units: i.qty,
          selling_price: i.price,
        })),
        payment_method: sale.method,
        shipping_charges: o.shipping,
        sub_total: o.subtotal,
        length: 25,
        breadth: 30,
        height: 5,
        weight: b.grams / 1000,
      },
      auth.token,
    );
    if (!parcel.order_id || !parcel.shipment_id) throw Error("courier");
    await data(
      "orders?id=eq." + b.id,
      {
        shiprocket_order_id: String(parcel.order_id),
        shiprocket_shipment_id: String(parcel.shipment_id),
        ship_error: null,
      },
      "PATCH",
    );
    await data(claim, { fulfillment: "submitted" }, "PATCH");
    return json({ ok: true });
  } catch {
    await data(claim, { fulfillment: "review" }, "PATCH");
    return json(
      {
        error:
          "Check Shiprocket for this order before retrying. Automatic retry blocked.",
      },
      409,
    );
  }
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    if (req.method === "GET") {
      const task = expireOrders().catch(() => {});
      const runtime = (globalThis as any).EdgeRuntime;
      if (runtime?.waitUntil) runtime.waitUntil(task);
      else await task;
      return json({ cod: true, prepaid: pay, ship });
    }
    if (
      req.method !== "POST" ||
      !req.headers.get("content-type")?.includes("application/json")
    )
      return json({ error: "JSON required" }, 400);
    const raw = await req.text();
    if (raw.length > 12000) return json({ error: "Too large" }, 413);
    const b = JSON.parse(raw);
    const token = req.headers.get("x-seiszn-session");
    const user = token ? await identify(token) : null;
    if (token && !user)
      return json({ error: "Session expired. Sign in again." }, 401);
    if (["list", "ship", "cancel"].includes(b.action)) {
      if (!user?.admin)
        return json(
          { error: "Sign in with the verified store administrator account." },
          403,
        );
      return await admin(b);
    }
    if (b.action === "history") {
      if (!user) return json({ error: "Sign in to see your orders." }, 401);
      const rows = await data(
        "orders?select=" +
          fields +
          "&seiszn_sales.account_id=eq." +
          user.id +
          "&order=created_at.desc&limit=100",
      );
      return json({
        orders: rows
          .filter((o: Data) => saleOf(o)?.account_id === user.id)
          .map(summary),
      });
    }
    if (["status", "resume", "confirm"].includes(b.action)) {
      if (!uuid(b.id)) return json({ error: "Invalid order" }, 400);
      const o = await readOrder(b.id);
      const sale = o && saleOf(o);
      if (
        !sale ||
        (sale.account_id && sale.account_id !== user?.id) ||
        (!sale.account_id &&
          b.action === "resume" &&
          sale.request_id !== b.requestId)
      )
        return json({ error: "Order unavailable" }, 404);
      if (b.action !== "confirm") {
        const state = await reconcile(o);
        if (
          b.action === "resume" &&
          state.method === "Prepaid" &&
          state.status === "pending" &&
          !state.review &&
          !state.waiting &&
          state.expires > Date.now() &&
          o.razorpay_order_id &&
          pay
        )
          return json({
            ...state,
            gateway: o.razorpay_order_id,
            publicKey: env("RAZORPAY_KEY_ID"),
          });
        return json(state);
      }
      if (
        !pay ||
        !o.razorpay_order_id ||
        !/^pay_[a-zA-Z0-9]+$/.test(b.payment) ||
        !(await signature(
          env("RAZORPAY_KEY_SECRET"),
          o.razorpay_order_id + "|" + b.payment,
          b.signature,
        ))
      )
        return json({ error: "Payment verification failed" }, 400);
      const p = await razor("payments/" + b.payment);
      if (
        !p.captured ||
        p.status !== "captured" ||
        p.currency !== "INR" ||
        p.order_id !== o.razorpay_order_id ||
        p.amount !== o.total * 100
      ) {
        return json(
          {
            error: "Payment awaiting confirmation. Check My orders.",
          },
          409,
        );
      }
      return json({
        status: await rpc("capture", {
          gateway: p.order_id,
          pay_id: p.id,
          paise: p.amount,
        }),
      });
    }
    const c = b.customer;
    if (
      b.action !== "checkout" ||
      !uuid(b.id) ||
      !["COD", "Prepaid"].includes(b.method) ||
      !c ||
      !["name", "phone", "email", "address", "city", "state", "pincode"].every(
        (k) =>
          typeof c[k] === "string" &&
          c[k].trim().length >= 2 &&
          c[k].length <= 180,
      ) ||
      !/^\S+@\S+\.\S+$/.test(c.email) ||
      !Array.isArray(b.items) ||
      !b.items.length ||
      b.items.length > 20 ||
      !b.items.every(
        (x: Data) =>
          uuid(x.id) && Number.isInteger(x.qty) && Number.isInteger(x.price),
      )
    ) {
      return json({ error: "Check the address, email and bag." }, 400);
    }
    if (b.method === "Prepaid" && !pay) {
      return json({ error: "Online payments unavailable" }, 409);
    }
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0] || c.phone;
    const source_key = await hash(key + ":" + ip);
    b.account_id = user?.id ?? null;
    const o = await rpc("checkout", { b, source_key });
    if (o.status === "cancelled" || o.status === "failed") {
      return json(
        {
          error: "Order expired. Refresh and try again.",
          reset: true,
        },
        409,
      );
    }
    if (b.method === "Prepaid" && o.status === "pending") {
      if (o.repeat && o.gateway) {
        const state = await reconcile(await readOrder(o.id));
        if (state.status === "paid") return json(state);
        if (state.status !== "pending")
          return json(
            { error: "Reservation expired. Check the bag again.", reset: true },
            409,
          );
        if (state.waiting || state.review)
          return json(
            {
              error:
                "Payment is processing. Refresh My orders before trying again.",
            },
            409,
          );
      }
      if (!o.gateway && o.repeat) {
        return json(
          {
            error: "Payment setup pending. Check My orders before retrying.",
          },
          409,
        );
      }
      if (!o.gateway) {
        try {
          const payment = await razor("orders", {
            amount: o.total * 100,
            currency: "INR",
            receipt: o.no,
          });
          if (!payment.id || payment.amount !== o.total * 100) {
            throw Error("provider");
          }
          await data(
            "orders?id=eq." + o.id,
            { razorpay_order_id: payment.id },
            "PATCH",
          );
          o.gateway = payment.id;
        } catch {
          await rpc("release", { target: o.id });
          return json(
            {
              error: "Unable to start payment. Try again.",
              reset: true,
            },
            502,
          );
        }
      }
      o.publicKey = env("RAZORPAY_KEY_ID");
    }
    return json(o);
  } catch (e) {
    if (e instanceof Error && e.message === "provider")
      return json(
        {
          error:
            "Payment status unavailable. Refresh My orders before retrying.",
        },
        503,
      );
    if (e instanceof Error && e.message === "rate") {
      return json(
        { error: "Too many orders. Please wait or contact SEISZN." },
        429,
      );
    }
    return json(
      {
        error:
          "Unable to confirm. Check price, availability and details before retrying.",
      },
      409,
    );
  }
});
