import pg from "pg";
import { createHmac, timingSafeEqual } from "node:crypto";
import { catalogue, marketplace, pack } from "./catalog.js";
import snapshot from "./snapshot.json" with { type: "json" };
const env = process.env;
const db = env.DATABASE_URL
  ? new pg.Pool({
      connectionString: env.DATABASE_URL,
      max: 4,
      connectionTimeoutMillis: 6000,
    })
  : null;
const shipping = Number(env.SHIPPING_INR);
const live = !!(
  db &&
  env.ENABLE_COD === "true" &&
  env.RECEIPT_SECRET?.length >= 32 &&
  env.ADMIN_TOKEN?.length >= 32 &&
  /^\d{1,5}$/.test(env.SHIPPING_INR)
);
const base = env.VERIFIED_IMAGE_BASE || "";
const uuid = (x) =>
  typeof x === "string" &&
  /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(x);
const equal = (a, b) => a.length === b.length && timingSafeEqual(a, b);
const sign = (id) =>
  createHmac("sha256", env.RECEIPT_SECRET).update(id).digest("hex");
const linksQuery =
  "select key,value from public.settings where key like 'seiszn.meesho.%'";
const prefix = "seiszn.meesho.";
const query = `select p.id,p.title,p.type,p.description,p.size_chart,
array(select file_name from public.product_images i where i.product_id=p.id order by position) gallery,
json_agg(json_build_object('id',v.id,'color',v.color,'size',v.size,'stock',v.stock,'price',v.price,'file',v.image_file) order by v.id) variants
from public.products p join public.variants v on v.product_id=p.id where p.active group by p.id order by p.sort_order,p.id`;
export async function getCatalog(conn = db, admin = false) {
  if (!conn) return { products: catalogue(snapshot), live: false, shipping: 0 };
  const rows = (await conn.query(query)).rows;
  const links = Object.fromEntries(
    (await conn.query(linksQuery)).rows.map((r) => [
      r.key.slice(prefix.length),
      r.value,
    ]),
  );
  return {
    products: catalogue(rows, links, base),
    live,
    shipping: live ? shipping : 0,
    ...(admin ? { links } : {}),
  };
}
export async function transaction(fn) {
  if (!db) throw Error();
  const c = await db.connect();
  try {
    await c.query("begin");
    const result = await fn(c);
    await c.query("commit");
    return result;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}
export async function createOrder(c, b, fee, products = getCatalog) {
  const { name, phone, address, city, state, pincode } = b.customer;
  if (
    !uuid(b.id) ||
    b.shipping !== fee ||
    ![name, address, city, state, phone, pincode].every(
      (x) => typeof x === "string" && x.trim() && x.length <= 160,
    ) ||
    !/^\d{6}$/.test(pincode) ||
    pincode.startsWith("0") ||
    !/^\d{10}$/.test(phone) ||
    !/[6-9]/.test(phone[0])
  )
    throw Error();
  if (
    !Array.isArray(b.items) ||
    !b.items.length ||
    b.items.length > 30 ||
    b.items.some((i) => !uuid(i.id))
  )
    throw Error();
  await c.query("select pg_advisory_xact_lock(hashtext($1))", [b.id]);
  const previous = (
    await c.query(
      "select order_no as no,status,total from public.orders where id=$1 and phone=$2",
      [b.id, phone],
    )
  ).rows[0];
  if (previous) return previous;
  await c.query(
    "select v.id from public.variants v join public.products p on p.id=v.product_id where v.id=any($1::uuid[]) order by v.id for update of v for share of p",
    [b.items.map((v) => v.id)],
  );
  const { total, lines } = pack(b.items, (await products(c)).products);
  const result = await c.query(
    `insert into public.orders(id,customer_name,phone,address,city,state,pincode,subtotal,shipping,total) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning order_no as no,status,total`,
    [b.id, name, phone, address, city, state, pincode, total, fee, total + fee],
  );
  for (const v of lines) {
    await c.query(
      "insert into public.order_items(order_id,variant_id,product_title,color,size,price,qty) values ($1,$2,$3,$4,$5,$6,$7)",
      [b.id, v.id, v.title, v.color, v.size, v.price, v.qty],
    );
    await c.query("select public.adjust_stock($1,$2,'COD',$3)", [
      v.id,
      -v.qty,
      result.rows[0].no,
    ]);
  }
  await c.query(
    "insert into public.settings(key,value) values($1,'true'::jsonb)",
    ["seiszn.cod." + b.id],
  );
  return result.rows[0];
}
export async function checkout(b) {
  if (!live) throw Error();
  const order = await transaction((c) => createOrder(c, b, shipping));
  return { ...order, token: b.id + "." + sign(b.id) };
}
export async function track(token) {
  const [id, mac] = token.split(".");
  if (
    !db ||
    !uuid(id) ||
    !mac ||
    !equal(Buffer.from(mac), Buffer.from(sign(id)))
  )
    throw Error();
  const order = (
    await db.query("select status,awb from public.orders where id=$1", [id])
  ).rows[0];
  if (!order) throw Error();
  return order;
}
export function authorized(header) {
  return !!(
    db &&
    env.ADMIN_TOKEN?.length >= 32 &&
    equal(Buffer.from(header || ""), Buffer.from("Bearer " + env.ADMIN_TOKEN))
  );
}
export async function manage(b) {
  return transaction(async (c) => {
    if (b.action === "edit") {
      if (
        !uuid(b.id) ||
        !Number.isInteger(b.stock) ||
        b.stock < 0 ||
        b.stock > 9999 ||
        !Number.isInteger(b.price) ||
        b.price < 1 ||
        b.price > 999999 ||
        typeof b.url !== "string" ||
        b.url.length > 1500 ||
        (b.url && !marketplace(b.url)) ||
        (b.enabled && !b.url)
      )
        throw Error();
      const r = await c.query(
        "update public.variants set price=$2 where id=$1 and stock=$3 and price=$4 returning id",
        [b.id, b.price, b.previousStock, b.previousPrice],
      );
      if (!r.rowCount) throw Error();
      if (b.stock !== b.previousStock)
        await c.query(
          "select public.adjust_stock($1,$2,'admin','Store dashboard')",
          [b.id, b.stock - b.previousStock],
        );
      await c.query(
        "insert into public.settings(key,value) values($1,$2) on conflict(key) do update set value=excluded.value,updated_at=now()",
        [prefix + b.id, { url: b.url, enabled: b.enabled === true }],
      );
    } else if (b.action === "cancel") {
      const result = await c.query(
        "update public.orders set status='cancelled' where id=$1 and status='pending' and exists(select 1 from public.settings where key='seiszn.cod.'||$1::uuid::text) returning order_no",
        [b.id],
      );
      if (!result.rowCount) throw Error();
      const lines = await c.query(
        "select variant_id,qty from public.order_items where order_id=$1 order by variant_id",
        [b.id],
      );
      for (const line of lines.rows)
        await c.query(
          "select public.adjust_stock($1,$2,'COD cancellation',$3)",
          [line.variant_id, line.qty, result.rows[0].order_no],
        );
    } else if (b.action === "ship" || b.action === "deliver") {
      const ship = b.action === "ship";
      if (ship && !/^[a-z0-9-]{4,60}$/i.test(b.awb)) throw Error();
      const r = await c.query(
        "update public.orders set status=$2,awb=coalesce($3,awb) where id=$1 and status=$4 and exists(select 1 from public.settings where key='seiszn.cod.'||$1::uuid::text)",
        [
          b.id,
          ship ? "shipped" : "delivered",
          ship ? b.awb : null,
          ship ? "pending" : "shipped",
        ],
      );
      if (!r.rowCount) throw Error();
    } else if (b.action !== "list") throw Error();
    const orders = (
      await c.query(`select o.id,o.order_no,o.status,o.total,o.customer_name,o.phone,o.address,o.city,o.state,o.pincode,o.awb,
 (select json_agg(json_build_object('title',product_title,'size',size,'color',color,'qty',qty)) from public.order_items where order_id=o.id) items
 from public.orders o join public.settings s on s.key='seiszn.cod.'||o.id::text order by created_at desc limit 100`)
    ).rows;
    return { ...(await getCatalog(c, true)), orders };
  });
}
