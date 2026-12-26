import React, { useState, useEffect, useRef } from "react";
import { OrderAlerts } from "./OrderAlerts";
import { api } from "../lib/live";
import { money, shopImages } from "../lib/catalog";
import skuMap from "../lib/photos.json";
import { Login, useLogin, logout, auth } from "./Account";
import {
  LayoutDashboard,
  Package,
  Shirt,
  ShieldCheck,
  Users,
  Undo2,
  History,
  Search,
  ArrowUpRight,
  ArrowRight,
  RefreshCw,
  LogOut,
  Truck,
  IndianRupee,
  Boxes,
  Plus,
  Printer,
  X,
  ChevronRight,
  Menu,
} from "lucide-react";
const pages = {
  Overview: LayoutDashboard,
  Orders: Package,
  Inventory: Shirt,
  Customers: Users,
  Requests: Undo2,
  Activity: History,
  Security: ShieldCheck,
};
const day = (d) =>
  d
    ? new Date(d).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
const sale = (o) => [o.seiszn_sales].flat()[0] || {};
const held = (o) => o.status === "pending" && sale(o).method === "Prepaid";
const confirmed = (o) =>
  !held(o) && ["pending", "paid", "shipped", "delivered"].includes(o.status);
const review = (o) =>
  sale(o).payment_alert ||
  ["submitting", "review"].includes(sale(o).fulfillment);
const ready = (o) =>
  confirmed(o) &&
  !review(o) &&
  !["shipped", "delivered"].includes(o.status) &&
  sale(o).case_state !== "Requested";
const label = (o) =>
  review(o)
    ? "Review"
    : {
        cancelled: "Cancelled",
        shipped: "Shipped",
        delivered: "Delivered",
        failed: "Failed",
      }[o.status] ||
      (held(o)
        ? sale(o).last_failure_at
          ? "Failed"
          : "Unpaid"
        : sale(o).case_state === "Requested"
          ? "On hold"
          : "To ship");
const tone = (s) =>
  ["Delivered", "Paid", "Listed", "In stock"].includes(s)
    ? "good"
    : ["Failed", "Review", "Sold out", "Requested"].includes(s)
      ? "bad"
      : ["Cancelled", "Hidden", "Declined"].includes(s)
        ? "quiet"
        : "warm";
const Badge = ({ value }) => (
  <span className={"badge " + tone(value)}>{value}</span>
);
const match = (q, ...values) =>
  values.join(" ").toLowerCase().includes(q.toLowerCase().trim());
