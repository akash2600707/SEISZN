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
  const run = () => db.transaction((tx) => createOrder(tx, b, 50));
  assert.equal((await run()).total, 429);
  assert.equal((await run()).total, 429);
  assert.equal((await getCatalog(db)).products[0].stock, 0);
  b.id = crypto.randomUUID();
  await assert.rejects(run, /stock changed/);
  assert.equal(
    (await db.query("select count(*) from orders")).rows[0].count,
    1,
  );
  console.log("COD transaction, retry, stock and oversell checks passed.");
} finally {
  await db.close();
}
