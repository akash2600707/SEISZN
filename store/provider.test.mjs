import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { charge } from "./lib/live.js";
const key = "fixture-only",
  token = "x".repeat(36);
const settings = {
  SEISZN_ADMIN_TOKEN: token,
  SUPABASE_URL: "https://local.invalid",
  SUPABASE_SERVICE_ROLE_KEY: key,
  SHIPROCKET_PASSWORD: key,
  RAZORPAY_KEY_ID: "rzp_live_fixture",
  RAZORPAY_KEY_SECRET: key,
  RAZORPAY_WEBHOOK_SECRET: key,
};
const id = crypto.randomUUID();
const order = {
  id,
  order_no: "SZTEST",
  status: "pending",
  customer_name: "Local Test",
  created_at: new Date().toISOString(),
  seiszn_sales: { method: "COD" },
  subtotal: 379,
  total: 468,
  shipping: 89,
  order_items: [
    { qty: 1, product_title: "Top", variant_id: id, size: "M", price: 379 },
  ],
};
const sign = (s) => createHmac("sha256", key).update(s).digest("hex");
let pickup = "home";
let parcel,
  confirmed = 0,
  claimed = false;
const payment = {
  id: "pay_test",
  order_id: "order_test",
  amount: 43800,
  captured: true,
  currency: "INR",
  status: "captured",
};
let account = null,
  attempts = [],
  failureWritten = false,
  requester;
const jwt = (role) =>
  role +
  "." +
  Buffer.from(
    JSON.stringify({ sub: id, session_id: id, aal: "aal1" }),
  ).toString("base64url") +
  ".fixture";
let mfa = false,
  revoked = false;
const session = { "x-seiszn-session": jwt("customer") };
const adminSession = { "x-seiszn-session": jwt("owner") };
const requestId = crypto.randomUUID();
async function fake(url, opts) {
  if (url.endsWith("/auth/v1/user")) {
    const role = opts.headers.Authorization.split(" ")[1].split(".")[0];
    return Response.json({
      id,
      email:
        role === "customer" ? "customer@example.invalid" : "admin@seiszn.in",
      app_metadata: { provider: "email" },
      email_confirmed_at: role === "unverified" ? null : "today",
    });
  }
  if (url.endsWith("/v1/orders/order_test/payments"))
    return Response.json({ items: attempts });
  if (url.includes("seiszn_sales?method=eq.Prepaid")) {
    failureWritten = true;
    return Response.json([]);
  }

  if (url.endsWith("/rpc/seiszn_access"))
    return Response.json(revoked ? null : { owner: true, mfa, strong: false });
  const b = opts.body ? JSON.parse(opts.body) : {};
  if (url.endsWith("/auth/login")) {
    assert.equal(b.email, "shiprocketapi@seiszn.in");
    return Response.json({ token: "test" });
  }
  if (url.endsWith("/settings/company/pickup")) {
    assert.equal(opts.method, "GET");
    assert.equal(opts.headers.authorization, "Bearer test");
    return Response.json({
      data: {
        shipping_address: [
          { pickup_location: pickup, status: 1, is_address_verified: 1 },
        ],
      },
    });
  }
  if (url.endsWith("/orders/create/adhoc")) {
    parcel = b;
    return Response.json({ order_id: 123, shipment_id: 124 });
  }
  if (url.includes("/seiszn_sales?") && url.includes("unpacked")) {
    if (claimed) return Response.json([]);
    claimed = true;
  }
  if (url.endsWith("/rpc/seiszn_selection")) requester = b.b.account_id;
  if (url.endsWith("/rpc/seiszn_selection"))
    return Response.json({ id, no: "SZTEST", total: 438, status: "pending" });
  if (url.endsWith("/rpc/seiszn_capture")) {
    assert.equal(b.paise, 43800);
    confirmed++;
    return Response.json("paid");
  }
  if (url.endsWith("/v1/orders")) {
    assert.equal(b.amount, 43800);
    return Response.json({ id: "order_test", amount: b.amount });
  }
  if (url.endsWith("/v1/payments/pay_test")) return Response.json(payment);
  if (url.includes("/orders?select=id,status,order_no"))
    return Response.json([
      {
        ...order,
        total: 438,
        razorpay_order_id: "order_test",
        seiszn_sales: {
          account_id: account,
          request_id: requestId,
          created_at: new Date().toISOString(),
          method: "Prepaid",
        },
      },
    ]);
  if (url.includes("/orders?select="))
    return Response.json([
      { ...order, total: 438, razorpay_order_id: "order_test" },
    ]);
  if (opts.method === "PATCH") return Response.json([{}]);
  throw Error(url);
}
function fixture(name) {
  const src = stripTypeScriptTypes(
    readFileSync("supabase/functions/" + name + "/index.ts", "utf8"),
  );
  let handle;
  Function(
    "Deno",
    "fetch",
    src,
  )({ env: { get: (k) => settings[k] }, serve: (f) => (handle = f) }, fake);
  return (b, headers = {}) =>
    handle(
      new Request("https://local.invalid", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(b),
      }),
    );
}
const store = fixture("seiszn-store");
assert.equal((await store({ action: "shipCheck" })).status, 403);
assert.deepEqual(
  await (await store({ action: "shipCheck" }, adminSession)).json(),
  { ok: true, pickup },
);
pickup = "Other location";
assert.equal((await store({ action: "shipCheck" }, adminSession)).status, 409);
assert.equal(
  (await store({ action: "ship", id, grams: 250 }, adminSession)).status,
  409,
);
assert.equal(parcel, undefined);
assert.equal(claimed, false);
pickup = "home";
console.log(
  "PASS admin-only Shiprocket check, no secrets returned, wrong pickup blocks submission",
);
assert.equal((await store({ action: "ship", id, grams: 250 })).status, 403);
assert.equal(
  (await store({ action: "ship", id, grams: 250 }, adminSession)).status,
  200,
);
assert.equal(parcel.weight, 0.25);
assert.deepEqual([parcel.length, parcel.breadth, parcel.height], [25, 30, 5]);
assert.equal(parcel.pickup_location, "home");
assert.equal(parcel.shipping_charges + parcel.sub_total, 468);
assert.equal(
  (await store({ action: "ship", id, grams: 250 }, adminSession)).status,
  409,
);
const customer = {
  name: "Local Test",
  email: "test@example.invalid",
  phone: "9000000000",
  address: "Example",
  city: "Chennai",
  state: "Tamil Nadu",
  pincode: "600001",
};
const paid = await store({
  action: "checkout",
  selectionConfirmed: true,
  account_id: id,
  id,
  customer,
  method: "Prepaid",
  items: [{ id, qty: 1, price: 379 }],
  total: 438,
});
assert.equal((await paid.json()).gateway, "order_test");
const verify = {
  action: "confirm",
  requestId,
  id,
  payment: "pay_test",
  signature: sign("order_test|pay_test"),
};
assert.equal((await store({ ...verify, signature: "wrong" })).status, 400);
assert.equal((await store(verify)).status, 200);
const hook = fixture("seiszn-payment");
const event = {
  event: "payment.captured",
  payload: { payment: { entity: payment } },
};
assert.equal((await hook(event)).status, 401);
assert.equal(
  (await hook(event, { "x-razorpay-signature": sign(JSON.stringify(event)) }))
    .status,
  200,
);
assert.equal(confirmed, 2);
assert.equal(charge(998, true).total, 1087);
assert.equal(charge(999, true).total, 1029);
assert.equal(charge(999, false).total, 999);
console.log(
  "PASS: mocked Shiprocket order & duplicate protection, Razorpay order, capture & webhook verification, shipping thresholds",
);

