"use client";
import { Estimate, Partners, Mark, Methods } from "./Delivery";
import { OrderTools, PreviousAddress } from "./OrderTools";
import { Login, useLogin } from "./Account";
import { UserRound, CircleAlert, Clock3 } from "lucide-react";
import { api, charge } from "../lib/live";

import React, { useEffect, useRef, useState } from "react";
import {
  Heart,
  Search,
  ShoppingBag,
  Ruler,
  ArrowRight,
  ArrowLeft,
  X,
  Menu,
  SlidersHorizontal,
  Plus,
  Minus,
  Check,
  ChevronDown,
  Truck,
  ExternalLink,
  Trash2,
  Camera,
  ZoomIn,
} from "lucide-react";
import { fits, money, pack, shopImages } from "../lib/catalog";
const collections = [
  ["Dresses", "dresses", "S01301.jpg"],
  ["Tops", "tops", "S02702.jpg"],
  ["Tunics", "tunics", "S02403.jpg"],
  ["Layers & sets", "sets", "S0401.webp"],
];
function shopHash(category) {
  const slug = collections.find(([name]) => name === category)?.[1];
  return slug ? "#shop/" + slug : "#shop";
}
function currentCollection() {
  if (location.hash === "#shop") return "All";
  return (
    collections.find(([name]) => shopHash(name) === location.hash)?.[0] || ""
  );
}
function homeSelection(products) {
  const available = products.filter((v) => v.ready && v.stock > 0);
  // Preserve editorial order, promoting an available colour if the first is sold out.
  const unique = available.filter(
    (v, i) => available.findIndex((x) => x.group === v.group) === i,
  );
  const tiles = collections.flatMap(([name, , filename]) => {
    const matches = unique.filter((v) => v.category === name);
    const item =
      matches.find((v) => v.img.endsWith("/" + filename)) || matches[0];
    return item ? [item] : [];
  });
  const remaining = unique.filter((v) => !tiles.includes(v));
  const picks = [];
  for (const category of ["Tunics", "Dresses", "Tops", "Tunics"]) {
    const candidate = remaining.find(
      (v) => v.category === category && !picks.includes(v),
    );
    if (candidate) picks.push(candidate);
  }
  return {
    tiles,
    picks: [...new Set([...picks, ...remaining, ...tiles])].slice(0, 4),
  };
}
const campaign = ["grove", "bloom", "dusk"];
const slides = [
  ["The everyday edit", "Everyday,", "reimagined.", "Shop collection", "All"],
  ["Tops", "In full", "bloom.", "Shop tops", "Tops"],
  ["Tunics", "A softer", "silhouette.", "Shop tunics", "Tunics"],
];
function Garment({ v, loading = "eager" }) {
  const [failed, set] = useState(0);
  const sources = [
    v.img,
    v.img?.startsWith("/catalog/") &&
      shopImages + "/" + v.img.split("/").at(-1),
    v.photoCode && "/edit-v2/" + v.photoCode + ".webp",
  ].filter(Boolean);
  return sources[failed] ? (
    <img
      src={sources[failed]}
      loading={loading}
      alt={v.title + " · " + v.color}
      onError={() => set(failed + 1)}
    />
  ) : (
    <span className="missing">Photo pending</span>
  );
}
function saved(key, init) {
  try {
    return JSON.parse(localStorage.getItem("seiszn:" + key)) ?? init;
  } catch {
    return init;
  }
}
function save(key, v) {
  try {
    localStorage.setItem("seiszn:" + key, JSON.stringify(v));
  } catch {}
}
function useSaved(key, init) {
  const [v, set] = useState(init);
  useEffect(() => {
    set(saved(key, init));
  }, []);
  return [
    v,
    (next) => {
      set(next);
      save(key, next);
    },
  ];
}
function Sheet({ name, close, children }) {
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
      aria-label={name}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section className="panel">
        <div className="line bar">
          <h2>{name}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
function LinkOut({ v }) {
  return v.url ? (
    <a className="out" href={v.url} target="_blank" rel="noopener noreferrer">
      Buy on Meesho <ExternalLink size={14} />
    </a>
  ) : null;
}
export default function Store({
  products,
  live = false,
  refresh,
  online = false,
}) {
  const { who, recover, reset } = useLogin();
  const [history, setHistory] = useState([]),
    [loading, load] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(() => !!currentCollection());
  const [cat, C] = useState(() => currentCollection() || "All"),
    [slide, S] = useState(0),
    [panel, P] = useState(
      /^\/account(\/|$)/.test(location.pathname)
        ? new URLSearchParams(location.search).get("view") === "orders"
          ? "My orders"
          : "My account"
        : "",
    ),
    [selected, V] = useState(null),
    [query, Q] = useState(""),
    [size, Z] = useState(""),
    [sort, T] = useState("Featured"),
    [price, M] = useState(""),
    [avail, A] = useState(false),
    [fit, F] = useState(null),
    [zoom, U] = useState(false);
  const [wishlist, W] = useSaved("hearts", []),
    [bag, B] = useSaved("bag", {}),
    [fitProfile, H] = useSaved("fit", null),
    [past, D] = useSaved("orders", []);
  const [notice, N] = useState(""),
    [pending, L] = useState(false),
    [receipt, R] = useState(null);
  const scope = who?.id || "guest";
  const accountRef = useRef(scope);
  accountRef.current = scope;
  useEffect(() => {
    if (recover) open("My account");
  }, [recover]);
  useEffect(() => {
    let active = true;
    setHistory([]);
    load(false);
    if (panel !== "My orders" || who === undefined) return;
    if (!who) {
      const guests = past
        .filter((o) => (!o.owner || o.owner === "guest") && o.requestId)
        .slice(0, 30);
      if (!guests.length) return;
      load(true);
      api({
        action: "guestHistory",
        receipts: guests.map(({ id, requestId }) => ({ id, requestId })),
      })
        .then((r) => {
          if (active && r.orders)
            setHistory(
              r.orders.map((o) => ({
                ...o,
                owner: "guest",
                requestId: guests.find((g) => g.id === o.id)?.requestId,
              })),
            );
        })
        .catch(() => {
          if (active) N("Refresh to check the latest order status.");
        })
        .finally(() => {
          if (active) load(false);
        });
      return () => {
        active = false;
      };
    }
    load(true);
    api({ action: "history" })
      .then((r) => {
        if (active) {
          const entries = r.orders.map((o) => ({ ...o, owner: who.id }));
          setHistory(entries);
          const match = entries.find(
            (o) => o.id === saved("attempt", {}).order,
          );
          if (match) clearAttempt(match);
        }
      })
      .catch(() => {
        if (active)
          N("Could not load account orders. Please reopen My orders.");
      })
      .finally(() => {
        if (active) load(false);
      });
    return () => {
      active = false;
    };
  }, [who?.id, who === undefined, panel]);
  const mine =
    scope === "guest"
      ? past.filter((o) => (o.owner || "guest") === scope && o.requestId)
      : [];
  const shown = [
    ...history.filter((o) => o.owner === scope),
    ...mine.filter((o) => !history.some((h) => h.id === o.id)),
  ].sort((a, b) => Date.parse(b.created || 0) - Date.parse(a.created || 0));
  const current = products.find((v) => v.id === selected?.id) || selected;
  const title = slides[slide],
    currentItems = products.filter((v) => v.group === current?.group);
  const categories = ["All", ...new Set(products.map((v) => v.category))];
  const filtered = products.filter(
    (v) =>
      (cat === "All" || v.category === cat) &&
      (!price || v.price <= Number(price)) &&
      (!size || size === v.size) &&
      (!avail || (v.ready && v.stock > 0)) &&
      fits(v, fit) &&
      [v.title, v.color, v.type, v.sku]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  if (sort !== "Featured")
    filtered.sort(
      (a, b) => (a.price - b.price) * (sort === "Price ↑" ? 1 : -1),
    );
  const list = filtered.filter(
    (v, i) => filtered.findIndex((p) => p.group === v.group) === i,
  );
  const { tiles, picks } = React.useMemo(
    () => homeSelection(products),
    [products],
  );
  const cards = catalogOpen ? list : picks;
  const items = products.filter((v) => bag[v.id] > 0),
    count = items.reduce((a, v) => a + bag[v.id], 0),
    subtotal = items.reduce((a, v) => a + v.price * bag[v.id], 0);
  const invalid = items.some((v) => bag[v.id] > v.stock || !v.ready);
  function open(n) {
    if (
      !n &&
      (panel === "My account" || panel === "My orders") &&
      location.pathname.startsWith("/account/")
    )
      window.history.replaceState({}, "", "/");
    N("");
    P(n);
  }
  function clear() {
    C("All");
    Q("");
    Z("");
    T("Featured");
    M("");
    A(false);
    F(null);
  }
  useEffect(() => {
    function restore() {
      const category = currentCollection();
      clear();
      C(category || "All");
      setCatalogOpen(!!category);
    }
    window.addEventListener("hashchange", restore);
    return () => window.removeEventListener("hashchange", restore);
  }, []);
  function updateCollection(category) {
    const hash = shopHash(category);
    if (location.hash !== hash) {
      const action = catalogOpen ? "replaceState" : "pushState";
      window.history[action]({}, "", "/" + hash);
    }
    setCatalogOpen(true);
    C(category);
  }
  function shop(c) {
    if (c) clear();
    open("");
    updateCollection(c || cat);
    requestAnimationFrame(() => {
      document.getElementById("edit")?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    });
  }
  function view(v) {
    V(v);
    U(false);
    open("Product details");
  }
  function heart(v) {
    return (
      <button
        className={"heart " + (wishlist.includes(v.id) ? "liked" : "")}
        aria-pressed={wishlist.includes(v.id)}
        aria-label={"Save " + v.title}
        onClick={() =>
          W(
            wishlist.includes(v.id)
              ? wishlist.filter((x) => x !== v.id)
              : [...wishlist, v.id],
          )
        }
      >
        <Heart size={19} />
      </button>
    );
  }
  function change(v, n) {
    let copy = { ...bag };
    if (n < 1) delete copy[v.id];
    else copy[v.id] = Math.min(n, v.stock, 10);
    B(copy);
  }
  function add(v, buy = false) {
    if (!bag[v.id] || !buy) change(v, (bag[v.id] || 0) + 1);
    open("Shopping bag");
  }
  function row(v, cart = false) {
    return (
      <div className="item" key={v.id}>
        <button onClick={() => view(v)}>
          <Garment v={v} />
        </button>
        <div>
          <button onClick={() => view(v)}>{v.title}</button>
          <p>
            {v.color} · {v.size}
          </p>
          <b>{money(v.price)}</b>
          {cart && (
            <div className="line">
              <div className="step">
                <button
                  aria-label="Decrease"
                  onClick={() => change(v, bag[v.id] - 1)}
                >
                  <Minus size={14} />
                </button>
                {bag[v.id]}
                <button
                  aria-label="Increase"
                  disabled={bag[v.id] >= Math.min(10, v.stock)}
                  onClick={() => change(v, bag[v.id] + 1)}
                >
                  <Plus size={14} />
                </button>
              </div>
              <button aria-label="Remove" onClick={() => change(v, 0)}>
                <Trash2 size={16} />
              </button>
            </div>
          )}
        </div>
        {!cart && heart(v)}
      </div>
    );
  }
  function empty(msg) {
    return (
      <div className="empty">
        <p>{msg}</p>
        <button className="solid" onClick={() => shop("All")}>
          Explore the collection <ArrowRight />
        </button>
      </div>
    );
  }
  const summary = [
    "Hi SEISZN! Please confirm availability, delivery charges and the final price for:",
    ...items.map(
      (v) =>
        bag[v.id] +
        " × " +
        v.title +
        " · " +
        v.color +
        " / " +
        v.size +
        " · " +
        money(v.price) +
        (v.sku ? " (" + v.sku + ")" : ""),
    ),
    "Bag subtotal: " + money(subtotal),
  ].join("\n");
  const meesho = (
    <a
      href="https://www.meesho.com/SEISZN?ms=2"
      target="_blank"
      rel="noopener noreferrer"
    >
      Meesho store <ExternalLink size={15} />
    </a>
  );
  async function copyBag() {
    try {
      await navigator.clipboard.writeText(summary);
      N("Copied. Paste your enquiry into an Instagram message.");
    } catch {
      N("Select the text above and copy it manually.");
    }
  }
  const [method, choose] = useState("COD");
  const [pin, setPin] = useState("");
  useEffect(() => {
    setPin("");
  }, [scope]);
  const { fee, shipping: delivery, total } = charge(subtotal, method === "COD");
  const [review, reviewBag] = useState("");
  const snapshot = JSON.stringify(
    items.map((v) => [v.id, bag[v.id], v.price, v.size, v.color]),
  );
  function begin() {
    if (!live || invalid || !count) return;
    choose("COD");
    reviewBag(snapshot);
    open("Checkout");
  }
  function record(x) {
    if (scope !== accountRef.current) return;
    const { publicKey, gateway, ...info } = x;
    x = { ...info, owner: scope };
    setHistory((list) => list.map((h) => (h.id === x.id ? x : h)));
    const updated = [
      ...(scope === "guest"
        ? [
            {
              id: x.id,
              no: x.no,
              total: x.total,
              requestId: x.requestId,
              status: x.status,
              created: x.created,
              method: x.method,
              owner: "guest",
              failed: x.failed,
              review: x.review,
              expires: x.expires,
              waiting: x.waiting,
            },
          ]
        : []),
      ...saved("orders", []).filter(
        (y) => (!y.owner || y.owner === "guest") && y.id !== x.id,
      ),
    ].slice(0, 30);
    D(updated);
  }
  function finished(x) {
    return (
      x.status === "paid" || x.status === "shipped" || x.status === "delivered"
    );
  }
  function clearAttempt(o) {
    if (scope !== accountRef.current) return;
    const old = saved("attempt", {});
    if (old.id !== o.requestId && old.order !== o.id) return;
    if (
      (finished(o) || o.method === "COD") &&
      old.bag === JSON.stringify(saved("bag", {}))
    )
      B({});
    if (
      finished(o) ||
      o.method === "COD" ||
      ["cancelled", "failed"].includes(o.status)
    )
      save("attempt", {});
  }
  async function loadGateway() {
    if (window.Razorpay) return;
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const timeout = setTimeout(
        () => reject(Error("Razorpay took too long to load. Try again.")),
        18000,
      );
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => {
        clearTimeout(timeout);
        resolve();
      };
      script.onerror = () => {
        clearTimeout(timeout);
        reject(Error("Razorpay could not load. Check your connection."));
      };
      document.head.appendChild(script);
    });
  }
  async function payNow(o, customer) {
    if (!o.gateway || !o.publicKey)
      throw Error("Payment is not ready. Refresh the order before retrying.");
    await loadGateway();
    P("");
    let failure = false;
    const proof = await new Promise((resolve, reject) => {
      const razor = new window.Razorpay({
        key: o.publicKey,
        order_id: o.gateway,
        amount: o.total * 100,
        currency: "INR",
        name: "SEISZN",
        image: new URL("/edit-v2/forest/icon.webp", location.origin).href,
        theme: { color: "#183D32" },
        retry: { enabled: false },
        ...(customer
          ? {
              prefill: {
                name: customer.name,
                contact: customer.phone,
                email: customer.email,
              },
            }
          : {}),
        handler: resolve,
        modal: { ondismiss: () => resolve(null) },
      });
      razor.on("payment.failed", () => {
        failure = true;
        resolve(null);
      });
      razor.open();
    });
    if (proof) {
      try {
        const receipt = await api({
          action: "confirm",
          requestId: o.requestId,
          id: o.id,
          payment: proof.razorpay_payment_id,
          signature: proof.razorpay_signature,
        });
        if (receipt.status === "paid")
          return { ...o, status: "paid", failed: false };
        if (receipt.status === "review") return { ...o, review: true };
      } catch {}
    }
    const fresh = await api({
      action: "status",
      id: o.id,
      requestId: o.requestId,
    }).catch(() => ({
      ...o,
      waiting: !!proof,
      failed: failure,
    }));
    return {
      ...o,
      ...fresh,
      failed: !finished(fresh) && (failure || fresh.failed),
      dismissed: !proof && !failure,
    };
  }
  function settle(result, showReceipt) {
    if (scope !== accountRef.current) return;
    record(result);
    clearAttempt(result);
    if (result.review) {
      open("My orders");
      N(
        "Payment needs review. Email support@seiszn.in with your order number. Do not pay again.",
      );
      return;
    }
    if (showReceipt && (finished(result) || result.method === "COD")) {
      R(result);
      open("Order received");
      return;
    }
    open("My orders");
    if (result.request) N("Request status updated.");
    else if (result.status === "shipped" || result.status === "delivered")
      N("Delivery status updated.");
    else if (finished(result)) N("Payment confirmed.");
    else if (result.status === "cancelled")
      N(
        result.method === "COD"
          ? "Order cancelled."
          : "Reservation expired. Check availability in your bag.",
      );
    else if (result.waiting)
      N("Payment is processing. Please do not pay again.");
    else if (result.failed)
      N("Payment failed. You can retry this order while it is reserved.");
    else if (result.dismissed)
      N("Payment window closed. Your order is still unpaid.");
    else N("Order status updated.");
  }
  async function status(o, retry = false) {
    if (pending) return;
    L(true);
    N("");
    try {
      const state = await api({
        action: retry ? "resume" : "status",
        id: o.id,
        requestId: o.requestId,
      });
      const updated = { ...o, ...state };
      if (retry && state.gateway) {
        settle(await payNow(updated), true);
      } else settle(updated, retry);
    } catch (err) {
      P("My orders");
      N(err.message || "Could not check payment. Refresh before trying again.");
    } finally {
      L(false);
      refresh();
    }
  }
  // Poll only while the shopper is waiting in order history. A signed webhook
  // or the server-side provider lookup can complete a delayed confirmation.
  const watching = shown.find(
    (o) =>
      o.method === "Prepaid" &&
      o.status === "pending" &&
      !o.review &&
      !o.failed,
  );
  useEffect(() => {
    if (panel !== "My orders" || !watching || pending || loading) return;
    let active = true,
      attempts = 0,
      running = false;
    const timer = setInterval(async () => {
      if (document.hidden || running) return;
      if (++attempts >= 6) clearInterval(timer);
      running = true;
      try {
        const result = await api({
          action: "status",
          id: watching.id,
          requestId: watching.requestId,
        });
        if (
          active &&
          (result.status !== "pending" ||
            result.failed ||
            result.review ||
            !!result.waiting !== !!watching.waiting)
        ) {
          settle({ ...watching, ...result }, false);
          refresh();
        }
      } catch {
      } finally {
        running = false;
      }
    }, 8000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [panel, watching?.id, watching?.waiting, pending, loading, scope]);
  function displayStatus(o) {
    if (o.review) return "Needs review";
    if (o.status === "cancelled")
      return o.requestState === "Refund recorded"
        ? "Cancelled · Refund recorded"
        : o.method === "COD"
          ? "Cancelled"
          : "Reservation expired";
    if (o.status !== "pending")
      return (
        {
          paid: "Payment successful",
          shipped: "Shipped",
          delivered: "Delivered",
          failed: "Payment failed",
        }[o.status] || o.status
      );
    if (o.method === "COD") return "Cash on delivery";
    return o.waiting
      ? "Confirming payment"
      : o.failed
        ? "Payment failed"
        : "Awaiting payment";
  }
  async function submit(e) {
    e.preventDefault();
    if (!live || pending || !count || invalid || review !== snapshot) return;
    L(true);
    N("");
    try {
      const selectionConfirmed =
        e.currentTarget.querySelector("[data-confirm]")?.checked === true;
      const customer = Object.fromEntries(
        [...new FormData(e.currentTarget)].map(([k, v]) => [k, v.trim()]),
      );
      const lines = items.map((v) => ({
        id: v.id,
        qty: bag[v.id],
        size: v.size,
        color: v.color,
        price: v.price,
      }));
      const stamp = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(
              JSON.stringify([lines, customer, method, total, scope]),
            ),
          ),
        ),
      ).join("-");
      const old = saved("attempt", {});
      const id = old.stamp === stamp ? old.id : crypto.randomUUID();
      const attempt = { id, stamp, bag: JSON.stringify(bag) };
      save("attempt", attempt);
      if (method === "Prepaid") await loadGateway();
      const o = await api({
        action: "checkout",
        selectionConfirmed,
        signedIn: !!who,
        method,
        customer,
        total,
        items: lines,
        id,
      });
      save("attempt", { ...attempt, order: o.id });
      const result = {
        ...o,
        method,
        requestId: id,
        owner: scope,
        created: new Date().toISOString(),
      };
      record(result);
      settle(
        method === "Prepaid" && o.status === "pending"
          ? await payNow(result, customer)
          : result,
        true,
      );
    } catch (err) {
      if (err.reset) save("attempt", {});
      if (method === "Prepaid" && saved("attempt", {}).order) P("My orders");
      N(err.message || "Check your order status before retrying.");
    } finally {
      L(false);
      refresh();
    }
  }
  const fitButton = (
    <button onClick={() => open("Find my fit")}>
      <Ruler size={19} />
      Find my fit
    </button>
  );
  const nav = (
    <>
      <button onClick={() => shop("All")}>Shop all</button>
      {["Dresses", "Tops", "Tunics"].map((c) => (
        <button key={c} onClick={() => shop(c)}>
          {c}
        </button>
      ))}
      {fitButton}
    </>
  );
  const filters = !!(query || size || price || fit || avail || cat !== "All");
  return (
    <>
      <div className="note">
        <span>✧</span> Hand-measured pieces &nbsp; · &nbsp; Find your fit in
        inches <span>✧</span>
      </div>
      <header>
        <nav>{nav}</nav>
        <div className="mobile">
          <button aria-label="Menu" onClick={() => open("Menu")}>
            <Menu />
          </button>
          <button aria-label="Search" onClick={() => open("Search")}>
            <Search />
          </button>
        </div>
        <a className="logo" href="/">
          <img
            className="brandName"
            src="/edit-v2/forest/wordmark.webp"
            alt="SEISZN"
            width="640"
            height="213"
          />
        </a>
        <div className="icons">
          <button
            className="desk"
            onClick={() => open("Search")}
            aria-label="Search"
          >
            <Search />
          </button>
          <button
            aria-label="My account"
            className="acct"
            onClick={() => open("My account")}
          >
            <UserRound />
            <span>{who ? "Account" : "Sign in"}</span>
          </button>
          <button aria-label="Wishlist" onClick={() => open("Wishlist")}>
            <Heart />
            {!!wishlist.length && <sup>{wishlist.length}</sup>}
          </button>
          <button
            aria-label="Shopping bag"
            onClick={() => open("Shopping bag")}
          >
            <ShoppingBag />
            <span>Bag ({count})</span>
            {!!count && <sup className="mobile">{count}</sup>}
          </button>
        </div>
      </header>
      {!catalogOpen && (
        <section className={"hero s" + slide} aria-label="Featured collections">
          <img
            key={slide}
            fetchPriority="high"
            src={`/edit-v2/forest/${campaign[slide]}.webp`}
            onError={(e) => {
              if (!e.currentTarget.src.endsWith("/edit-v2/cover.webp"))
                e.currentTarget.src = "/edit-v2/cover.webp";
            }}
            alt=""
          />
          <div className="copy" key={title[0]}>
            <small>
              <i />
              {title[0]}
            </small>
            <h1>
              {title[1]}
              <br />
              <em>{title[2]}</em>
            </h1>
            <div className="actions">
              <button className="light" onClick={() => shop(title[4])}>
                {title[3]}
                <ArrowRight size={19} />
              </button>
              <button className="under" onClick={() => open("Find my fit")}>
                Find my fit <Ruler size={17} />
              </button>
            </div>
          </div>
          <div className="pager">
            <span>0{slide + 1}</span>
            <i>
              <b style={{ width: ((slide + 1) * 100) / 3 + "%" }} />
            </i>
            03
            <button
              aria-label="Previous slide"
              onClick={() => S((slide + 2) % 3)}
            >
              <ArrowLeft size={19} />
            </button>
            <button aria-label="Next slide" onClick={() => S((slide + 1) % 3)}>
              <ArrowRight size={19} />
            </button>
          </div>
        </section>
      )}
      <main
        id="edit"
        className={catalogOpen ? "catalogView" : "homeView"}
        tabIndex={-1}
      >
        {catalogOpen ? (
          <>
            <a className="homeLink" href="/">
              <ArrowLeft size={16} /> Home
            </a>
            <div className="line heading">
              <h1>
                {fit
                  ? "Your fit edit"
                  : query
                    ? "Search results"
                    : "Collection"}
              </h1>
              <div className="tabs">
                {categories.map((c) => (
                  <button
                    key={c}
                    aria-pressed={cat === c}
                    className={cat === c ? "on" : ""}
                    onClick={() => updateCollection(c)}
                  >
                    {c}{" "}
                    {c === "All" ? (
                      <span>
                        ({new Set(products.map((v) => v.group)).size})
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
              <button className="filter" onClick={() => open("Filters")}>
                <SlidersHorizontal size={16} />
                Filters{size || price || avail ? " •" : ""}
              </button>
            </div>
            {filters && (
              <p className="result">
                {list.length} styles {size} {query && "· “" + query + "”"}{" "}
                {fit && "· Within 1″ of your target measurements"}{" "}
                <button className="under" onClick={() => shop("All")}>
                  Clear all
                </button>
              </p>
            )}
          </>
        ) : (
          <>
            {tiles.length > 0 && (
              <section className="categoryShelf" aria-labelledby="byCategory">
                <div className="line shelfHead">
                  <h2 id="byCategory">Shop by category</h2>
                  <button className="seeMore" onClick={() => shop("All")}>
                    View all <ArrowRight size={18} />
                  </button>
                </div>
                <div className="categoryPhotos">
                  {tiles.map((v) => (
                    <button
                      className="categoryLink"
                      key={v.category}
                      onClick={() => shop(v.category)}
                      aria-label={"Shop " + v.category}
                    >
                      <Garment v={v} loading="lazy" />
                      <span>
                        {v.category}
                        <ArrowRight aria-hidden="true" />
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            <div className="shelfHead">
              <small>Selected in Chennai</small>
              <h2>The SEISZN edit</h2>
            </div>
          </>
        )}
        <div className="grid">
          {cards.map((v, i) => (
            <article key={v.id}>
              <div className="photo">
                <button className="pic" onClick={() => view(v)}>
                  <Garment v={v} loading={i < 4 ? "eager" : "lazy"} />
                </button>
                {heart(v)}
                <button
                  className="quick"
                  onClick={() => view(v)}
                  aria-label={"Quick shop " + v.color}
                >
                  <Plus size={18} />
                </button>
                {!v.stock && <small>Sold out</small>}
              </div>
              <div className="line info">
                <button onClick={() => view(v)}>{v.title}</button>
                <b>{money(v.price)}</b>
              </div>
              <p>
                {v.color} · {v.size}{" "}
                {v.measure && " · Bust " + v.measure.Bust + "″"}
              </p>
              {products.filter((x) => x.group === v.group).length > 1 && (
                <button className="options" onClick={() => view(v)}>
                  View {products.filter((x) => x.group === v.group).length}{" "}
                  options <ArrowRight size={13} />
                </button>
              )}
              <LinkOut v={v} />
            </article>
          ))}
        </div>
        {catalogOpen &&
          !list.length &&
          empty("No matching styles. Try a different size or measurement.")}
        {!catalogOpen && (
          <>
            {!picks.length && (
              <p>Check the full collection for current availability.</p>
            )}
            <button className="solid browseAll" onClick={() => shop("All")}>
              Shop all styles <ArrowRight size={18} />
            </button>
          </>
        )}
      </main>
      <section className="fitbanner">
        <img
          src="/edit-v2/forest/measure.webp"
          width="1100"
          height="733"
          loading="lazy"
          alt="Measuring tape on a folded green striped shirt"
        />
        <div>
          <Ruler size={36} />
          <h2>Go beyond the label.</h2>
          <p>Compare the measurements of a favourite top with our pieces.</p>
          <button className="solid" onClick={() => open("Find my fit")}>
            Find my fit <ArrowRight />
          </button>
        </div>
      </section>
      {!catalogOpen && (
        <section className="homeCare" aria-labelledby="shoppingNotes">
          <div>
            <small>SEISZN · Chennai</small>
            <h2 id="shoppingNotes">Before you order</h2>
            <p>
              We pick small batches of womenswear in Chennai and measure each
              piece by hand. Check the size and colour on the product page
              before adding it to your bag.
            </p>
            <a href="/about/" className="seeMore">
              About SEISZN <ArrowRight size={16} />
            </a>
          </div>
          <div className="questions">
            <details>
              <summary>When will my order arrive?</summary>
              <p>
                We dispatch in 1–2 working days. Delivery usually takes another
                3–7 working days. Check your PIN code for a more specific
                estimate.
              </p>
              <button
                className="seeMore"
                onClick={() => open("Delivery estimate")}
              >
                Check delivery <Truck size={17} />
              </button>
            </details>
            <details>
              <summary>How much do shipping and COD cost?</summary>
              <p>
                Shipping is ₹59, or free on orders of ₹999 and above. Cash on
                delivery adds ₹30, including on orders with free shipping.
              </p>
              <a href="/policies/shipping/" className="seeMore">
                Shipping policy <ArrowRight size={16} />
              </a>
            </details>
            <details>
              <summary>What can I return?</summary>
              <p>
                For a wrong, damaged or defective item, email us within 7 days
                of delivery with your order number and unpacking video. We cover
                eligible return shipping. Please check your measurements before
                ordering, as fit and colour preferences aren’t covered.
              </p>
              <a href="/policies/returns/" className="seeMore">
                Returns and refunds <ArrowRight size={16} />
              </a>
            </details>
            <details>
              <summary>Need help choosing a size?</summary>
              <p>
                Lay a favourite top flat and measure from one underarm to the
                other. Double that width for the bust measurement in inches,
                then compare it with our size chart.
              </p>
              <a className="seeMore" href="/contact/">
                Contact us <ArrowRight size={16} />
              </a>
            </details>
          </div>
        </section>
      )}
      <footer className="shopfoot">
        <div className="footlinks">
          <div>
            <a className="logo" href="/">
              <img
                className="brandName"
                src="/edit-v2/forest/wordmark.webp"
                alt="SEISZN"
                width="640"
                height="213"
              />
            </a>
            <p>Small-batch womenswear from Chennai.</p>
            <a href="mailto:support@seiszn.in">support@seiszn.in</a>
            <a
              href="https://www.instagram.com/seiszn.in/"
              target="_blank"
              rel="noreferrer"
            >
              <Camera size={16} /> @seiszn.in
            </a>
          </div>
          <div>
            <h3>Discover</h3>
            <a href="/about/">About SEISZN</a>
            <button onClick={() => open("Shopping guide")}>
              Shopping guide
            </button>
            {meesho}
          </div>
          <div>
            <h3>Customer care</h3>
            <a href="/contact/">Contact us</a>
            <button onClick={() => open("My account")}>My account</button>
            <button onClick={() => open("My orders")}>My orders</button>
          </div>
          <div>
            <h3>Policies</h3>
            <a href="/policies/shipping/">Shipping &amp; delivery</a>
            <a href="/policies/returns/">
              Returns, refunds &amp; cancellations
            </a>
            <a href="/policies/privacy/">Privacy policy</a>
            <a href="/policies/terms/">Terms of service</a>
          </div>
        </div>
        <Partners />
        <div className="footline">
          <span>© 2026 SEISZN · Chennai, India</span>
          <a href="/admin/">Admin login</a>
        </div>
      </footer>
      {panel && (
        <Sheet key={panel} name={panel} close={() => !pending && open("")}>
          {panel === "My account" && (
            <>
              {who === undefined ? (
                <p>Loading account…</p>
              ) : (
                <Login
                  who={who}
                  recover={recover}
                  finish={() => reset(false)}
                />
              )}
              {!recover && (
                <button className="outline" onClick={() => open("My orders")}>
                  {who ? "My orders" : "View guest orders"}
                  <ArrowRight size={16} />
                </button>
              )}
            </>
          )}
          {panel === "Menu" && (
            <div className="menu">
              {nav}
              <a className="carelink" href="/about/">
                About SEISZN
              </a>
              <a className="carelink" href="/contact/">
                Contact us
              </a>
              <a className="carelink" href="/policies/shipping/">
                Shipping &amp; delivery
              </a>
              <a className="carelink" href="/policies/returns/">
                Returns &amp; refunds
              </a>
              <button onClick={() => open("My account")}>
                {who ? "My account" : "Sign in / Register"}
              </button>
              {meesho}
              <button onClick={() => open("My orders")}>My orders</button>
              <button onClick={() => open("Shopping guide")}>
                Shopping guide
              </button>
            </div>
          )}
          {panel === "Delivery estimate" && (
            <>
              <p>
                Check delivery for one piece. Your final estimate updates in
                checkout based on your bag and payment method.
              </p>
              <Estimate pin={pin} setPin={setPin} />
              <button className="solid" onClick={() => shop("All")}>
                Shop all styles <ArrowRight size={16} />
              </button>
            </>
          )}
          {panel === "Shopping guide" && (
            <>
              <h3>How we measure</h3>
              <p>
                Lay a similar garment flat. Double the width across the
                underarms for bust and across the waist for waist. Measure
                shoulder to hem for length. All measurements are in inches.
              </p>
              <h3>Delivery and returns</h3>
              <p>
                {live
                  ? "₹59 delivery on orders below ₹999. Free delivery from ₹999. Cash on delivery adds ₹30."
                  : "We confirm availability and prices by Instagram message."}{" "}
                Read our <a href="/policies/shipping/">shipping policy</a> and{" "}
                <a href="/policies/returns/">returns &amp; refunds policy</a> or{" "}
                <a href="/contact/">contact us</a> before you order.
              </p>
              <h3>Your data</h3>
              <p>
                This browser keeps your saved items, fit preferences, bag and
                recent order references. Clear site data to remove them.{" "}
                {live && "Your delivery details are used to fulfil orders."}
              </p>
            </>
          )}
          {panel === "Search" && (
            <>
              <input
                autoFocus
                placeholder="Search styles, colours or SKU"
                aria-label="Search products"
                value={query}
                onChange={(e) => {
                  clear();
                  if (catalogOpen) updateCollection("All");
                  Q(e.target.value);
                }}
              />
              <p>{filtered.length} matching pieces</p>
              {filtered.map((v) => row(v))}
              {!filtered.length && empty("No results")}
            </>
          )}
          {panel === "Filters" && (
            <>
              <label>
                Size
                <select value={size} onChange={(e) => Z(e.target.value)}>
                  <option value="">Any size</option>
                  {[...new Set(products.map((v) => v.size))]
                    .sort((a, b) => a.length - b.length)
                    .map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                </select>
              </label>
              <label>
                Maximum price (₹)
                <input
                  type="number"
                  min="1"
                  placeholder="Any price"
                  value={price}
                  onChange={(e) => M(e.target.value)}
                />
              </label>
              <label>
                Sort by
                <select value={sort} onChange={(e) => T(e.target.value)}>
                  {["Featured", "Price ↑", "Price ↓"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={avail}
                  onChange={() => A(!avail)}
                />{" "}
                In stock only
              </label>
              <button className="solid" onClick={() => shop()}>
                Show {list.length} styles
              </button>
              <button
                className="under"
                onClick={() => {
                  clear();
                  updateCollection("All");
                }}
              >
                Reset filters
              </button>
            </>
          )}
          {panel === "Find my fit" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                let f = Object.fromEntries(new FormData(e.currentTarget));
                H(f);
                shop("All");
                F(f);
              }}
            >
              <p>
                Use a favourite garment or your body measurements in inches.
                We’ll show pieces within 1″ of your target in each field, using
                only matching size charts.
              </p>
              <label>
                Compare against
                <select defaultValue={fitProfile?.ease} name="ease">
                  <option value="0">A garment I own</option>
                  <option value="2">My body + 2″ room</option>
                  <option value="4">My body + 4″ room</option>
                </select>
              </label>
              {["Bust", "Waist", "Length"].map((k) => (
                <label key={k}>
                  {k} {k === "Bust" ? "(required)" : "(optional)"}
                  <input
                    name={k}
                    type="number"
                    min="10"
                    max="90"
                    step="0.5"
                    defaultValue={fitProfile?.[k]}
                    required={k === "Bust"}
                  />
                </label>
              ))}
              <p>
                Measure the full circumference for bust and waist. Length is
                shoulder to hem. Fabric stretch and cut can affect fit.
              </p>
              <button className="solid">
                Show my matches <ArrowRight />
              </button>
            </form>
          )}
          {panel === "Wishlist" &&
            (products.some((v) => wishlist.includes(v.id))
              ? products
                  .filter((v) => wishlist.includes(v.id))
                  .map((v) => row(v))
              : empty("Tap a heart to save your favourites."))}
          {panel === "Product details" && current && (
            <>
              <button
                className={"big " + (zoom ? "zoom" : "")}
                onClick={() => U(!zoom)}
              >
                <Garment key={current.id} v={current} />
                <ZoomIn />
              </button>
              <div className="line">
                <h3>{current.title}</h3>
                {heart(current)}
              </div>
              <strong>{money(current.price)}</strong>
              <p>
                {current.stock
                  ? live
                    ? "In stock"
                    : "Check availability"
                  : "Sold out"}
                {current.sku && " · " + current.sku}
              </p>
              <div className="choices">
                {currentItems.map((v) => (
                  <button
                    key={v.id}
                    className={current.id === v.id ? "picked" : ""}
                    onClick={() => view(v)}
                  >
                    <Garment v={v} loading="lazy" /> {v.color} / {v.size}
                  </button>
                ))}
              </div>
              {current.measure ? (
                <div className="chart">
                  {Object.entries(current.measure)
                    .filter(([k]) => k !== "Size")
                    .map(([k, value]) => (
                      <div key={k}>
                        {k}
                        <b>{value}″</b>
                      </div>
                    ))}
                </div>
              ) : (
                <p>Measurements unavailable for this size.</p>
              )}
              {fitButton}
              <button
                className="solid"
                disabled={
                  !current.ready ||
                  !current.stock ||
                  bag[current.id] >= current.stock
                }
                onClick={() => add(current)}
              >
                {!current.ready
                  ? "Details pending"
                  : !current.stock
                    ? "Sold out"
                    : bag[current.id] >= current.stock
                      ? "Already in bag"
                      : "Add to bag"}{" "}
                <ShoppingBag size={18} />
              </button>
              {current.ready && !!current.stock && (
                <button className="outline" onClick={() => add(current, true)}>
                  Review bag
                </button>
              )}
              {live && current.ready && !!current.stock && (
                <Estimate pin={pin} setPin={setPin} />
              )}
              <p className="caretext">
                Please check your size and colour. We cover returns for wrong,
                damaged or defective items.{" "}
                <a href="/policies/returns/" target="_blank" rel="noopener">
                  7-day return policy
                </a>
              </p>
              <LinkOut v={current} />
              {!!current.extras.length && (
                <details>
                  <summary>
                    More photos of this style <ChevronDown />
                  </summary>
                  <p>Colours may differ from your selection.</p>
                  {current.extras.map((url) => (
                    <img
                      key={url}
                      loading="lazy"
                      src={url}
                      alt={current.title + " — additional view"}
                    />
                  ))}
                </details>
              )}
              <details>
                <summary>
                  Details &amp; care <ChevronDown />
                </summary>
                <p>{current.description}</p>
              </details>
            </>
          )}
          {panel === "Shopping bag" &&
            (count ? (
              <>
                {items.map((v) => row(v, true))}
                <div className="line">
                  <h3>Subtotal</h3>
                  <b>{money(subtotal)}</b>
                </div>
                {invalid && (
                  <p>
                    Some pieces are unavailable or reserved. Check your orders
                    before removing them.
                  </p>
                )}
                {shown.some(
                  (o) => o.method === "Prepaid" && o.status === "pending",
                ) && (
                  <button className="outline" onClick={() => open("My orders")}>
                    View pending payments <ArrowRight size={16} />
                  </button>
                )}
                {live ? (
                  <>
                    <p>
                      Shipping {subtotal >= 999 ? "free" : "₹59"} · ₹30 extra
                      for cash on delivery
                    </p>
                    <Estimate pin={pin} setPin={setPin} units={count} />
                    <button
                      disabled={invalid || pending}
                      className="solid"
                      onClick={begin}
                    >
                      Checkout <ArrowRight />
                    </button>
                  </>
                ) : (
                  <p>
                    Checking live availability. If checkout is unavailable,
                    enquire below.
                  </p>
                )}
                <button
                  disabled={invalid}
                  className="outline"
                  onClick={() => open("Order enquiry")}
                >
                  Enquire on Instagram <ArrowRight />
                </button>
                <button className="under" onClick={() => shop()}>
                  Continue shopping
                </button>
              </>
            ) : (
              empty("Your bag is empty.")
            ))}
          {panel === "Checkout" && (
            <form key={scope} onSubmit={submit}>
              <div className="fitcheck" key={snapshot}>
                <div className="line">
                  <b>Check your selection</b>
                  <button
                    className="under"
                    type="button"
                    onClick={() => open("Shopping bag")}
                  >
                    Edit bag
                  </button>
                </div>
                {items.map((v) => (
                  <div key={v.id} className="fitpiece">
                    <Garment v={v} />
                    <div>
                      <div>
                        {bag[v.id]} × {v.title}
                      </div>
                      <b>
                        Size {v.size} · {v.color}
                      </b>
                      {v.measure && (
                        <small>
                          {["Bust", "Waist", "Length"]
                            .filter((k) => v.measure[k])
                            .map((k) => k + " " + v.measure[k] + "″")
                            .join(" · ")}
                        </small>
                      )}
                    </div>
                    <b>{money(bag[v.id] * v.price)}</b>
                  </div>
                ))}
                <label>
                  <input type="checkbox" data-confirm="" required /> I confirm
                  the size and colour selected.
                </label>
                <p>
                  7-day returns for wrong, damaged or defective items only. We
                  cover eligible return shipping. Please record an unpacking
                  video as proof.{" "}
                  <a href="/policies/returns/" target="_blank" rel="noopener">
                    Return details
                  </a>
                </p>
              </div>
              {!who && (
                <p>
                  Checking out as a guest.{" "}
                  <button
                    type="button"
                    className="under"
                    onClick={() => open("My account")}
                  >
                    Sign in to save orders
                  </button>
                </p>
              )}
              <h3>Delivery address</h3>
              {who && <PreviousAddress setPin={setPin} />}
              {[
                "Name",
                "Phone",
                "Email",
                "Address",
                "City",
                "State",
                "Pincode",
              ].map((k) => (
                <label key={k}>
                  {k}
                  {k === "Address" ? " (flat, street and area)" : ""}
                  <input
                    name={k.toLowerCase()}
                    {...(k === "Pincode"
                      ? {
                          value: pin,
                          inputMode: "numeric",
                          onChange: (e) =>
                            setPin(
                              e.target.value.replace(/[^0-9]/g, "").slice(0, 6),
                            ),
                        }
                      : {})}
                    defaultValue={k === "Email" ? who?.email : undefined}
                    required
                    autoComplete={
                      {
                        Name: "name",
                        Email: "email",
                        Address: "street-address",
                        City: "address-level2",
                        State: "address-level1",
                        Pincode: "postal-code",
                      }[k] || "tel-national"
                    }
                    type={
                      k === "Email" ? "email" : k === "Phone" ? "tel" : "text"
                    }
                    minLength={2}
                    maxLength={k === "Phone" ? 10 : k === "Pincode" ? 6 : 180}
                    pattern={
                      k === "Phone"
                        ? "[6-9][0-9]{9}"
                        : k === "Pincode"
                          ? "[1-9][0-9]{5}"
                          : undefined
                    }
                    placeholder={
                      k === "Phone" ? "10-digit mobile number" : undefined
                    }
                  />
                </label>
              ))}
              <Estimate
                checkout
                pin={pin}
                units={count}
                cod={method === "COD"}
              />
              <h3>Payment</h3>
              <label className="payChoice">
                <input
                  type="radio"
                  checked={method === "COD"}
                  onChange={() => choose("COD")}
                />{" "}
                <span>Cash on delivery (+₹30)</span>
              </label>
              {online && (
                <label className="payChoice">
                  <input
                    aria-label="Pay online with Razorpay"
                    type="radio"
                    checked={method === "Prepaid"}
                    onChange={() => choose("Prepaid")}
                  />{" "}
                  <span>
                    Pay online with <Mark name="Razorpay" />
                    <Methods />
                  </span>
                </label>
              )}
              <div className="line">
                Subtotal <b>{money(subtotal)}</b>
              </div>
              <div className="line">
                Shipping <b>{delivery ? money(delivery) : "Free"}</b>
              </div>
              {!!fee && (
                <div className="line">
                  COD fee <b>{money(fee)}</b>
                </div>
              )}
              <div className="line">
                <h3>Total</h3>
                <b>{money(total)}</b>
              </div>
              <p>
                Delivery within India, subject to serviceability. We use your
                details to confirm and fulfil this order and share them with the
                relevant payment and delivery providers. Review our{" "}
                <a target="_blank" rel="noopener" href="/policies/shipping/">
                  shipping
                </a>
                ,{" "}
                <a target="_blank" rel="noopener" href="/policies/returns/">
                  returns &amp; refunds
                </a>
                ,{" "}
                <a target="_blank" rel="noopener" href="/policies/privacy/">
                  privacy policy
                </a>{" "}
                and{" "}
                <a target="_blank" rel="noopener" href="/policies/terms/">
                  terms
                </a>
                .{" "}
                <a target="_blank" rel="noopener" href="/contact/">
                  Contact us
                </a>{" "}
                with questions.
              </p>
              {(!live || invalid || review !== snapshot) && (
                <p role="alert">
                  Your bag or availability has changed. Reopen your bag and
                  review it.
                </p>
              )}
              <button
                className="solid"
                disabled={
                  pending ||
                  who === undefined ||
                  !live ||
                  invalid ||
                  !count ||
                  review !== snapshot ||
                  (method === "Prepaid" && !online)
                }
              >
                {pending
                  ? "Confirming…"
                  : method === "COD"
                    ? "Place COD order · " + money(total)
                    : "Pay " + money(total)}
              </button>
            </form>
          )}
          {panel === "Order received" && receipt && (
            <>
              <div className="state green">
                <Check size={22} />
                {receipt.method === "COD"
                  ? "Order placed"
                  : "Payment successful"}
              </div>
              <h3>{receipt.no}</h3>
              <p>
                {receipt.method === "COD"
                  ? "Order received. Pay " +
                    money(receipt.total) +
                    " on delivery."
                  : "Payment confirmed · " + money(receipt.total)}
              </p>
              <p>
                Save your order number. When it arrives, record a video from the
                sealed parcel through unpacking in case you need a return.
              </p>
              <button className="solid" onClick={() => open("My orders")}>
                My orders
              </button>
            </>
          )}
          {panel === "My orders" && (
            <>
              <p>
                {who
                  ? "Orders placed while signed in"
                  : "Guest orders on this device"}
              </p>
              {!who && (
                <button className="under" onClick={() => open("My account")}>
                  Sign in for account orders
                </button>
              )}
              {loading && <p role="status">Checking order history…</p>}
              {!who && mine.length > 0 && (
                <button
                  className="under"
                  onClick={() => {
                    if (
                      confirm(
                        "Remove guest order access from this browser? This cannot be undone here.",
                      )
                    ) {
                      D([]);
                      setHistory([]);
                      save("attempt", {});
                    }
                  }}
                >
                  Clear guest history on this device
                </button>
              )}
              {shown.map((o) => (
                <section className="ordercard" key={o.id}>
                  <div className="line">
                    <b>{o.no}</b>
                    <strong>{money(o.total)}</strong>
                  </div>
                  <div
                    className={
                      "state " +
                      (o.review || (o.failed && !finished(o))
                        ? "red"
                        : finished(o)
                          ? "green"
                          : "")
                    }
                  >
                    {finished(o) ? (
                      <Check size={17} />
                    ) : o.failed || o.review ? (
                      <CircleAlert size={17} />
                    ) : (
                      <Clock3 size={17} />
                    )}
                    {displayStatus(o)}
                  </div>
                  {o.courier && (
                    <p>
                      {o.courier} · {o.awb}
                    </p>
                  )}
                  <OrderTools o={o} refresh={() => status(o)} />
                  {o.review && (
                    <p>
                      Email{" "}
                      <a href="mailto:support@seiszn.in">support@seiszn.in</a>{" "}
                      before paying again.
                    </p>
                  )}
                  {o.status === "pending" &&
                    o.method === "Prepaid" &&
                    !o.review && (
                      <>
                        <p>
                          {o.waiting
                            ? "Please wait for bank confirmation before retrying."
                            : "Unpaid items are held for 30 minutes. Retry uses the same order."}
                        </p>
                        {online && !o.waiting && (
                          <button
                            className="solid"
                            disabled={pending}
                            onClick={() => status(o, true)}
                          >
                            Retry payment · {money(o.total)}
                          </button>
                        )}
                      </>
                    )}
                  <button
                    className="under"
                    disabled={pending}
                    onClick={() => status(o)}
                  >
                    Refresh status
                  </button>
                </section>
              ))}
              {!shown.length && !loading && <p>No orders yet.</p>}
              {pending && <p role="status">Checking payment…</p>}
              <button
                className="outline"
                onClick={() => open("Shopping bag")}
                disabled={pending}
              >
                View bag
              </button>
            </>
          )}
          {panel !== "Order enquiry" && notice && (
            <p className="info" role="alert">
              {notice}
            </p>
          )}
          {panel === "Order enquiry" && (
            <>
              <p>
                Copy your selection and send it to @seiszn.in on Instagram.
                We’ll confirm stock, delivery and the final total before you
                order.
              </p>
              <textarea
                readOnly
                aria-label="Bag summary"
                onFocus={(e) => e.target.select()}
                value={summary}
                style={{
                  font: "inherit",
                  lineHeight: 1.6,
                  width: "100%",
                  padding: 14,
                  height: "13rem",
                  background: "#fff",
                  border: "1px solid #ddd",
                }}
              />
              <button className="solid" onClick={copyBag}>
                Copy bag details
              </button>
              {notice && <p role="status">{notice}</p>}
              <a
                className="outline"
                href="https://www.instagram.com/seiszn.in/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Open Instagram <ExternalLink size={16} />
              </a>
              <p>
                No order has been placed. You can also shop our available
                listings on Meesho.
              </p>
              {meesho}
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
