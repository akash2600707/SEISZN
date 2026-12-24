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
  SHIPROCKET_EMAIL: "api@example.invalid",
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
async function fake(url, opts) {
  const b = opts.body ? JSON.parse(opts.body) : {};
  if (url.endsWith("/auth/login")) return Response.json({ token: "test" });
  if (url.endsWith("/orders/create/adhoc")) {
    parcel = b;
    return Response.json({ order_id: 123, shipment_id: 124 });
  }
  if (url.includes("/seiszn_sales?") && url.includes("unpacked")) {
    if (claimed) return Response.json([]);
    claimed = true;
  }
  if (url.endsWith("/rpc/seiszn_checkout"))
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
assert.equal((await store({ action: "ship", id, grams: 250 })).status, 403);
assert.equal(
  (await store({ action: "ship", id, grams: 250, token })).status,
  200,
);
assert.equal(parcel.weight, 0.25);
assert.deepEqual([parcel.length, parcel.breadth, parcel.height], [25, 30, 5]);
assert.equal(parcel.pickup_location, "seiszn kovur");
assert.equal(parcel.shipping_charges + parcel.sub_total, 468);
assert.equal(
  (await store({ action: "ship", id, grams: 250, token })).status,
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
  id,
  customer,
  method: "Prepaid",
  items: [{ id, qty: 1, price: 379 }],
  total: 438,
});
assert.equal((await paid.json()).gateway, "order_test");
const verify = {
  action: "confirm",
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
