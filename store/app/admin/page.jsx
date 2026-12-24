"use client";
import { useState } from "react";
import { money } from "../../lib/catalog";
export default function Admin() {
  const [token, T] = useState(""),
    [data, D] = useState(null),
    [query, Q] = useState(""),
    [msg, M] = useState(""),
    [busy, B] = useState(false);
  async function act(payload) {
    B(true);
    M("");
    try {
      const r = await fetch("/api/store", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify(payload),
      });
      const result = await r.json();
      if (!r.ok) throw Error(result.error);
      D(result);
      M(payload.action === "list" ? "Updated" : "Saved");
    } catch (e) {
      M(e.message);
    } finally {
      B(false);
    }
  }
  return (
    <main className="admin">
      <a className="logo" href="/">
        SEISZN
      </a>
      <h2>Store management</h2>
      {msg && <p role="status">{msg}</p>}
      {!data ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            act({ action: "list" });
          }}
        >
          <label>
            Admin token
            <input
              required
              type="password"
              value={token}
              onChange={(e) => T(e.target.value)}
            />
          </label>
          <button className="solid" disabled={busy}>
            Sign in
          </button>
        </form>
      ) : (
        <>
          <div className="line">
            <button onClick={() => act({ action: "list" })}>Refresh</button>
            <button
              onClick={() => {
                D(null);
                T("");
                M("");
              }}
            >
              Sign out
            </button>
          </div>
          <h3>Recent COD orders ({data.orders.length})</h3>
          {data.orders.map((o) => (
            <details key={o.id}>
              <summary>
                {o.order_no} · {o.status} · {money(o.total)}
              </summary>
              <p>
                {o.customer_name} · {o.phone}
                <br />
                {o.address}, {o.city}, {o.state} {o.pincode}
              </p>
              {o.items.map((i, n) => (
                <p key={n}>
                  {i.qty} × {i.title} · {i.color} / {i.size}
                </p>
              ))}
              {o.status === "pending" ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    act({ action: "ship", id: o.id, awb: e.target.awb.value });
                  }}
                >
                  <input name="awb" required placeholder="Tracking number" />
                  <button disabled={busy} className="solid">
                    Mark shipped
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          "Cancel " + o.order_no + " and restore all items?",
                        )
                      )
                        act({ action: "cancel", id: o.id });
                    }}
                  >
                    Cancel order and restock
                  </button>
                </form>
              ) : (
                <p>AWB {o.awb}</p>
              )}
              {o.status === "shipped" && (
                <button
                  className="solid"
                  disabled={busy}
                  onClick={() => act({ action: "deliver", id: o.id })}
                >
                  Mark delivered
                </button>
              )}
            </details>
          ))}
          <h3>Storefront inventory</h3>
          <p>
            {data.products.length} variants ·{" "}
            {data.products.reduce((a, p) => a + p.stock, 0)} units · COD{" "}
            {data.live ? "on" : "off"}
          </p>
          <input
            placeholder="Filter by colour, title or SKU"
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
          {data.products
            .filter((v) =>
              [v.title, v.sku, v.color]
                .join(" ")
                .toLowerCase()
                .includes(query.toLowerCase()),
            )
            .map((v) => (
              <details key={v.id}>
                <summary>
                  {v.sku || v.title} · {v.color} / {v.size} · {money(v.price)} ·{" "}
                  {v.stock} left
                </summary>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.target);
                    act({
                      action: "edit",
                      id: v.id,
                      price: Number(f.get("price")),
                      previousPrice: v.price,
                      previousStock: v.stock,
                      stock: Number(f.get("stock")),
                      url: f.get("url").trim(),
                      enabled: f.has("enabled"),
                    });
                  }}
                >
                  <p>{v.title}</p>
                  <label>
                    Price ₹
                    <input
                      type="number"
                      name="price"
                      min="1"
                      defaultValue={v.price}
                      required
                    />
                  </label>
                  <label>
                    Stock
                    <input
                      type="number"
                      min="0"
                      name="stock"
                      required
                      defaultValue={v.stock}
                    />
                  </label>
                  <label>
                    Exact Meesho link
                    <input
                      type="url"
                      name="url"
                      defaultValue={data.links[v.id]?.url}
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      name="enabled"
                      defaultChecked={data.links[v.id]?.enabled}
                    />{" "}
                    Show Meesho button
                  </label>
                  <button className="solid" disabled={busy}>
                    Save changes
                  </button>
                </form>
              </details>
            ))}
        </>
      )}
    </main>
  );
}
