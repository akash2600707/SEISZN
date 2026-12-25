import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { getCatalog, createOrder } from "./lib/server.js";
import rows from "./lib/snapshot.json" with { type: "json" };
import assert from "node:assert/strict";
const db = new PGlite();
try {
  await db.exec(`create table products(id uuid primary key,title text,type text,description text,size_chart jsonb, active boolean default true,sort_order int);
create table variants(id uuid primary key,product_id uuid,price int,stock int,color text,size text,image_file text);
create table product_images(product_id uuid,file_name text,position int);
create table settings(key text primary key,value jsonb);
create table orders(id uuid primary key,order_no text default 'TEST',status text default 'pending', customer_name text,phone text,address text,city text,state text,pincode text,subtotal int,total int,shipping int);
create table order_items(order_id uuid,variant_id uuid,product_title text,color text,size text,price int,qty int);
create function adjust_stock(uuid,int,text,text) returns int language sql as $$update variants set stock=stock+$2 where id=$1 returning stock$$;`);
  for (let p of rows) {
    await db.query("insert into products values ($1,$2,$3,$4,$5)", [
      p.id,
      p.title,
      p.type,
      p.description,
      p.size_chart,
    ]);
    for (const [position, file] of p.gallery.entries())
      await db.query("insert into product_images values ($1,$2,$3)", [
        p.id,
        file,
        position,
      ]);
    for (let v of p.variants)
      await db.query("insert into variants values ($1,$2,$3,$4,$5,$6,$7)", [
        v.id,
        p.id,
        v.price,
        v.stock,
        v.color,
        v.size,
        v.file,
      ]);
  }
  await db.exec(
    "create role anon;create role authenticated;create role service_role;alter table orders alter id set default gen_random_uuid(),add email text,add paid_at timestamptz,add razorpay_order_id text,add razorpay_payment_id text;",
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20261225000000_seiszn_checkout.sql",
      "utf8",
    ),
  );
  await db.exec(
    "create schema auth;create table auth.users(id uuid primary key);",
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20261226000000_account_orders.sql",
      "utf8",
    ),
  );
  const catalog = (await getCatalog(db)).products;
  assert.equal(catalog.length, 102);
  assert.equal(new Set(catalog.map((v) => v.group)).size, 30);
  assert.ok(catalog.every((v) => v.img));
  const v = catalog[0];
  const b = {
    id: crypto.randomUUID(),
    shipping: 50,
    customer: {
      name: "Example",
      phone: "9000000000",
      address: "Test",
      city: "Test",
      state: "Test",
      pincode: "600001",
    },
    items: [{ id: v.id, qty: 1, price: v.price }],
  };
  b.customer.email = "test@example.com";
  b.method = "COD";
  b.total = 468;
  async function buy() {
    return (await db.query("select seiszn_checkout($1,'local') r", [b])).rows[0]
      .r;
  }
  b.account_id = crypto.randomUUID();
  await db.query("insert into auth.users values($1)", [b.account_id]);
  const a = await buy();
  assert.equal(
    (
      await db.query("select account_id from seiszn_sales where order_id=$1", [
        a.id,
      ])
    ).rows[0].account_id,
    b.account_id,
  );
  const owner = b.account_id;
  b.account_id = null;
  await assert.rejects(buy);
  b.account_id = owner;
  assert.equal(a.total, 468);
  assert.equal((await buy()).id, a.id);
  b.id = crypto.randomUUID();
  await assert.rejects(buy, /stock/);
  assert.equal(
    (await db.query("select seiszn_release($1) n", [a.id])).rows[0].n,
    1,
  );
  assert.equal(
    (await db.query("select seiszn_release($1) n", [a.id])).rows[0].n,
    0,
  );
  b.method = "Prepaid";
  await assert.rejects(buy, /price/);
  b.total = 438;
  const paid = await buy();
  await db.query(
    "update orders set razorpay_order_id='order_fake' where id=$1",
    [paid.id],
  );
  await assert.rejects(
    db.query("select seiszn_capture('order_fake','pay_fake',438)"),
    /amount/,
  );
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await db.query("select seiszn_capture('order_fake','pay_fake',43800) s"))
        .rows[0].s,
      "paid",
    );
  assert.equal((await getCatalog(db)).products[0].stock, 0);
  const other = catalog.slice(1, 4);
  b.items = other.map((v) => ({ id: v.id, price: v.price, qty: 1 }));
  b.id = crypto.randomUUID();
  b.method = "COD";
  b.total = other.reduce((n, x) => n + x.price, 30);
  assert.equal((await buy()).total, b.total);
  console.log(
    "PASS: COD + shipping, free shipping, stock, cancellation, replay, tampering, capture",
  );
} finally {
  await db.close();
}
