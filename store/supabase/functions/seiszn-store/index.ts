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
const shipEmail = env("SHIPROCKET_EMAIL").trim() || "shiprocketapi@seiszn.in";
const ship = configured("SHIPROCKET_PASSWORD");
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
    if (
      x.code === "23505" &&
      String(x.message).includes("seiszn_unique_variant_sku")
    )
      throw new Error("duplicate_sku");
    throw new Error(
      ["rate", "choice"].includes(x.message) ? x.message : "database",
    );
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
const pickupName = env("SHIPROCKET_PICKUP").trim() || "home";
async function courier(path: string, b?: Data, token = "") {
  const r = await fetch("https://apiv2.shiprocket.in/v1/external/" + path, {
    method: b ? "POST" : "GET",
    redirect: "error",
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
async function shiprocketConnection() {
  if (!ship)
    return {
      error: "Save SHIPROCKET_PASSWORD in Supabase Edge Function Secrets.",
    };
  let token: string;
  try {
    const auth = await courier("auth/login", {
      email: shipEmail,
      password: env("SHIPROCKET_PASSWORD"),
    });
    if (!auth || typeof auth.token !== "string" || !auth.token) throw Error();
    token = auth.token;
  } catch {
    return {
      error:
        "Could not sign in to Shiprocket. Check the API user credentials and retry.",
    };
  }
  try {
    const result = await courier("settings/company/pickup", undefined, token);
    const rows =
      result?.data?.shipping_address ??
      result?.data?.pickup_locations ??
      result?.data;
    if (!Array.isArray(rows)) throw Error();
    const normalize = (name: string) =>
      name.trim().toLowerCase().replace(/\s+/g, " ");
    const hits = rows.filter(
      (p: Data) =>
        typeof p?.pickup_location === "string" &&
        normalize(p.pickup_location) === normalize(pickupName),
    );
    if (hits.length !== 1)
      return {
        error:
          "Check the pickup nickname in Shiprocket. Expected one location matching “" +
          pickupName +
          "”.",
      };
    const pickup = hits[0];
    const disabled = (v: unknown) =>
      [0, "0", false, "inactive", "disabled"].includes(v as any);
    if (
      disabled(pickup.status) ||
      disabled(pickup.is_active) ||
      disabled(pickup.is_address_verified)
    )
      return {
        error:
          "Activate and verify the pickup address in Shiprocket before dispatch.",
      };
    return { token, location: pickup.pickup_location as string };
  } catch {
    return {
      error:
        "Signed in, but could not read pickup locations. Check Shiprocket API access and retry.",
    };
  }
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
  // Read claims only after the Auth server has validated this exact JWT.
  let claims;
  try {
    const raw = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    claims = JSON.parse(atob(raw));
  } catch {
    return null;
  }
  if (!uuid(claims.session_id) || claims.sub !== user.id) return null;
  const access = await rpc("access", { uid: user.id, sid: claims.session_id });
  if (!access) return null;
  return {
    id: user.id,
    mfa: access.mfa === true,
    step: access.mfa === true && (!access.strong || claims.aal !== "aal2"),
    admin:
      access.owner === true &&
      user.email.toLowerCase() === "admin@seiszn.in" &&
      user.app_metadata?.provider === "email",
  };
}
const saleOf = (o: Data) => [o.seiszn_sales].flat()[0];
const fields =
  "id,status,order_no,awb,courier,total,subtotal,shipping,razorpay_order_id,order_items(product_title,variant_id,size,color,price,qty),seiszn_sales!inner(method,account_id,request_id,created_at,last_failure_at,payment_alert,cod_fee,sent_at,delivered_at,case_kind,case_state,case_reply)";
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
    subtotal: o.subtotal,
    shipping: o.shipping - (s.cod_fee || 0),
    fee: s.cod_fee || 0,
    items: o.order_items,
    shipped: s.sent_at,
    delivered: s.delivered_at,
    request: s.case_kind,
    requestState: s.case_state,
    reply: s.case_reply,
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
const operations = [
  "cancel",
  "deliver",
  "dispatch",
  "note",
  "inventory",
  "product",
  "newStyle",
  "caseUpdate",
];
function validChange(b: Data) {
  const str = (v: unknown, n: number, min = 0) =>
    typeof v === "string" &&
    v.trim().length >= min &&
    v.length <= n &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v);
  const number = (v: number, min: number, max: number) =>
    Number.isSafeInteger(v) && v >= min && v <= max;
  const item = number(b.price, 1, 99999) && number(b.stock, 0, 9999);
  const style = str(b.title, 180, 2) && str(b.description, 4000);
  if (!uuid(b.id)) return false;
  switch (b.action) {
    case "inventory":
      return (
        item &&
        (!("sku" in b) ||
          (str(b.sku, 48, 1) &&
            /^[a-z0-9_-]+$/i.test(b.sku) &&
            str(b.oldSku, 48))) &&
        str(b.link, 700) &&
        (!b.link || /^https:\/\/(www\.)?meesho\.com\/[^\s\\]+$/i.test(b.link))
      );
    case "product":
      return style && typeof b.active === "boolean";
    case "newStyle":
      return (
        item &&
        style &&
        ["Dress", "Top", "Tunic", "Co-ord Set", "Shrug"].includes(b.category) &&
        str(b.color, 60, 2) &&
        str(b.size, 12, 1) &&
        str(b.sku, 48, 1) &&
        /^[a-z0-9_-]+$/i.test(b.sku) &&
        str(b.file, 220, 4) &&
        /^[a-z0-9_-][a-zA-Z0-9._ -]+\.(jpg|jpeg|png|webp)$/i.test(b.file) &&
        [b.bust, b.waist, b.length].every(
          (n) =>
            typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 150,
        )
      );
    case "dispatch":
      return (
        str(b.courier, 60, 2) &&
        str(b.awb, 60, 4) &&
        /^[a-zA-Z0-9-]+$/.test(b.awb)
      );
    case "caseUpdate":
      return (
        ["Return approved", "Received", "Declined", "Refund recorded"].includes(
          b.next,
        ) &&
        str(b.reply, 400, 3) &&
        (b.next !== "Refund recorded" ||
          (str(b.reference, 80, 4) && b.completed === true))
      );
    case "note":
      return str(b.note, 600);
    case "cancel":
    case "deliver":
      return true;
    default:
      return false;
  }
}
async function admin(b: Data, user: Data) {
  const select =
    "select=id,order_no,status,customer_name,phone,email,address,city,state,pincode,subtotal,shipping,total,created_at,shiprocket_order_id,shiprocket_shipment_id,awb,courier,paid_at,ship_error,order_items(variant_id,sku,product_title,color,size,price,qty),seiszn_sales!inner(method,fulfillment,payment_alert,last_failure_at,cod_fee,admin_note,case_kind,case_at,case_state,case_reply,refund_ref,sent_at,delivered_at,selection_at)";
  if (b.action === "shipCheck") {
    const check = await shiprocketConnection();
    if (!check.token) return json({ error: check.error }, 409);
    return json({ ok: true, pickup: check.location });
  }
  if (b.action === "list") {
    const offset =
      Number.isSafeInteger(b.offset) && b.offset > 0 && b.offset < 100000
        ? b.offset
        : 0;
    const rows = await data(
      "orders?" +
        select.replace(
          "phone,email,address,city,state,pincode,",
          "phone,city,",
        ) +
        "&order=created_at.desc,id.desc&limit=101&offset=" +
        offset,
    );
    const orders = await Promise.all(
      rows.slice(0, 100).map(async (row: Data) => {
        const { phone, ...safe } = row;
        return {
          ...safe,
          customerKey: await hash(key + ":customer:" + (phone || row.id)),
        };
      }),
    );
    return json({
      orders,
      more: rows.length > 100,
      ship,
      pickup: pickupName,
      pay,
      mfa: user.mfa,
      mail: configured("GMAIL_USER", "GMAIL_APP_PASSWORD"),
      hookSecret: configured("SEND_EMAIL_HOOK_SECRET"),
    });
  }
  if (b.action === "stockroom")
    return json({
      products: await data(
        "products?select=id,title,description,type,active,variants(id,sku,color,size,price,stock,meesho_url,image_file)&order=title.asc",
      ),
    });
  if (b.action === "activity")
    return json({
      events: await data(
        "admin_activity?select=action,summary,created_at&action=like.store.*&order=created_at.desc&limit=100",
      ),
    });
  if (!uuid(b.id)) return json({ error: "Invalid selection." }, 400);
  if (b.action === "orderMail") {
    const events = await rpc("order_mail", { target: b.id, actor_id: user.id });
    return json({ events });
  }
  if (b.action === "address") {
    const [detail] = await data(
      "orders?select=phone,email,address,state,pincode,seiszn_sales!inner(method)&id=eq." +
        b.id,
    );
    return detail ? json(detail) : json({ error: "Order unavailable." }, 404);
  }
  if (operations.includes(b.action)) {
    if (!validChange(b))
      return json({ error: "Check the details before saving." }, 400);
    let ok;
    try {
      ok = await rpc("operate", { actor_id: user.id, b });
    } catch (err) {
      if (err instanceof Error && err.message === "duplicate_sku")
        return json(
          {
            error:
              "That SKU belongs to another variant. Choose a different SKU.",
          },
          409,
        );
      throw err;
    }
    return ok
      ? json({ ok })
      : json(
          {
            error: "Details changed or action unavailable. Refresh and review.",
          },
          409,
        );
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
    sale.payment_alert ||
    sale.case_state === "Requested" ||
    o.status !== (sale.method === "COD" ? "pending" : "paid")
  )
    return json({ error: "Order unavailable" }, 409);
  const auth = await shiprocketConnection();
  if (!auth.token) return json({ error: auth.error }, 409);
  const claim = "seiszn_sales?order_id=eq." + b.id;
  if (
    !(
      await data(
        claim +
          "&fulfillment=eq.unpacked&payment_alert=is.null&or=(case_state.is.null,case_state.eq.Declined)",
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
        pickup_location: auth.location,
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
          sku: i.sku || i.variant_id,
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
    if (user?.step)
      return json(
        {
          error: "Complete two-step verification before continuing.",
          mfa: true,
        },
        403,
      );
    if (
      [
        "list",
        "address",
        "stockroom",
        "orderMail",
        "activity",
        "ship",
        "shipCheck",
        ...operations,
      ].includes(b.action)
    ) {
      if (!user?.admin)
        return json(
          { error: "Sign in with the verified store administrator account." },
          403,
        );
      return await admin(b, user);
    }
    if (b.action === "requestCase") {
      if (
        !uuid(b.id) ||
        ![
          "Wrong item",
          "Damaged item",
          "Defective item",
          "Cancellation",
        ].includes(b.kind)
      )
        return json({ error: "Invalid request." }, 400);
      const ok = await rpc("request_case", {
        target: b.id,
        uid: user?.id || null,
        receipt: uuid(b.requestId) ? b.requestId : null,
        kind: b.kind,
      });
      return ok
        ? json({ ok })
        : json(
            {
              error:
                "Request unavailable. Refresh the order or contact support.",
            },
            409,
          );
    }
    if (b.action === "lastAddress") {
      if (!user) return json({ error: "Sign in to continue." }, 401);
      const [a] = await data(
        "orders?select=name:customer_name,phone,address,city,state,pincode,seiszn_sales!inner(account_id)&seiszn_sales.account_id=eq." +
          user.id +
          "&status=neq.cancelled&order=created_at.desc&limit=1",
      );
      if (!a || saleOf(a)?.account_id !== user.id)
        return json({ address: null });
      delete a.seiszn_sales;
      return json({ address: a });
    }
    if (b.action === "guestHistory") {
      if (
        !Array.isArray(b.receipts) ||
        !b.receipts.length ||
        b.receipts.length > 30 ||
        !b.receipts.every((g: Data) => uuid(g?.id) && uuid(g?.requestId))
      )
        return json({ error: "Invalid receipt" }, 400);
      const rows = await data(
        "orders?select=" +
          fields +
          "&id=in.(" +
          b.receipts.map((g: Data) => g.id).join(",") +
          ")&seiszn_sales.account_id=is.null",
      );
      return json({
        orders: rows
          .filter(
            (o: Data) =>
              !saleOf(o)?.account_id &&
              b.receipts.some(
                (g: Data) =>
                  g.id === o.id && g.requestId === saleOf(o)?.request_id,
              ),
          )
          .map(summary),
      });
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
          (!uuid(b.requestId) || sale.request_id !== b.requestId))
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
      !/^[a-zA-Z0-9._%+'-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}$/.test(c.email) ||
      !/^[6-9][0-9]{9}$/.test(c.phone) ||
      !/^[1-9][0-9]{5}$/.test(c.pincode) ||
      Object.values(c).some(
        (v) => typeof v !== "string" || /[\u0000-\u001f]/.test(v as string),
      ) ||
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
    if (b.selectionConfirmed !== true)
      return json(
        { error: "Refresh the shop and confirm your size and colour." },
        409,
      );
    const o = await rpc("selection", { b, source_key });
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
    if (e instanceof Error && e.message === "choice")
      return json(
        {
          error:
            "Size or colour changed. Reopen your bag and check your selection.",
          reset: true,
        },
        409,
      );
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