assert.equal(requester, null);
assert.equal((await store({ action: "list", token })).status, 403);
assert.equal((await store({ action: "list" }, session)).status, 403);
assert.equal(
  (await store({ action: "list" }, { "x-seiszn-session": "unverified" }))
    .status,
  401,
);
assert.equal((await store({ action: "list" }, adminSession)).status, 200);
assert.equal((await store({ action: "history" })).status, 401);
assert.equal((await store({ action: "resume", id })).status, 404);
const again = { action: "resume", id, requestId };
assert.equal((await (await store(again)).json()).gateway, "order_test");
account = crypto.randomUUID();
assert.equal((await store(again, session)).status, 404);
assert.equal((await store({ action: "status", id })).status, 404);
assert.equal(
  (await (await store({ action: "history" }, session)).json()).orders.length,
  0,
);
account = id;
assert.equal(
  (await (await store({ action: "history" }, session)).json()).orders.length,
  1,
);
attempts = [{ ...payment, status: "authorized", captured: false }];
const waiting = await (await store(again, session)).json();
assert.equal(waiting.waiting, true);
assert.equal(waiting.gateway, undefined);
attempts = [{ ...payment, status: "failed", captured: false }];
assert.equal(
  (await (await store(again, session)).json()).gateway,
  "order_test",
);
const failed = {
  event: "payment.failed",
  payload: { payment: { entity: attempts[0] } },
};
assert.equal(
  (await hook(failed, { "x-razorpay-signature": sign(JSON.stringify(failed)) }))
    .status,
  200,
);
assert.ok(failureWritten);
console.log(
  "PASS: account ownership, verified administrator only, pending and failed payment retry, failed webhook",
);

assert.equal(
  (
    await store(
      { action: "inventory", id, price: 0, stock: 10, link: "" },
      adminSession,
    )
  ).status,
  400,
);
assert.equal(
  (
    await store(
      {
        action: "inventory",
        id,
        price: 99,
        stock: 10,
        link: "https://meesho.com.evil.invalid/foo",
      },
      adminSession,
    )
  ).status,
  400,
);
for (const action of [
  "activity",
  "address",
  "stockroom",
  "orderMail",
  "dispatch",
  "caseUpdate",
  "cancel",
  "product",
  "inventory",
  "newStyle",
  "note",
  "deliver",
]) {
  assert.equal((await store({ action, id }, session)).status, 403);
}
account = null;
assert.equal((await store({ action: "status", id })).status, 404);
assert.equal(
  (await store({ ...verify, requestId: crypto.randomUUID() })).status,
  404,
);
mfa = true;
assert.equal((await store({ action: "list" }, adminSession)).status, 403);
mfa = false;
revoked = true;
assert.equal((await store({ action: "list" }, adminSession)).status, 401);
console.log(
  "PASS private admin routes, guest receipt checks, revoked sessions and MFA",
);
