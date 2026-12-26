import React, { useEffect, useState } from "react";
import { Truck } from "lucide-react";
import { deliveryQuote } from "../lib/live";
export function Mark({ name, decorative = false }) {
  return (
    <img
      src={"/edit-v2/partners/" + name.toLowerCase() + ".svg"}
      alt={decorative ? "" : name}
      className={"partnerMark mark-" + name.toLowerCase()}
    />
  );
}
export function Methods() {
  return (
    <span className="paymentMarks">
      {["UPI", "Visa", "Mastercard", "RuPay"].map((name) => (
        <Mark key={name} name={name} />
      ))}
    </span>
  );
}
export function Partners() {
  return (
    <div className="partners">
      <div>
        <span>Shipping via</span>
        <Mark name="Shiprocket" />
      </div>
      <div>
        <span>Online payments via</span>
        <Mark name="Razorpay" />
      </div>
      <Methods />
    </div>
  );
}
const cache = new Map();
const validPin = /^[1-9][0-9]{5}$/;
const format = (iso, year) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: year ? "numeric" : undefined,
    timeZone: "UTC",
  });
function range({ from, to }) {
  const cross = from.slice(0, 4) !== to.slice(0, 4);
  return from === to
    ? format(to, false)
    : format(from, cross) + " – " + format(to, cross);
}
export function Estimate({
  pin,
  setPin,
  units = 1,
  cod = false,
  checkout = false,
}) {
  const [response, done] = useState(null),
    [attempt, retry] = useState(0),
    [invalid, warn] = useState(false);
  const key = [pin, cod, units].join("-");
  const valid = validPin.test(pin);
  useEffect(() => {
    if (!valid) {
      done(null);
      return;
    }
    const hit = cache.get(key);
    if (hit?.until > Date.now()) {
      done({ key, ...hit.value });
      return;
    }
    let active = true;
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 16000);
    const debounce = setTimeout(async () => {
      try {
        const value = await deliveryQuote(pin, cod, units, ctrl.signal);
        if (!active) return;
        if (value.status === "estimate" && value.from && value.to) {
          if (cache.size > 30) cache.clear();
          cache.set(key, { value, until: Date.now() + 300000 });
        }
        done({ key, ...value });
      } catch {
        if (active) done({ key, status: "unavailable" });
      } finally {
        clearTimeout(timeout);
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(debounce);
      clearTimeout(timeout);
      ctrl.abort();
    };
  }, [key, valid, attempt]);
  const quote = valid && response?.key === key ? response : null;
  const check = () => {
    warn(!valid);
    if (valid) {
      cache.delete(key);
      done(null);
      retry((n) => n + 1);
    }
  };
  const bad = (invalid && !valid) || (pin.length === 6 && !valid);
  return (
    <section
      className={"pinQuote" + (checkout ? " atCheckout" : "")}
      aria-label="Estimated delivery"
    >
      <div className="pinHeader">
        <Truck size={17} />
        <b>Estimated delivery</b>
        <Mark name="Shiprocket" />
      </div>
      {!checkout && (
        <div className="pinEntry">
          <input
            aria-label="Delivery PIN code"
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            value={pin}
            maxLength={6}
            placeholder="Enter 6-digit PIN code"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                check();
              }
            }}
            onChange={(e) => {
              warn(false);
              setPin(e.target.value.replace(/[^0-9]/g, "").slice(0, 6));
            }}
          />
          <button type="button" onClick={check} disabled={valid && !quote}>
            {quote?.status === "unavailable" ? "Retry" : "Check"}
          </button>
        </div>
      )}
      <div className="pinResponse" role="status" aria-live="polite">
        {bad ? (
          "Enter a valid 6-digit Indian PIN code."
        ) : !valid ? (
          checkout ? (
            "Enter your PIN code above to see delivery dates."
          ) : null
        ) : !quote ? (
          "Checking delivery to " + pin + "…"
        ) : quote.status === "estimate" ? (
          <>
            <strong>{range(quote)}</strong> <span>to {pin}</span>
            <small>
              Includes 1–2 working days for dispatch.{" "}
              {checkout
                ? cod
                  ? "Cash on delivery"
                  : "Prepaid"
                : "Prepaid estimate"}{" "}
              · Dates may vary.
            </small>
          </>
        ) : quote.status === "no_quote" ? (
          <span>
            No {cod ? "COD" : "prepaid"} courier found for {pin}.{" "}
            {cod
              ? "Try paying online or check the PIN code."
              : "Check the PIN code or contact us."}
          </span>
        ) : (
          <span>
            Live estimate unavailable. Delivery usually takes 3–7 working days
            after dispatch.{" "}
            {checkout && (
              <button className="under" type="button" onClick={check}>
                Retry
              </button>
            )}
          </span>
        )}
      </div>
    </section>
  );
}
