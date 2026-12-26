import React, { useEffect, useRef, useState } from "react";
import { Bell, Volume2, VolumeX, X } from "lucide-react";
import { money } from "../lib/catalog";

function chime(context) {
  if (context?.state !== "running") return;
  const tone = context.createOscillator();
  const level = context.createGain();
  const t = context.currentTime;
  tone.frequency.value = 860;
  level.gain.setValueAtTime(0, t);
  level.gain.linearRampToValueAtTime(0.1, t + 0.015);
  level.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
  tone.connect(level).connect(context.destination);
  tone.start(t);
  tone.stop(t + 0.46);
}

export function OrderAlerts({ orders, open, blocked, offline }) {
  const seen = useRef(null);
  const context = useRef(null);
  const [sound, setSound] = useState(false);
  const [soundError, setSoundError] = useState(false);
  const [pending, setPending] = useState([]);
  const latest = orders.slice(0, 100);
  const actionable = latest.filter((o) => {
    const s = [o.seiszn_sales].flat()[0] || {};
    return (
      !s.payment_alert &&
      s.case_state !== "Requested" &&
      s.fulfillment === "unpacked" &&
      ((s.method === "COD" && o.status === "pending") ||
        (s.method === "Prepaid" && o.status === "paid"))
    );
  });
  const items = actionable.filter((o) => pending.includes(o.id));
  const current = items[0];
  useEffect(() => {
    // Start with the current page as the baseline. Loading older pages is silent.
    const existing = seen.current;
    const ids = actionable.map((o) => o.id);
    seen.current = new Set(ids);
    if (!existing) return;
    const fresh = ids.filter((id) => !existing.has(id));
    setPending((old) => [...old.filter((id) => ids.includes(id)), ...fresh]);
    if (fresh.length && sound) chime(context.current);
  }, [orders]);
  useEffect(
    () => () => {
      context.current?.close();
    },
    [],
  );
  useEffect(() => {
    if (!items.length) return;
    const title = document.title;
    document.title = "(" + items.length + ") New order · SEISZN";
    return () => {
      document.title = title;
    };
  }, [items.length]);
  async function toggle() {
    if (sound) return setSound(false);
    try {
      context.current ??= new AudioContext();
      await context.current.resume();
      if (context.current.state !== "running") throw Error();
      chime(context.current);
      setSound(true);
      setSoundError(false);
    } catch {
      setSoundError(true);
    }
  }
  return (
    <>
      <div className="orderWatch">
        <span>
          <Bell size={15} />
          {offline
            ? "Order check failed · Retrying"
            : "Order alerts · Checks every 30s"}
        </span>
        <button type="button" onClick={toggle} aria-pressed={sound}>
          {sound ? <Volume2 size={16} /> : <VolumeX size={16} />}
          {sound ? "Sound on" : "Enable sound"}
        </button>
      </div>
      {soundError && (
        <small role="status">
          Sound unavailable. Visual alerts are still on.
        </small>
      )}
      {current && !blocked && (
        <section className="orderPopup" role="alert">
          <Bell size={21} />
          <div>
            <b>
              {items.length === 1 ? "New order" : items.length + " new orders"}
            </b>
            <span>
              {current.order_no} ·{" "}
              {current.status === "paid" ? "Prepaid" : "COD"} ·{" "}
              {money(current.total)}
            </span>
            <button
              onClick={() => {
                setPending([]);
                open(items);
              }}
            >
              {items.length === 1 ? "View order" : "View orders"}
            </button>
          </div>
          <button
            aria-label="Dismiss new orders"
            onClick={() => setPending([])}
          >
            <X size={18} />
          </button>
        </section>
      )}
    </>
  );
}