const value = (form, key) => String(form.get(key) || "").trim();
const submit = (fn) => (e) => {
  e.preventDefault();
  fn(new FormData(e.currentTarget));
};
function Field({ label, ...props }) {
  return (
    <label>
      {label}
      <input required {...props} />
    </label>
  );
}
function Pass({ onDone, setup = false }) {
  const [factor, F] = useState(null),
    [error, E] = useState(""),
    [busy, B] = useState(false);
  async function begin() {
    B(true);
    E("");
    try {
      const r = setup
        ? await auth.mfa.enroll({
            factorType: "totp",
            issuer: "SEISZN",
            friendlyName: "Store " + Date.now(),
          })
        : await auth.mfa.listFactors();
      if (r.error) throw r.error;
      const entry = setup ? r.data : r.data.totp[0];
      if (!entry) throw Error();
      F(entry);
    } catch {
      E(
        "Could not start verification. Check your account settings and try again.",
      );
    } finally {
      B(false);
    }
  }
  useEffect(() => {
    if (!setup) begin();
  }, []);
  return (
    <section className="mfaSetup">
      <h3>Two-step verification</h3>
      {setup && (
        <p>
          Use an authenticator app for a second sign-in step. Keep a secure
          backup of your authenticator. If you lose it, you’ll need account
          recovery through Supabase.
        </p>
      )}
      {factor ? (
        <form
          onSubmit={submit(async (f) => {
            if (busy) return;
            B(true);
            E("");
            try {
              const r = await auth.mfa.challengeAndVerify({
                factorId: factor.id,
                code: value(f, "code"),
              });
              if (r.error) throw r.error;
              F(null);
              onDone();
            } catch {
              E("Check the latest code in your authenticator and try again.");
            } finally {
              B(false);
            }
          })}
        >
          {setup && (
            <>
              <p>
                Scan this QR code privately in the app, then enter its six
                digits below.
              </p>
              <img
                width="192"
                height="192"
                alt="Authenticator setup QR code"
                src={factor.totp.qr_code}
              />
            </>
          )}
          <Field
            name="code"
            label="Authenticator code"
            pattern="[0-9]{6}"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
          />
          <button className="primary" disabled={busy}>
            Verify code
          </button>
        </form>
      ) : (
        <button className="primary" onClick={begin} disabled={busy}>
          {setup ? "Set up authenticator" : "Load verification"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export default function Dispatch() {
  const { who, recover, reset } = useLogin();
  if (who === undefined)
    return <main className="authwrap">Loading account…</main>;
  if (!who || recover)
    return (
      <main className="authwrap">
        <a className="logo" href="/">
          <img
            className="brandName"
            src="/edit-v2/forest/wordmark.webp"
            alt="SEISZN"
            width="640"
            height="213"
          />
        </a>
        <Login admin recover={recover} finish={() => reset(false)} who={who} />
        <a href="/" className="under">
          Back to shop
        </a>
      </main>
    );
  return <Console key={who.id} />;
}
function ShippingCheck({ pickup, configured }) {
  const [running, setRunning] = useState(false),
    [message, setMessage] = useState("");
  async function check() {
    if (running) return;
    setRunning(true);
    setMessage("");
    try {
      const result = await api({ action: "shipCheck" });
      setMessage(
        result.ok
          ? "Connected · Pickup found at " + result.pickup
          : "Refresh and try again.",
      );
    } catch (e) {
      setMessage(e.message);
    } finally {
      setRunning(false);
    }
  }
  return (
    <section className="opsbox">
      <h2>Shiprocket</h2>
      <p>{pickup || "home"} · 25 × 30 × 5 cm</p>
      {!configured && (
        <p>
          Save SHIPROCKET_PASSWORD in Supabase Edge Function Secrets. Use the
          dedicated API user’s password.
        </p>
      )}
      <p>
        Check the API login and pickup nickname without creating an order. Enter
        packed weight at dispatch. Complete domestic KYC in Shiprocket before
        shipping.
      </p>
      <button className="secondary" disabled={running} onClick={check}>
        {running ? "Checking…" : "Test Shiprocket"}
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
function Console() {
  const [data, D] = useState(null),
    [page, P] = useState("Overview"),
    [q, Q] = useState(""),
    [filter, F] = useState("All"),
    [busy, B] = useState(false),
    [error, E] = useState(""),
    [note, N] = useState(""),
    [panel, V] = useState(null),
    [step, M] = useState(false),
    [menu, U] = useState(false);
  const lock = useRef(false);
  const [offline, setOffline] = useState(false);
  const revision = useRef(0);
  useEffect(() => {
    if (!data) return;
    let active = true;
    let checking = false;
    async function check() {
      if (checking || lock.current || !active) return;
      const version = revision.current;
      checking = true;
      try {
        const result = await api({ action: "list" });
        if (!active || version !== revision.current) return;
        if (!Array.isArray(result.orders)) throw Error();
        setOffline(false);
        D((prev) => {
          if (!prev) return prev;
          const orders =
            result.more && prev.orders.length > 100
              ? [
                  ...new Map(
                    [...prev.orders, ...result.orders].map((o) => [o.id, o]),
                  ).values(),
                ].sort((a, b) => b.created_at.localeCompare(a.created_at))
              : result.orders;
          return {
            ...prev,
            orders,
            more: result.more && (prev.more || prev.orders.length <= 100),
          };
        });
      } catch (err) {
        if (!active || version !== revision.current) return;
        if (err.mfa || /session|sign in|administrator/i.test(err.message)) {
          M(!!err.mfa);
          V(null);
          D(null);
          E(err.message);
        } else setOffline(true);
      } finally {
        checking = false;
      }
    }
    const timer = setInterval(check, 30000);
    function resume() {
      if (!document.hidden) check();
    }
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", check);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", check);
    };
  }, [!!data]);
  async function signout() {
    revision.current++;
    D(null);
    V(null);
    try {
      await logout();
    } catch {
      E("Sign-out could not be confirmed. Try again.");
    }
  }
  useEffect(() => {
    run();
    let timer;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(signout, 20 * 60 * 1000);
    };
    reset();
    const events = ["pointerdown", "keydown", "touchstart"];
    events.forEach((e) => window.addEventListener(e, reset));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, []);
  async function run(change = null, notice = "") {
    if (lock.current) return;
    lock.current = true;
    revision.current++;
    B(true);
    N("");
    E("");
    let saved = false;
    try {
      if (change) {
        const r = await api(change);
        if (!r.ok)
          throw Error("Review the current status before trying again.");
        saved = true;
        V(null);
      }
      const response = await api({ action: "list" });
      M(false);
      setOffline(false);
      const [stock, activity] = await Promise.all([
        api({ action: "stockroom" }),
        api({ action: "activity" }),
      ]);
      D({
        ...response,
        products: stock.products || [],
        events: activity.events || [],
        updated: Date.now(),
      });
      if (saved) N(notice || "Changes saved");
    } catch (e) {
      if (e.mfa) {
        M(true);
        D(null);
        V(null);
      } else {
        if (
          !change ||
          saved ||
          /session|sign in|administrator/i.test(e.message)
        ) {
          D(null);
          V(null);
        }
        E(saved ? "Saved. Refresh to load the latest information." : e.message);
      }
    } finally {
      B(false);
      lock.current = false;
    }
  }
  async function more() {
    if (lock.current) return;
    lock.current = true;
    revision.current++;
    B(true);
    try {
      const r = await api({ action: "list", offset: data.orders.length });
      D({
        ...data,
        orders: [
          ...new Map(
            [...data.orders, ...r.orders].map((o) => [o.id, o]),
          ).values(),
        ],
        more: r.more,
      });
    } catch (e) {
      E(e.message);
    } finally {
      lock.current = false;
      B(false);
    }
  }
  function go(name, filter = "All", query = "") {
    P(name);
    F(filter);
    Q(query);
    V(null);
    U(false);
    N("");
    E("");
    window.scrollTo(0, 0);
  }
  if (!data)
    return (
      <main className="adminGate ops">
        <a className="logo" href="/">
          <img
            className="brandName"
            src="/edit-v2/forest/wordmark.webp"
            alt="SEISZN"
            width="640"
            height="213"
          />
        </a>
        {step ? (
          <Pass onDone={() => run()} />
        ) : busy ? (
          <p role="status">Checking store access…</p>
        ) : (
          <>
            <p role="alert">{error || "Sign in again to continue."}</p>
            <button className="primary" onClick={() => run()}>
              Refresh access
            </button>
          </>
        )}
        <button onClick={signout}>Sign out</button>
      </main>
    );
  const { orders, products, events } = data;
  const items = products.flatMap((p) =>
    (p.variants || []).map((v) => ({
      ...v,
      p,
      sku: v.sku || skuMap[v.id] || "",
      state: !p.active
        ? "Hidden"
        : !v.stock
          ? "Sold out"
          : v.stock === 1
            ? "Last piece"
            : "In stock",
    })),
  );
  const sold = (confirmedOrders) =>
    confirmedOrders.filter(
      (o) => confirmed(o) && sale(o).case_state !== "Refund recorded",
    );
  const sum = (a) => a.reduce((n, o) => n + o.total, 0);
  const open = orders.filter((o) =>
    ["Requested", "Return approved", "Received"].includes(sale(o).case_state),
  );
  const contacts = new Map();
  for (const o of orders.filter(confirmed)) {
    const id = o.customerKey || o.id;
    if (!contacts.has(id))
      contacts.set(id, { id, name: o.customer_name, orders: [] });
    contacts.get(id).orders.push(o);
  }
  const count = (name) =>
    name === "Requests"
      ? open.length
      : name === "Orders"
        ? orders.filter(ready).length
        : 0;
  const search = (placeholder, choices = []) => (
    <div className="toolbar">
      <div className="finder">
        <Search size={17} />
        <input
          aria-label="Search"
          placeholder={placeholder}
          value={q}
          onChange={(e) => Q(e.target.value)}
        />
      </div>
      {choices.length > 0 && (
        <select
          aria-label="Filter"
          value={filter}
          onChange={(e) => F(e.target.value)}
        >
          {["All", ...choices].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      )}
    </div>
  );
  const row = (o) => (
    <button className="ordrow" key={o.id} onClick={() => V({ o })}>
      <div>
        <b>{o.order_no}</b>
        <small>{day(o.created_at)}</small>
      </div>
      <div>
        {o.customer_name}
        <small>{o.city}</small>
      </div>
      <div>
        {money(o.total)}
        <small>{sale(o).method}</small>
      </div>
      <Badge value={page === "Requests" ? sale(o).case_state : label(o)} />
      <ChevronRight size={16} />
    </button>
  );
  const variant = (v) => (
    <button className="varrow" key={v.id} onClick={() => V({ v })}>
      {v.image_file ? (
        <img
          loading="lazy"
          src={shopImages + "/" + encodeURIComponent(v.image_file)}
          alt=""
        />
      ) : (
        <Shirt />
      )}
      <div>
        <b>{v.p.title}</b>
        <small>
          {v.color} · {v.size?.toUpperCase()} · {v.sku || "No SKU"}
        </small>
      </div>
      <div>
        {money(v.price)}
        <small>{v.stock || 0} in stock</small>
      </div>
      <Badge value={v.state} />
      <ChevronRight size={16} />
    </button>
  );
  const rows = (a, render, empty) => (
    <div className="rowset">
      {a.length ? a.map(render) : <p className="nothing">{empty}</p>}
    </div>
  );
  const shown = orders.filter(
    (o) =>
      (filter === "All" ||
        [label(o), sale(o).method, sale(o).case_state].includes(filter)) &&
      match(
        q,
        o.order_no,
        o.customer_name,
        o.city,
        o.awb,
        sale(o).case_kind,
        ...o.order_items.map((i) => i.product_title),
      ),
  );
  return (
    <div className="ops shell">
      <aside className={menu ? "expanded" : ""}>
        <a className="wordmark" href="/">
          <img
            className="brandName"
            src="/edit-v2/forest/wordmark.webp"
            alt="SEISZN"
            width="640"
            height="213"
          />
        </a>
        <button aria-label="Menu" className="toggle" onClick={() => U(!menu)}>
          {menu ? <X /> : <Menu />}
        </button>
        <div className="navstack">
          {Object.entries(pages).map(([name, Icon]) => (
            <button
              key={name}
              className={page === name ? "chosen" : ""}
              onClick={() => go(name)}
            >
              <Icon size={18} />
              {name}
              {count(name) > 0 && <span>{count(name)}</span>}
            </button>
          ))}
          <a href="/" target="_blank" rel="noopener">
            <ArrowUpRight size={18} />
            View shop
          </a>
          <button onClick={signout}>
            <LogOut size={18} />
            Sign out
          </button>
        </div>
      </aside>
      <main>
        <div className="opstop">
          <div>
            <small>SEISZN / STORE ADMIN</small>
            <h1>{page}</h1>
          </div>
          <button className="secondary" disabled={busy} onClick={() => run()}>
            <RefreshCw size={15} />
            {busy ? "Updating…" : "Refresh"}
          </button>
        </div>
        <div className="subbar">
          <span>Updated {day(data.updated)} IST</span>
          <span>Website orders · {orders.length} loaded</span>
        </div>
        <OrderAlerts
          orders={orders}
          offline={offline}
          blocked={!!panel || busy || menu}
          open={(items) => {
            go("Orders", "To ship");
            if (items.length === 1) V({ o: items[0] });
          }}
        />
        {data.more && (
          <button className="secondary" disabled={busy} onClick={more}>
            Load older orders · Totals cover loaded orders
          </button>
        )}
        {note && (
          <p className="notice" role="status">
            {note}
          </p>
        )}
        {error && !panel && (
          <p role="alert" className="err">
            {error}
          </p>
        )}
        {page === "Overview" && (
          <>
            <div className="metrics">
              {[
                [
                  IndianRupee,
                  "Confirmed value",
                  money(sum(sold(orders))),
                  "Orders",
                  "All",
                ],
                [
                  Truck,
                  "To dispatch",
                  orders.filter(ready).length,
                  "Orders",
                  "To ship",
                ],
                [
                  Boxes,
                  "Units listed",
                  items
                    .filter((v) => v.p.active)
                    .reduce((s, v) => s + (v.stock || 0), 0),
                  "Inventory",
                  "All",
                ],
                [Undo2, "Open requests", open.length, "Requests", "All"],
              ].map(([I, title, n, target, choice]) => (
                <button key={title} onClick={() => go(target, choice)}>
                  <I size={20} />
                  <span>{title}</span>
                  <b>{n}</b>
                </button>
              ))}
            </div>
            <div className="board">
              <section>
                <h2>Order book</h2>
                {[
                  [
                    "Prepaid confirmed",
                    sold(orders).filter((o) => sale(o).method === "Prepaid"),
                  ],
                  [
                    "COD to collect",
                    sold(orders).filter(
                      (o) =>
                        sale(o).method === "COD" && o.status !== "delivered",
                    ),
                  ],
                  [
                    "Delivered COD",
                    sold(orders).filter(
                      (o) =>
                        sale(o).method === "COD" && o.status === "delivered",
                    ),
                  ],
                  ["Awaiting payment", orders.filter(held)],
                ].map(([name, a]) => (
                  <div className="sumrow" key={name}>
                    <span>
                      {name} · {a.length}
                    </span>
                    <b>{money(sum(a))}</b>
                  </div>
                ))}
                <small>
                  Order totals include delivery and COD fees. Confirmed value
                  excludes cancelled and refunded orders.
                </small>
              </section>
              <section>
                <h2>Needs attention</h2>
                {[
                  [
                    "Payment or dispatch review",
                    "Orders",
                    "Review",
                    orders.filter(review).length,
                  ],
                  [
                    "Last piece",
                    "Inventory",
                    "Last piece",
                    items.filter((v) => v.state === "Last piece").length,
                  ],
                  [
                    "Sold out",
                    "Inventory",
                    "Sold out",
                    items.filter((v) => v.state === "Sold out").length,
                  ],
                  ["Active requests", "Requests", "All", open.length],
                ].map(([t, p, f, n]) => (
                  <button className="sumrow" key={t} onClick={() => go(p, f)}>
                    {t}
                    <b>{n} →</b>
                  </button>
                ))}
                {!data.mfa && (
                  <button className="accent" onClick={() => go("Security")}>
                    Set up two-step verification <ArrowRight size={15} />
                  </button>
                )}
              </section>
            </div>
            <div className="opstop">
              <h2>Recent orders</h2>
              <button className="accent" onClick={() => go("Orders")}>
                View all <ArrowRight size={15} />
              </button>
            </div>
            {rows(orders.slice(0, 5), row, "No website orders yet.")}
          </>
        )}
        {page === "Orders" && (
          <>
            {search("Order, customer, item, city or AWB", [
              "To ship",
              "On hold",
              "Shipped",
              "Delivered",
              "Unpaid",
              "Failed",
              "Review",
              "Cancelled",
              "COD",
              "Prepaid",
            ])}
            {rows(shown, row, "No matching orders.")}
          </>
        )}
        {page === "Requests" && (
          <>
            {search("Search by order, name or reason", [
              "Requested",
              "Return approved",
              "Received",
              "Refund recorded",
              "Declined",
              "Cancelled",
            ])}
            <p>
              Review cancellations and returns. Check proof sent to support
              before approving. Refunds must be paid separately.
            </p>
            {rows(
              shown.filter((o) => sale(o).case_kind),
              row,
              "No matching requests.",
            )}
          </>
        )}
        {page === "Inventory" && (
          <>
            <div className="opstop">
              <p>
                {products.length} styles · {items.length} variants
              </p>
              <button className="primary" onClick={() => V({ draft: true })}>
                <Plus size={16} />
                New style
              </button>
            </div>
            {search("Find a style, SKU, colour or size", [
              "Last piece",
              "Sold out",
              "In stock",
              "Hidden",
            ])}
            {rows(
              items.filter(
                (v) =>
                  (filter === "All" || filter === v.state) &&
                  match(q, v.sku, v.p.title, v.color, v.size),
              ),
              variant,
              "No matching variants.",
            )}
          </>
        )}
        {page === "Customers" && (
          <>
            {search("Customer name, city or order number")}
            <p>
              Confirmed purchases grouped by delivery phone. Shared numbers may
              include different people.
            </p>
            {rows(
              [...contacts.values()].filter((c) =>
                c.orders.some((o) =>
                  match(q, o.customer_name, o.order_no, o.city),
                ),
              ),
              (c) => (
                <details className="contactGroup" key={c.id}>
                  <summary>
                    {c.name} · {c.orders.length}{" "}
                    {c.orders.length === 1 ? "order" : "orders"} ·{" "}
                    {money(sum(sold(c.orders)))}
                  </summary>
                  {c.orders.map(row)}
                </details>
              ),
              "No matching purchases.",
            )}
          </>
        )}
        {page === "Activity" && (
          <>
            {search("Find a change, product or order")}
            {rows(
              events.filter((a) => match(q, a.summary, a.action)),
              (a, i) => (
                <div className="logrow" key={i}>
                  <b>{a.action.slice(6)}</b>
                  <div>
                    {a.summary}
                    <small>{day(a.created_at)} IST</small>
                  </div>
                </div>
              ),
              "No changes recorded yet.",
            )}
          </>
        )}
        {page === "Security" && (
          <>
            <section className="opsbox">
              <h2>Administrator access</h2>
              <p>
                Verified owner account · Active session checked by the server.
                This dashboard signs out after 20 minutes of inactivity.
              </p>
              {data.mfa ? (
                <Badge value="Authenticator enabled" />
              ) : (
                <Pass setup onDone={() => run()} />
              )}
              <button
                className="secondary"
                onClick={async () => {
                  if (
                    confirm("Sign out of every SEISZN session on this account?")
                  ) {
                    const r = await auth.signOut({ scope: "global" });
                    if (r.error) E("Could not sign out everywhere.");
                  }
                }}
              >
                Sign out everywhere
              </button>
            </section>
            <ShippingCheck pickup={data.pickup} configured={data.ship} />
            <section className="opsbox">
              <h2>Connections</h2>
              {[
                ["Razorpay live keys", data.pay],
                ["Shiprocket credentials", data.ship],
                ["Gmail settings", data.mail],
                ["Auth email signing secret", data.hookSecret],
              ].map(([name, ok]) => (
                <div key={name} className="sumrow">
                  {name}
                  <b>{ok ? "Configured" : "Setup pending"}</b>
                </div>
              ))}
              <small>
                Configuration only. Check delivery and settlement in each
                provider’s dashboard.
              </small>
            </section>
          </>
        )}
      </main>
      {panel && (
        <Drawer
          title={
            panel.o
              ? panel.o.order_no
              : panel.draft
                ? "New style"
                : "Edit inventory"
          }
          close={() => {
            if (!busy) {
              V(null);
              E("");
            }
          }}
        >
          {panel.o ? (
            <Order o={panel.o} ship={data.ship} run={run} busy={busy} />
          ) : (
            <Product v={panel.v} run={run} busy={busy} />
          )}
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
        </Drawer>
      )}
    </div>
  );
}
function Drawer({ title, close, children }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      el.close();
      document.body.style.overflow = "";
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <img
        className="slipBrand"
        src="/edit-v2/forest/signature.webp"
        alt="SEISZN"
        width="320"
        height="107"
      />
      <div className="drawerbar">
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
const mailLabels = {
  cod: "COD confirmed",
  paid: "Payment received",
  failed: "Payment failed",
  expired: "Reservation expired",
  cancelled: "Order cancelled",
  shipped: "Shipped",
  delivered: "Delivered",
  cancel_request: "Cancellation requested",
  cancel_declined: "Cancellation declined",
  return_request: "Return requested",
  return_declined: "Return declined",
  return_approved: "Return approved",
  return_received: "Return received",
  refund: "Refund recorded",
};
function MailHistory({ id }) {
  const [events, setEvents] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  async function refresh() {
    setLoading(true);
    setError(false);
    try {
      const data = await api({ action: "orderMail", id });
      if (!Array.isArray(data.events)) throw Error("Missing history");
      setEvents(data.events);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  return (
    <details
      className="casebox mailHistory"
      onToggle={(e) => {
        if (e.currentTarget.open && !loading) refresh();
      }}
    >
      <summary>Order emails</summary>
      <p>Last 30 days. Gmail acceptance does not confirm inbox delivery.</p>
      {error && (
        <p role="alert" className="err">
          Couldn’t load the email history. Try again.
        </p>
      )}
      <div aria-live="polite">
        {!error && events?.length === 0 && (
          <small>No email events recorded.</small>
        )}
        {!error &&
          events?.map((e) => (
            <div key={e.recipient + e.kind} className="sumrow">
              <div>
                <b>{mailLabels[e.kind] || e.kind}</b>
                <small>
                  {e.recipient} · {day(e.time)}
                </small>
              </div>
              <span
                className={
                  "badge " +
                  (e.state === "accepted"
                    ? "good"
                    : e.state === "failed"
                      ? "bad"
                      : "warm")
                }
              >
                {{
                  accepted: "Gmail accepted",
                  failed: "Failed",
                  sending: "Sending",
                  queued: "Queued",
                  unconfirmed: "Unconfirmed",
                  skipped: "Skipped",
                }[e.state] || "Unknown"}
              </span>
            </div>
          ))}
      </div>
      <button className="secondary" disabled={loading} onClick={refresh}>
        {loading ? "Checking…" : "Refresh email status"}
      </button>
    </details>
  );
}
function Order({ o, ship, run, busy }) {
  const s = sale(o),
    id = o.id;
  const [address, A] = useState(null),
    [next, T] = useState(""),
    [err, E] = useState("");
  const change = (action, body = {}, message) =>
    run({ id, action, ...body }, message);
  const canCancel =
    s.method === "COD" &&
    o.status === "pending" &&
    s.fulfillment === "unpacked" &&
    !review(o);
  const actions =
    s.case_state === "Requested"
      ? s.case_kind === "Cancellation"
        ? s.method === "COD"
          ? ["Declined"]
          : ["Refund recorded", "Declined"]
        : ["Return approved", "Declined"]
      : s.case_state === "Return approved"
        ? ["Received"]
        : s.case_state === "Received"
          ? ["Refund recorded"]
          : [];
  return (
    <>
      <div className="sumrow">
        <Badge value={label(o)} />
        <span>
          {s.method} · {day(o.created_at)}
        </span>
      </div>
      <h3>{o.customer_name}</h3>
      {!address ? (
        <button
          className="secondary"
          onClick={async () => {
            try {
              A(await api({ action: "address", id }));
            } catch {
              E("Could not load delivery details. Refresh access.");
            }
          }}
        >
          Show delivery details
        </button>
      ) : (
        <div className="address">
          <p>
            {address.address}, {o.city}, {address.state} {address.pincode}
            <br />
            {address.phone}
            <br />
            {address.email}
          </p>
          <button className="secondary" onClick={() => window.print()}>
            <Printer size={16} />
            Print packing slip
          </button>
          <button className="accent" onClick={() => A(null)}>
            Hide details
          </button>
        </div>
      )}
      {err && <p role="alert">{err}</p>}
      <div className="receipt">
        {o.order_items.map((i, index) => (
          <div key={index} className="sumrow">
            <div>
              {i.qty} × {i.product_title}
              <small>
                {i.color} / {i.size} · {i.sku || skuMap[i.variant_id] || ""}
              </small>
            </div>
            <b>{money(i.price * i.qty)}</b>
          </div>
        ))}
        <div className="sumrow">
          Subtotal <b>{money(o.subtotal)}</b>
        </div>
        <div className="sumrow">
          Shipping <b>{money(o.shipping - s.cod_fee)}</b>
        </div>
        {!!s.cod_fee && (
          <div className="sumrow">
            COD fee <b>{money(s.cod_fee)}</b>
          </div>
        )}
        <div className="sumrow">
          <b>Total · {s.method}</b>
          <b>{money(o.total)}</b>
        </div>
      </div>
      <div className="noPrint">
        <MailHistory id={id} />
        {s.selection_at && (
          <small>Size and colour confirmed · {day(s.selection_at)}</small>
        )}
        {o.paid_at && <p>Payment confirmed · {day(o.paid_at)}</p>}
        {s.payment_alert && <p className="err">{s.payment_alert}</p>}
        {o.shiprocket_order_id && (
          <p>Shiprocket order {o.shiprocket_order_id}</p>
        )}
        {o.awb && (
          <p>
            {o.courier} · {o.awb}
          </p>
        )}
        {s.sent_at && <small>Shipped {day(s.sent_at)}</small>}
        {s.delivered_at && <small>Delivered {day(s.delivered_at)}</small>}
        {review(o) && (
          <p role="alert">
            Review the payment or shipment with the provider before continuing.
          </p>
        )}
        {s.case_kind && (
          <section className="casebox">
            <h3>{s.case_kind}</h3>
            <p>
              {s.case_state} · {day(s.case_at)}
            </p>
            <p>{s.case_reply}</p>
            {s.refund_ref && <p>External refund ref. {s.refund_ref}</p>}
            {actions.length > 0 && (
              <form
                onSubmit={submit((f) => {
                  if (
                    confirm(
                      "Save this update? The customer can see your reply.",
                    )
                  )
                    change("caseUpdate", {
                      next,
                      previous: s.case_state,
                      reply: value(f, "reply"),
                      reference: value(f, "reference"),
                      completed: f.has("completed"),
                    });
                })}
              >
                {canCancel && (
                  <p>Use Cancel COD order below to approve and restock.</p>
                )}
                <label>
                  Update request
                  <select
                    required
                    value={next}
                    onChange={(e) => T(e.target.value)}
                  >
                    <option value="">Choose action</option>
                    {actions.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </label>
                {next === "Refund recorded" && (
                  <>
                    <p>
                      No money is sent here. Record only a completed full refund
                      for {money(o.total)}.{" "}
                      {s.case_kind === "Cancellation"
                        ? "This also cancels the order and restores stock."
                        : "Inspect returned stock before updating inventory separately."}
                    </p>
                    <Field
                      label="Refund reference"
                      name="reference"
                      minLength={4}
                      maxLength={80}
                    />
                    <label>
                      <input required type="checkbox" name="completed" /> Full
                      refund already paid
                    </label>
                  </>
                )}
                {next && (
                  <>
                    <Field
                      label="Reply shown to customer"
                      name="reply"
                      minLength={3}
                      maxLength={400}
                    />
                    <button className="primary" disabled={busy}>
                      Save decision
                    </button>
                  </>
                )}
              </form>
            )}
          </section>
        )}
        {ready(o) && (
          <>
            <h3>Dispatch</h3>
            {ship && s.fulfillment === "unpacked" && (
              <details>
                <summary>Create Shiprocket order</summary>
                <form
                  onSubmit={submit((f) => {
                    if (
                      confirm(
                        "Create a Shiprocket order for " + o.order_no + "?",
                      )
                    )
                      change(
                        "ship",
                        { grams: Number(f.get("grams")) },
                        "Submitted to Shiprocket. Arrange pickup with the carrier.",
                      );
                  })}
                >
                  <Field
                    label="25 × 30 × 5 cm · Packed weight in grams"
                    name="grams"
                    type="number"
                    min="10"
                    max="30000"
                  />
                  <label>
                    <input required type="checkbox" /> Address and parcel
                    confirmed
                  </label>
                  <button className="primary" disabled={busy}>
                    Submit to Shiprocket
                  </button>
                </form>
              </details>
            )}
            <form
              onSubmit={submit((f) => {
                if (
                  confirm(
                    "Confirm handover to the courier for " + o.order_no + "?",
                  )
                )
                  change("dispatch", {
                    awb: value(f, "awb"),
                    courier: value(f, "courier"),
                  });
              })}
            >
              <p>
                After the courier collects the parcel, add the tracking details
                here.
              </p>
              <Field
                name="courier"
                label="Courier"
                minLength={2}
                maxLength={60}
              />
              <Field
                name="awb"
                label="Tracking number / AWB"
                minLength={4}
                maxLength={60}
                pattern="[A-Za-z0-9\x2d]+"
              />
              <button className="primary" disabled={busy}>
                Mark shipped
              </button>
            </form>
          </>
        )}
        {o.status === "shipped" && !review(o) && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => {
              if (
                confirm(
                  "Confirm delivery of " +
                    o.order_no +
                    " with the courier? This starts the 7-day return window.",
                )
              )
                change("deliver");
            }}
          >
            Mark delivered
          </button>
        )}
        <form
          onSubmit={submit((f) =>
            change("note", {
              note: value(f, "note"),
              oldNote: s.admin_note || "",
            }),
          )}
        >
          <label>
            Private staff note
            <textarea
              name="note"
              maxLength={600}
              rows={3}
              defaultValue={s.admin_note || ""}
              placeholder="Packing notes or follow-up. No payment credentials."
            />
          </label>
          <button className="secondary" disabled={busy}>
            Save note
          </button>
        </form>
        {canCancel && (
          <button
            className="danger"
            disabled={busy}
            onClick={() => {
              if (confirm("Cancel " + o.order_no + " and restore its stock?"))
                change("cancel", {}, "Cancelled and restocked.");
            }}
          >
            Cancel COD order
          </button>
        )}
      </div>
    </>
  );
}
function Product({ v, run, busy }) {
  const p = v?.p;
  const [file, F] = useState(""),
    [loaded, L] = useState("");
  const draftId = useRef(null);
  if (!draftId.current) draftId.current = crypto.randomUUID();
  if (!v)
    return (
      <form
        onSubmit={submit((f) => {
          if (loaded !== file || !file) return;
          const b = Object.fromEntries(f);
          for (const k of ["price", "stock", "bust", "waist", "length"])
            b[k] = Number(b[k]);
          run(
            { ...b, file, action: "newStyle", id: draftId.current },
            "Draft saved. Review it in Hidden before listing.",
          );
        })}
      >
        <p>
          Start with one size and colour. New styles stay hidden until you
          publish them.
        </p>
        <Field
          name="title"
          label="Product name"
          minLength={2}
          maxLength={180}
        />
        <label>
          Category
          <select name="category">
            {["Top", "Dress", "Tunic", "Co-ord Set", "Shrug"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <Field
          name="sku"
          label="SKU"
          minLength={1}
          maxLength={48}
          pattern={"[a-zA-Z0-9_\\-]+"}
        />
        <Field
          name="file"
          label="Image filename from your Shopify Files"
          placeholder="example.jpg"
          onChange={(e) => {
            F(e.target.value.trim());
            L("");
          }}
          maxLength={220}
        />
        {file &&
          /^[a-z0-9_-][a-z0-9._ -]+\.(jpg|jpeg|webp|png)$/i.test(file) && (
            <img
              className="preview"
              key={file}
              src={shopImages + "/" + encodeURIComponent(file)}
              alt="Check the file name"
              onLoad={() => L(file)}
            />
          )}
        <div className="fieldpair">
          <Field name="color" label="Colour" minLength={2} maxLength={60} />
          <Field name="size" label="Size" maxLength={12} />
        </div>
        <div className="fieldpair">
          {["bust", "waist", "length"].map((k) => (
            <Field
              key={k}
              name={k}
              label={k + " (inches)"}
              type="number"
              min=".1"
              step=".1"
              max="150"
            />
          ))}
        </div>
        <label>
          Description
          <textarea name="description" maxLength={4000} />
        </label>
        <Pricing />
        <button className="primary" disabled={busy || !file || file !== loaded}>
          Save draft
        </button>
      </form>
    );
  return (
    <>
      <h3>{p.title}</h3>
      <p>
        {v.color} · {v.size} · {v.sku}
      </p>
      <form
        onSubmit={submit((f) => {
          const sku = value(f, "sku");
          if (confirm("Save changes to this colour and size?"))
            run({
              action: "inventory",
              id: v.id,
              ...(sku !== v.sku ? { sku, oldSku: v.sku } : {}),
              stock: Number(f.get("stock")),
              price: Number(f.get("price")),
              link: value(f, "link"),
              oldPrice: v.price,
              oldStock: v.stock,
              oldLink: v.meesho_url || "",
            });
        })}
      >
        <Field
          name="sku"
          label="SKU"
          defaultValue={v.sku}
          maxLength={48}
          pattern={"[a-zA-Z0-9_\\-]+"}
          placeholder="e.g. SZ-S022-DWN-L"
          autoComplete="off"
          required={!!v.sku}
          title="Use letters, numbers, hyphens or underscores."
        />
        <small>
          Unique to this colour and size. Use letters, numbers, hyphens or
          underscores.
        </small>
        <Pricing v={v} />
        <Field
          name="link"
          type="url"
          label="Meesho product link (optional)"
          required={false}
          defaultValue={v.meesho_url || ""}
          maxLength={700}
          placeholder="https://www.meesho.com/…"
        />
        <button className="primary" disabled={busy}>
          Save variant
        </button>
      </form>
      <hr />
      <h3>All colours &amp; sizes</h3>
      <form
        onSubmit={submit((f) => {
          if (confirm("Apply these style changes to every variant?"))
            run({
              action: "product",
              id: p.id,
              title: value(f, "title"),
              description: value(f, "description"),
              active: f.has("active"),
              oldTitle: p.title,
              oldDescription: p.description || "",
              oldActive: p.active,
            });
        })}
      >
        <Field
          label="Product name"
          name="title"
          defaultValue={p.title}
          minLength={2}
          maxLength={180}
        />
        <label>
          Description
          <textarea
            rows={6}
            name="description"
            maxLength={4000}
            defaultValue={p.description || ""}
          />
        </label>
        <label>
          <input name="active" type="checkbox" defaultChecked={p.active} />{" "}
          Listed in the store
        </label>
        <button className="secondary" disabled={busy}>
          Save style
        </button>
      </form>
    </>
  );
}
function Pricing({ v }) {
  return (
    <div className="fieldpair">
      <Field
        label="Price (₹)"
        name="price"
        type="number"
        min="1"
        max="99999"
        defaultValue={v?.price}
      />
      <Field
        label="Available units"
        name="stock"
        type="number"
        min="0"
        max="9999"
        defaultValue={v?.stock ?? 0}
      />
    </div>
  );
}
