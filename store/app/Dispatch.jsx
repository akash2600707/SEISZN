import React, { useEffect, useState } from "react";
import { api } from "../lib/live";
import { money } from "../lib/catalog";
import { Login, useLogin, logout } from "./Account";
export default function Dispatch() {
  const { who, recover, reset } = useLogin();
  if (who === undefined)
    return <main className="authwrap">Loading account…</main>;
  if (!who || recover)
    return (
      <main className="authwrap">
        <a className="logo" href="/">
          SEISZN
        </a>
        <Login admin recover={recover} finish={() => reset(false)} who={who} />
        <a href="/" className="under">
          Back to shop
        </a>
      </main>
    );
  return <Orders key={who.id} />;
}
function Orders() {
  useEffect(() => {
    send();
  }, []);
  const [list, L] = useState(null),
    [busy, B] = useState(false),
    [note, N] = useState("");
  async function send(action = "list", id, grams) {
    if (busy) return;
    B(true);
    N("");
    try {
      if (action !== "list") {
        const r = await api({ action, id, grams });
        if (!r.ok) throw Error("Check order status before trying again.");
      }
      L(await api({ action: "list" }));
      N(
        action === "list"
          ? "Updated"
          : action === "ship"
            ? "Order submitted to Shiprocket. Arrange pickup in Shiprocket."
            : "Cancelled and restocked.",
      );
    } catch (e) {
      L(null);
      N(e.message);
    } finally {
      B(false);
    }
  }
  return (
    <main
      className="orders-admin"
      style={{ maxWidth: 880, margin: "auto", padding: "26px 20px" }}
    >
      <a href="/" className="logo">
        SEISZN
      </a>
      <h2 style={{ marginTop: 30 }}>Orders & dispatch</h2>
      <p role="status">{note}</p>
      {!list ? (
        <div className="line">
          <button className="outline" disabled={busy} onClick={() => send()}>
            Try again
          </button>
          <button className="solid" onClick={() => logout()}>
            Sign out
          </button>
        </div>
      ) : (
        <>
          <div className="line">
            <button disabled={busy} onClick={() => send()}>
              Refresh
            </button>
            <button
              disabled={busy}
              onClick={() => {
                logout();
                L(null);
                N("");
              }}
            >
              Sign out
            </button>
          </div>
          <p>
            Latest 100 website orders ·{" "}
            {list.ship ? "Shiprocket configured" : "Shiprocket setup pending"}
          </p>
          {!list.orders.length && <p>No website orders yet.</p>}
          {list.orders.map((o) => {
            const s = [o.seiszn_sales].flat()[0];
            return (
              <details key={o.id}>
                <summary>
                  {o.order_no} · {s.method} · {money(o.total)} ·{" "}
                  {s.method === "Prepaid" && o.status === "pending"
                    ? s.last_failure_at
                      ? "Payment failed · reserved"
                      : "Awaiting payment"
                    : o.status}
                </summary>
                <p>
                  {o.customer_name} · {o.phone} · {o.email}
                  <br />
                  {o.address}, {o.city}, {o.state} {o.pincode}
                </p>
                {o.order_items.map((i) => (
                  <p key={i.variant_id}>
                    {i.qty} × {i.product_title} · {i.color} / {i.size}
                  </p>
                ))}
                <p>
                  Shipping {money(o.shipping - s.cod_fee)} · COD fee{" "}
                  {money(s.cod_fee)} · {s.fulfillment} {o.shiprocket_order_id}
                </p>
                {s.payment_alert && <p role="alert">{s.payment_alert}</p>}
                {s.fulfillment === "unpacked" && (
                  <>
                    {list.ship &&
                      o.status ===
                        (s.method === "COD" ? "pending" : "paid") && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (
                              confirm(
                                "Create the Shiprocket order for " +
                                  o.order_no +
                                  "?",
                              )
                            )
                              send("ship", o.id, Number(e.target.grams.value));
                          }}
                        >
                          <label>
                            25 × 30 × 5 cm · Packed weight in grams
                            <input
                              type="number"
                              name="grams"
                              min="10"
                              max="30000"
                              required
                            />
                          </label>
                          <label>
                            <input type="checkbox" required /> Customer and
                            parcel details confirmed
                          </label>
                          <button className="solid" disabled={busy}>
                            Create Shiprocket order
                          </button>
                        </form>
                      )}
                    {o.status === "pending" && s.method === "COD" && (
                      <button
                        className="outline"
                        disabled={busy}
                        onClick={() => {
                          if (confirm("Cancel " + o.order_no + " and restock?"))
                            send("cancel", o.id);
                        }}
                      >
                        Cancel COD order
                      </button>
                    )}
                  </>
                )}
              </details>
            );
          })}
        </>
      )}
    </main>
  );
}
