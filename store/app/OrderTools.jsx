import React, { useState } from "react";
import { api } from "../lib/live";
import { money } from "../lib/catalog";
import { Truck, Copy, Mail, Check } from "lucide-react";
const date = (value) =>
  new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
export function OrderTools({ o, refresh }) {
  const [pending, setPending] = useState(false),
    [note, setNote] = useState(""),
    [submitted, setSent] = useState(null);
  const active =
    o.status === "paid" || (o.method === "COD" && o.status === "pending");
  const after =
    o.status === "delivered" &&
    o.delivered &&
    Date.now() - Date.parse(o.delivered) <= 7 * 86400000;
  const step = active
    ? 0
    : o.status === "shipped"
      ? 1
      : o.status === "delivered"
        ? 2
        : -1;
  const reopened =
    after && o.request === "Cancellation" && o.requestState === "Declined";
  const reason = submitted || (reopened ? null : o.request);
  const email =
    "mailto:" +
    (after || reason ? "support" : "orders") +
    "@seiszn.in?subject=" +
    encodeURIComponent(o.no + " · " + (reason || "Order help"));
  async function request(e) {
    e.preventDefault();
    if (pending) return;
    const kind = active
      ? "Cancellation"
      : e.currentTarget.elements.reason.value;
    if (!confirm("Send a " + kind.toLowerCase() + " request for " + o.no + "?"))
      return;
    setPending(true);
    setNote("");
    try {
      await api({
        action: "requestCase",
        id: o.id,
        requestId: o.requestId,
        kind,
      });
      setSent(kind);
      await refresh();
    } catch (e) {
      setNote(e.message);
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="custTools">
      {o.created && (
        <small>
          Placed {date(o.created)} · {o.method}
        </small>
      )}
      {step >= 0 && !o.review && (
        <ol aria-label="Delivery progress">
          {["Confirmed", "Shipped", "Delivered"].map((name, i) => (
            <li
              key={name}
              className={step >= i ? "reached" : ""}
              aria-current={step === i ? "step" : undefined}
            >
              {step >= i && <Check size={13} />}
              {name}
            </li>
          ))}
        </ol>
      )}
      {o.awb && (
        <button
          className="under"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(o.awb);
              setNote("Tracking number copied.");
            } catch {
              setNote("Tracking number: " + o.awb);
            }
          }}
        >
          <Copy size={15} />
          Copy tracking number
        </button>
      )}
      {o.items?.length > 0 && (
        <details>
          <summary>Items &amp; price breakdown</summary>
          {o.items.map((i, index) => (
            <p key={index} className="line">
              <span>
                {i.qty} × {i.product_title}
                <br />
                {i.color} · {i.size}
              </span>
              <b>{money(i.qty * i.price)}</b>
            </p>
          ))}
          <p className="line">
            Subtotal <b>{money(o.subtotal)}</b>
          </p>
          <p className="line">
            Shipping <b>{o.shipping ? money(o.shipping) : "Free"}</b>
          </p>
          {!!o.fee && (
            <p className="line">
              COD fee <b>{money(o.fee)}</b>
            </p>
          )}
          <p className="line">
            Total <b>{money(o.total)}</b>
          </p>
        </details>
      )}
      {reason ? (
        <div className="casebox">
          <b>
            {reason} · {(reopened ? null : o.requestState) || "Requested"}
          </b>
          {o.reply && <p>{o.reply}</p>}
          {reason !== "Cancellation" &&
            (!o.requestState || o.requestState === "Requested") && (
              <p>
                Send your unpacking video and order number to support for
                review.
              </p>
            )}
        </div>
      ) : (
        (active || after) &&
        !o.review && (
          <details>
            <summary>
              {active ? "Request cancellation" : "Request a return"}
            </summary>
            <form onSubmit={request}>
              {active ? (
                <p>
                  We’ll check if dispatch can still be stopped. Your order stays
                  active until we confirm cancellation.
                </p>
              ) : (
                <>
                  <label>
                    Reason
                    <select name="reason" required defaultValue="">
                      <option value="" disabled>
                        Choose a reason
                      </option>
                      {["Wrong item", "Damaged item", "Defective item"].map(
                        (x) => (
                          <option key={x}>{x}</option>
                        ),
                      )}
                    </select>
                  </label>
                  <p>
                    Send your unpacking video by email after submitting. We
                    cover eligible return shipping.{" "}
                    <a href="/policies/returns/">View policy</a>
                  </p>
                </>
              )}
              <button disabled={pending} className="outline">
                {pending ? "Sending…" : "Send request"}
              </button>
            </form>
          </details>
        )
      )}
      {note && <p role="status">{note}</p>}
      <a className="under" href={email}>
        <Mail size={14} />
        {reason && reason !== "Cancellation"
          ? "Email support & attach proof"
          : "Get order help"}
      </a>
    </div>
  );
}
export function PreviousAddress({ setPin }) {
  const [busy, set] = useState(false),
    [msg, note] = useState("");
  return (
    <>
      <button
        className="under"
        type="button"
        disabled={busy}
        onClick={async (e) => {
          const form = e.currentTarget.form;
          set(true);
          note("");
          try {
            const { address } = await api({
              action: "lastAddress",
              signedIn: true,
            });
            if (!address) {
              note("No previous delivery address on this account.");
              return;
            }
            if (form.isConnected) {
              for (const [k, v] of Object.entries(address))
                if (k === "pincode") setPin(String(v || ""));
                else if (form.elements.namedItem(k))
                  form.elements.namedItem(k).value = v || "";
              note("Check your delivery details before placing the order.");
            }
          } catch {
            note("Could not load the address. Enter your details below.");
          } finally {
            set(false);
          }
        }}
      >
        <Truck size={15} />
        {busy ? "Loading…" : "Use my last delivery address"}
      </button>
      {msg && <p role="status">{msg}</p>}
    </>
  );
}
