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
  const run = async (sql, ...args) => (await db.query(sql, args)).rows;
  await db.exec(`create table seiszn_owners(account_id uuid);
    insert into seiszn_owners values(gen_random_uuid());
    alter table seiszn_sales add column case_state text,add column case_kind text,add column refund_ref text;
    create table refunds(order_id uuid,amount int,reference text);`);
  await db.exec(
    readFileSync("supabase/migrations/20261226161000_order_alerts.sql", "utf8"),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20261226164000_customer_only_order_mail.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20261226171000_new_order_recipients.sql",
      "utf8",
    ),
  );
  await db.exec(
    "insert into seiszn_notifications.order_recipients values(1,'fixture1@gmail.com'),(2,'fixture2@gmail.com')",
  );
  const jobs = async () =>
    Number((await run("select count(*) n from net.jobs"))[0].n);
  assert.equal(await jobs(), rows.length);
  let id = crypto.randomUUID();
  await run(
    "insert into orders(id,order_no,status,email,total) values($1,'SZ125','pending','buyer@example.invalid',468)",
    id,
  );
  async function customerNotice(kind) {
    const tickets = await run(
      "select id,kind from seiszn_notifications.events where source_id=$1 and state='queued'",
      id,
    );
    assert.deepEqual(
      tickets.map((t) => t.kind).sort(),
      ["cod", "paid"].includes(kind)
        ? ["alert1_" + kind, "alert2_" + kind, kind].sort()
        : [kind],
    );
    for (const t of tickets) {
      const claim = async () =>
        (await run("select seiszn_mail_claim($1) e", t.id))[0].e;
      const e = await claim();
      assert.equal(e.kind, kind);
      const slot = t.kind.startsWith("alert") ? Number(t.kind[5]) : null;
      assert.equal(e.admin, !!slot);
      assert.equal(e.alertSlot, slot);
      assert.equal(
        e.to,
        slot ? "fixture" + slot + "@gmail.com" : "buyer@example.invalid",
      );
      if (kind === "refund") assert.equal(e.total, 421);
      await run("select seiszn_mail_finish($1,$2)", t.id, true);
      assert.equal(await claim(), null);
    }
  }
  await run("insert into seiszn_sales(order_id,method) values($1,'COD')", id);
  await customerNotice("cod");
  const step = async (state, kind) => {
    await run(
      "update seiszn_sales set case_state=$2 where order_id=$1",
      id,
      state,
    );
    await customerNotice(kind);
  };
  await run(
    "update seiszn_sales set case_kind='Cancellation' where order_id=$1",
    id,
  );
  await step("Requested", "cancel_request");
  await step("Declined", "cancel_declined");
  for (const kind of ["shipped", "delivered"]) {
    await run("update orders set status=$2 where id=$1", id, kind);
    await customerNotice(kind);
  }
  await run(
    "update seiszn_sales set case_kind='Damaged item' where order_id=$1",
    id,
  );
  await step("Requested", "return_request");
  await step("Return approved", "return_approved");
  await step("Received", "return_received");
  await run("insert into refunds values($1,421,'demo')", id);
  await run("update seiszn_sales set refund_ref='demo' where order_id=$1", id);
  await step("Refund recorded", "refund");
  await run(
    "update seiszn_sales set case_state='Refund recorded' where order_id=$1",
    id,
  );
  const eventLog = (
    await run(
      "select seiszn_order_mail($1,account_id) e from seiszn_owners",
      id,
    )
  )[0].e;
  assert.equal(eventLog.length, 11);
  assert.deepEqual(
    eventLog
      .filter((e) => e.recipient !== "Customer")
      .map((e) => e.recipient)
      .sort(),
    ["Alert 1", "Alert 2"],
  );
  assert.equal(eventLog.filter((e) => e.state === "accepted").length, 11);
  assert(!JSON.stringify(eventLog).includes("@"));
  assert.deepEqual(
    (await run("select seiszn_order_mail($1,gen_random_uuid()) e", id))[0].e,
    [],
  );
  id = crypto.randomUUID();
  await run(
    "insert into orders(id,order_no,status,email,total,razorpay_order_id) values($1,'SZ126','pending','buyer@example.invalid',468,'fake')",
    id,
  );
  await run(
    "insert into seiszn_sales(order_id,method) values($1,'Prepaid')",
    id,
  );
  await run(
    "update seiszn_sales set last_failure_at=now() where order_id=$1",
    id,
  );
  await customerNotice("failed");
  await run(
    "update orders set status='paid',razorpay_payment_id='demo' where id=$1",
    id,
  );
  await customerNotice("paid");
  await run("update orders set status='cancelled' where id=$1", id);
  await customerNotice("cancelled");
  assert.equal(await jobs(), rows.length + 16);
  const before = await jobs();
  await db.exec("insert into auth.sessions(user_id) select id from auth.users");
  assert.equal(await jobs(), before + 1);
  await db.exec(
    "drop function net.http_post(text,jsonb,jsonb,int);insert into auth.sessions(user_id) select id from auth.users;",
  );
  assert.equal(
    (await db.query("select count(*) as n from auth.sessions")).rows[0].n,
    2,
  );
  console.log(
    "PASS lifecycle tickets, duplicate and stale suppression, isolated mail outage",
  );
} finally {
  await db.close();
}
