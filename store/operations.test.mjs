import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
const db = new PGlite();
const uid = crypto.randomUUID(),
  id = crypto.randomUUID(),
  variant = crypto.randomUUID(),
  account = crypto.randomUUID();
const file = (f) => readFileSync("supabase/migrations/" + f + ".sql", "utf8");
const q = async (sql, ...args) => (await db.query(sql, args)).rows[0];
try {
  await db.exec(`create role anon;create role authenticated;create role service_role;
create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamp,is_anonymous boolean default false);
insert into auth.users(id,email,email_confirmed_at) values('${uid}','admin@seiszn.in',now()),('${account}','buyer@example.invalid',now());
create table auth.sessions(id uuid,user_id uuid,aal text,not_after timestamptz);
create table auth.mfa_factors(user_id uuid,status text);
create table orders(id uuid primary key default gen_random_uuid(),order_no text default 'SZDEMO',status text default 'pending',customer_name text,phone text,email text,address text,city text,state text,pincode text,subtotal int,total int,shipping int,paid_at timestamptz,razorpay_order_id text,razorpay_payment_id text,courier text,awb text);
create table order_items(order_id uuid,variant_id uuid,product_title text,color text,size text,price int,qty int);
create table products(id uuid primary key default gen_random_uuid(),handle text unique,title text,type text,description text,active boolean,size_chart jsonb);
create table variants(id uuid primary key default gen_random_uuid(),product_id uuid,price int,stock int,color text,size text,image_file text,sku text);
create table admin_activity(actor text,action text,entity text,entity_id text,summary text);
create table refunds(order_id uuid,amount integer,reason text,reference text,actor text);
create table stock_log(id uuid);create table product_images(id uuid);create table coupons(id uuid);create table settings(id uuid);create table customer_notes(id uuid);
insert into products(id,title,active) values('${id}','Demo',true);
insert into variants values('${variant}','${id}',400,3,'Sky','xl',null,null);
create function adjust_stock(uuid,int,text,text) returns int language sql as $$update variants set stock=stock+$2 where id=$1 returning stock$$;
create function set_stock(uuid,int,text) returns int language sql as $$update variants set stock=$2 where id=$1 returning stock$$;`);
  for (let f of [
    "20261225000000_seiszn_checkout",
    "20261226000000_account_orders",
    "20261226020000_store_operations",
    "20261226160000_edit_sku",
  ])
    await db.exec(file(f));
  const call = async (b, u = uid) =>
    (await q("select seiszn_operate($1,$2) ok", u, b)).ok;
  const v = {
    action: "inventory",
    id: variant,
    price: 409,
    stock: 4,
    oldStock: 3,
    oldPrice: 400,
    link: "",
    oldLink: "",
  };
  await assert.rejects(call(v, account));
  assert.ok(await call(v));
  assert.equal(await call(v), false);
  assert.ok(
    await call({
      action: "newStyle",
      id: crypto.randomUUID(),
      title: "Blouse",
      category: "Top",
      size: "L",
      color: "Pink",
      stock: 2,
      price: 350,
      sku: "Q1",
      bust: 32,
      length: 20,
      waist: 30,
      file: "test.jpg",
    }),
  );
  assert.ok(
    await call({
      action: "product",
      id,
      title: "New",
      description: "Sample",
      oldTitle: "Demo",
      oldDescription: "",
      active: true,
      oldActive: true,
    }),
  );
  const edit = {
    ...v,
    stock: 4,
    oldStock: 4,
    oldPrice: 409,
    oldSku: "",
    sku: "TOP-1",
  };
  await assert.rejects(call(edit, account), /access/);
  assert.equal(await call({ ...edit, sku: "BAD SKU" }), false);
  assert.equal(await call(edit), true);
  assert.equal(await call({ ...edit, sku: "STALE" }), false);
  await assert.rejects(
    call({ ...edit, oldSku: "TOP-1", sku: "q1", stock: 22 }),
    /seiszn_unique_variant_sku/,
  );
  assert.deepEqual(
    await q("select sku,stock from variants where id=$1", variant),
    { sku: "TOP-1", stock: 4 },
  );
  assert.ok(await call({ ...edit, oldSku: "TOP-1", sku: "NEW-SKU" }));
  const b = {
    id: crypto.randomUUID(),
    customer: {
      name: "Demo",
      phone: "9000000000",
      email: "a@example.invalid",
      address: "Road",
      city: "City",
      state: "TN",
      pincode: "600001",
    },
    items: [{ id: variant, price: 409, qty: 1, size: "XL", color: "Rose" }],
    method: "COD",
    total: 498,
  };
  const buy = async () =>
    (await q("select seiszn_selection($1,'abc') result", b)).result;
  await assert.rejects(buy(), /choice/);
  b.selectionConfirmed = true;
  await assert.rejects(buy(), /choice/);
  b.items[0].color = "Sky";
  const o = await buy();
  assert.ok(
    await call({
      ...edit,
      stock: 3,
      oldStock: 3,
      oldSku: "NEW-SKU",
      sku: "AFTER-ORDER",
    }),
  );
  assert.equal(
    (await q("select sku from order_items where order_id=$1", o.id)).sku,
    "NEW-SKU",
  );
  const act = (action, data = {}) => call({ action, id: o.id, ...data });
  const request = async (kind, receipt = b.id) =>
    (
      await q(
        "select seiszn_request_case($1,null,$2,$3) ok",
        o.id,
        receipt,
        kind,
      )
    ).ok;
  assert.equal(await request("Cancellation", crypto.randomUUID()), false);
  assert.equal(await act("deliver"), false);
  assert.ok(await request("Cancellation"));
  assert.equal(await act("dispatch", { awb: "AB123", courier: "Test" }), false);
  assert.ok(
    await act("caseUpdate", {
      previous: "Requested",
      next: "Declined",
      reply: "Already packed",
    }),
  );
  assert.ok(await act("dispatch", { awb: "AB123", courier: "Test" }));
  assert.equal(await act("cancel"), false);
  assert.ok(await act("deliver"));
  assert.equal(await act("deliver"), false);
  assert.ok(await request("Wrong item"));
  assert.equal(await request("Wrong item"), false);
  for (const [previous, next] of [
    ["Requested", "Return approved"],
    ["Return approved", "Received"],
    ["Received", "Refund recorded"],
  ]) {
    const args = { previous, next, reply: "Recorded", reference: "reference" };
    assert.ok(await act("caseUpdate", args));
    assert.equal(await act("caseUpdate", args), false);
  }
  b.id = crypto.randomUUID();
  const cod = await buy();
  assert.ok(await call({ action: "cancel", id: cod.id }));
  assert.equal(await call({ action: "cancel", id: cod.id }), false);
  b.id = crypto.randomUUID();
  b.method = "Prepaid";
  b.total = 468;
  const unpaid = await buy();
  assert.equal(await call({ action: "dispatch", id: unpaid.id }), false);
  assert.equal((await q("select count(*) n from refunds")).n, 1);
  assert.equal(
    (
      await q(
        "select has_function_privilege('anon','seiszn_operate(uuid,jsonb)','execute') ok",
      )
    ).ok,
    false,
  );
  console.log(
    "PASS owner, drafts, stock conflicts, size/colour rollback, cancellation, delivery, returns, refund records and replay",
  );
} finally {
  await db.close();
}
