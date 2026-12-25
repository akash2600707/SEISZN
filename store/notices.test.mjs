import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
const db = new PGlite();
try {
  await db.exec(`create role service_role; create role anon; create role authenticated; create schema auth; create schema net;
create table auth.users(id uuid primary key default gen_random_uuid(),email text,email_confirmed_at timestamptz,encrypted_password text,deleted_at timestamptz);
create table auth.sessions(id uuid primary key default gen_random_uuid(),user_id uuid);
create table orders(id uuid primary key default gen_random_uuid(),order_no text,status text,email text,total int,razorpay_order_id text,razorpay_payment_id text);
create table seiszn_sales(order_id uuid,method text,last_failure_at timestamptz,payment_alert text);
create table net.jobs(id uuid);
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns void language sql as $$insert into net.jobs values((headers->>'x-seiszn-ticket')::uuid)$$;`);
  await db.exec(
    readFileSync(
      "supabase/migrations/20261226010000_mail_events.sql",
      "utf8",
    ).replace(
      "create extension if not exists pg_net with schema extensions;",
      "",
    ),
  );
  await db.exec(`insert into auth.users(email) values('test@example.invalid');
update auth.users set email_confirmed_at=now();
insert into auth.sessions(user_id) select id from auth.users;
delete from auth.sessions;
update auth.users set encrypted_password='fixture';
insert into orders(order_no,status,email,total) values ('SZ123','pending','test@example.invalid',468);
insert into seiszn_sales select id,'COD' from orders;
update orders set status='cancelled' where order_no='SZ123';
insert into orders(order_no,status,email,total,razorpay_order_id) values('SZ124','pending','test@example.invalid',438,'fake');
insert into seiszn_sales select id,'Prepaid' from orders where order_no='SZ124';
update seiszn_sales set last_failure_at=now() where method='Prepaid';
update seiszn_sales set last_failure_at=now() where method='Prepaid';
update orders set status='paid',razorpay_payment_id='fixture' where order_no='SZ124';`);
  const rows = (
    await db.query(
      "select kind,events.id from seiszn_notifications.events join net.jobs using(id)",
    )
  ).rows;
  assert.deepEqual(rows.map((x) => x.kind).sort(), [
    "cancelled",
    "cod",
    "failed",
    "login",
    "logout",
    "paid",
    "password",
    "welcome",
  ]);
  for (const r of rows) {
    const claim = async () =>
      (await db.query("select seiszn_mail_claim($1) as event", [r.id])).rows[0]
        .event;
    const event = await claim();
    if (["failed", "cod"].includes(r.kind)) assert.equal(event, null);
    else {
      assert.equal(event.kind, r.kind);
      assert.equal(event.to, "test@example.invalid");
      await db.query("select seiszn_mail_finish($1,true)", [r.id]);
    }
    assert.equal(await claim(), null);
  }
  await db.exec(
    "drop function net.http_post(text,jsonb,jsonb,int);insert into auth.sessions(user_id) select id from auth.users;",
  );
  assert.equal(
    (await db.query("select count(*) as n from auth.sessions")).rows[0].n,
    1,
  );
  console.log(
    "PASS lifecycle tickets, duplicate and stale suppression, isolated mail outage",
  );
} finally {
  await db.close();
}
