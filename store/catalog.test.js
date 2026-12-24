import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { catalogue, pack, marketplace, fits } from "./lib/catalog.js";
import rows from "./lib/snapshot.json" with { type: "json" };
import { authorized, checkout } from "./lib/server.js";
const products = catalogue(rows);
test("each photographed option has a unique variant and local image", () => {
  assert.equal(products.length, 17);
  assert.equal(new Set(products.map((v) => v.id)).size, 17);
  assert.equal(new Set(products.map((v) => v.group)).size, 16);
  for (const v of products) assert.ok(existsSync("public" + v.img));
});
test("fit requires a matching size chart and considers ease", () => {
  assert.ok(fits(products[0], { Bust: 32, ease: 2, Length: 24 }));
  assert.ok(!fits(products[0], { Bust: 36, ease: 2 }));
  assert.ok(
    !fits(
      products.find((v) => v.code === 30),
      { Bust: 36, ease: 0 },
    ),
  );
});
test("only the specific enabled colour gets a marketplace button", () => {
  let v = products.find((p) => p.code === 29);
  for (const url of [
    "javascript:void(0)",
    "https://www.meesho.com.example.org/p/x",
    "https://meesho.com",
    "http://meesho.com/p/x",
  ])
    assert.equal(marketplace(url), null);
  const url = "https://www.meesho.com/test/p/example";
  for (const enabled of [true, false])
    assert.deepEqual(
      catalogue(rows, { [v.id]: { enabled, url } })
        .filter((p) => p.url)
        .map((p) => p.id),
      enabled ? [v.id] : [],
    );
});
test("checkout validates stock, price, quantities and duplicate variants", () => {
  const item = { id: products[0].id, qty: 1, price: 379 };
  assert.equal(pack([item], products).total, 379);
  for (const lines of [
    [],
    [item, item],
    [{ ...item, price: 1 }],
    [{ ...item, qty: 2 }],
    [{ ...item, qty: 0 }],
    [{ ...item, qty: -1 }],
    [{ ...item, qty: 0.5 }],
  ])
    assert.throws(() => pack(lines, products));
});
test("no anonymous admin or unconfigured orders", async () => {
  assert.equal(authorized(""), false);
  await assert.rejects(checkout({}));
});
