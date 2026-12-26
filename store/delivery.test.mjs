import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import assert from "node:assert/strict";

const source = stripTypeScriptTypes(
  readFileSync("supabase/functions/seiszn-delivery/index.ts", "utf8"),
);
let handle,
  logins = 0,
  quotes = 0;
const fake = async (url, opts) => {
  const target = new URL(url);
  assert.equal(target.hostname, "apiv2.shiprocket.in");
  if (url.endsWith("/auth/login")) {
    logins++;
    return Response.json({ token: "test" });
  }
  assert.equal(opts.headers.authorization, "Bearer test");
  if (url.endsWith("settings/company/pickup"))
    return Response.json({
      data: {
        shipping_address: [
          {
            pickup_location: "Home",
            pin_code: "600128",
            status: 1,
            is_address_verified: 1,
          },
        ],
      },
    });
  assert.ok(target.pathname.endsWith("/courier/serviceability/"));
  const q = target.searchParams;
  assert.equal(q.get("pickup_postcode"), "600128");
  assert.equal(q.get("weight"), "1");
  quotes++;
  if (q.get("delivery_postcode") === "777777")
    return new Response(null, { status: 503 });
  const rows =
    q.get("delivery_postcode") === "999999"
      ? []
      : [
          { cod: 0, estimated_delivery_days: "1" },
          { cod: 1, estimated_delivery_days: "3" },
          { cod: 1, blocked: true, estimated_delivery_days: "9" },
        ];
  return Response.json({ data: { available_courier_companies: rows } });
};
class TestDate extends Date {
  static now() {
    return Date.parse("2026-12-25T22:30:00Z");
  }
}
Function(
  "Deno",
  "fetch",
  "Date",
  source,
)(
  {
    env: { get: (name) => (name === "SHIPROCKET_PASSWORD" ? "fixture" : "") },
    serve: (f) => (handle = f),
  },
  fake,
  TestDate,
);
const call = async (
  pin,
  cod = false,
  units = 2,
  origin = "https://seiszn.in",
) =>
  handle(
    new Request("https://test.invalid", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ pin, cod, units }),
    }),
  );
assert.equal((await call("012345")).status, 400);
assert.equal((await call("600001", false, -1)).status, 400);
assert.equal(
  (await call("600001", false, 2, "https://invalid.test")).status,
  403,
);
assert.equal(logins, 0);
assert.deepEqual(await (await call("600001")).json(), {
  status: "estimate",
  from: "2026-12-29",
  to: "2027-01-01",
});
await call("600001");
assert.equal(quotes, 1);
assert.deepEqual(await (await call("600001", true)).json(), {
  status: "estimate",
  from: "2026-12-31",
  to: "2027-01-01",
});
assert.equal(logins, 1);
assert.deepEqual(await (await call("999999")).json(), { status: "no_quote" });
assert.equal((await call("777777")).status, 503);
for (let i = 0; i < 12; i++) await call(String(500000 + i));
assert.equal((await call("600007")).status, 429);
console.log(
  "PASS delivery estimates, validation, weekend/year rollover, cache, COD filtering, rate limit and outage",
);
