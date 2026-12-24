import { api, charge } from "../lib/live";
("use client");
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
const slides = [
  ["The everyday edit", "Everyday,", "reimagined.", "Shop the edit", "All"],
  ["Tops", "In full", "bloom.", "Shop tops", "Tops"],
  ["Tunics", "A softer", "silhouette.", "Shop tunics", "Tunics"],
];
function Garment({ v, loading = "eager" }) {
  const [failed, set] = useState(0);
  const sources = [
    v.img,
    v.img?.startsWith("/catalog/") &&
      shopImages + "/" + v.img.split("/").at(-1),
    v.sku && "/edit-v2/" + v.sku + ".webp",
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
      onCancel={close}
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
  const [cat, C] = useState("All"),
    [slide, S] = useState(0),
    [panel, P] = useState(""),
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
  const items = products.filter((v) => bag[v.id] > 0),
    count = items.reduce((a, v) => a + bag[v.id], 0),
    subtotal = items.reduce((a, v) => a + v.price * bag[v.id], 0);
  const invalid = items.some((v) => bag[v.id] > v.stock || !v.ready);
  function open(n) {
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
  function shop(c) {
    if (c) {
      clear();
      C(c);
    }
    open("");
    requestAnimationFrame(() =>
      document.getElementById("edit").scrollIntoView(),
    );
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
  const { fee, shipping: delivery, total } = charge(subtotal, method === "COD");
  const [review, reviewBag] = useState("");
  const snapshot = JSON.stringify(items.map((v) => [v.id, bag[v.id], v.price]));
  function begin() {
    if (!live || invalid || !count) return;
    choose("COD");
    reviewBag(snapshot);
    open("Checkout");
  }
  function record(x) {
    const updated = [
      x,
      ...saved("orders", []).filter((y) => y.id !== x.id),
    ].slice(0, 30);
    D(updated);
  }
  async function status(o) {
    try {
      const update = await api({ action: "status", id: o.id });
      record({ ...o, ...update });
      if (update.status === "paid" && saved("attempt", {}).id === o.requestId) {
        save("attempt", {});
        B({});
      }
      N("Order status updated");
    } catch {
      N("Could not retrieve order status.");
    }
  }
  async function submit(e) {
    e.preventDefault();
    if (!live || pending || !count || invalid || review !== snapshot) return;
    L(true);
    N("");
    try {
      const customer = Object.fromEntries(
        [...new FormData(e.currentTarget)].map(([k, v]) => [k, v.trim()]),
      );
      const lines = items.map((v) => ({
        id: v.id,
        qty: bag[v.id],
        price: v.price,
      }));
      const stamp = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(
              JSON.stringify([lines, customer, method, total]),
            ),
          ),
        ),
      ).join("-");
      const old = saved("attempt", {});
      const id = old.stamp === stamp ? old.id : crypto.randomUUID();
      save("attempt", { id, stamp });
      if (method === "Prepaid" && !window.Razorpay)
        await new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "https://checkout.razorpay.com/v1/checkout.js";
          script.onload = resolve;
          script.onerror = () => reject(Error("Payment gateway unavailable."));
          document.head.appendChild(script);
        });
      const o = await api({
        action: "checkout",
        method,
        customer,
        total,
        items: lines,
        id,
      });
      const result = {
        id: o.id,
        no: o.no,
        total: o.total,
        method,
        status: o.status,
        requestId: id,
      };
      record(result);
      if (method === "Prepaid" && o.status === "pending") {
        P("");
        const proof = await new Promise((resolve, reject) => {
          const razor = new window.Razorpay({
            key: o.publicKey,
            order_id: o.gateway,
            amount: o.total * 100,
            currency: "INR",
            name: "SEISZN",
            prefill: {
              name: customer.name,
              contact: customer.phone,
              email: customer.email,
            },
            handler: resolve,
            modal: {
              ondismiss: () =>
                reject(
                  Error(
                    "Payment window closed. Check status before retrying. Unpaid reservations expire after 30 minutes.",
                  ),
                ),
            },
          });
          razor.open();
        });
        const confirmed = await api({
          action: "confirm",
          id: o.id,
          payment: proof.razorpay_payment_id,
          signature: proof.razorpay_signature,
        });
        if (confirmed.status !== "paid")
          throw Error(
            "Payment requires review. Contact @seiszn.in before retrying.",
          );
        result.status = "paid";
        record(result);
      }
      R(result);
      B({});
      save("attempt", {});
      open("Order received");
    } catch (err) {
      if (err.reset) save("attempt", {});
      if (method === "Prepaid") P("My orders");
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
        <a className="logo" href="./">
          SEISZN
        </a>
        <div className="icons">
          <button
            className="desk"
            onClick={() => open("Search")}
            aria-label="Search"
          >
            <Search />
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
      <section className={"hero s" + slide}>
        <img
          key={slide}
          fetchPriority="high"
          src={
            slide === 0
              ? "/edit-v2/cover.webp"
              : products.find((v) => v.code === (slide === 1 ? 19 : 22))?.img ||
                "/edit-v2/cover.webp"
          }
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
      <main id="edit">
        <div className="line heading">
          <h2>
            {fit ? "Your fit edit" : query ? "Search results" : "Shop the edit"}
          </h2>
          <div className="tabs">
            {categories.map((c) => (
              <button
                key={c}
                className={cat === c ? "on" : ""}
                onClick={() => C(c)}
              >
                {c}{" "}
                {c === "All" ? (
                  <span>({new Set(products.map((v) => v.group)).size})</span>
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
            <button className="under" onClick={clear}>
              Clear all
            </button>
          </p>
        )}
        <div className="grid">
          {list.map((v, i) => (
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
        {!list.length &&
          empty("No matching styles. Try a different size or measurement.")}
      </main>
      <section className="fitbanner">
        <Ruler size={36} />
        <h2>Go beyond the label.</h2>
        <p>Compare the measurements of a favourite top with our pieces.</p>
        <button className="solid" onClick={() => open("Find my fit")}>
          Find my fit <ArrowRight />
        </button>
      </section>
      <footer>
        <a className="logo" href="./">
          SEISZN
        </a>
        {meesho}
        <button onClick={() => open("My orders")}>My orders</button>
        <button onClick={() => open("Shopping guide")}>Shopping guide</button>
        <a
          href="https://www.instagram.com/seiszn.in/"
          target="_blank"
          rel="noreferrer"
        >
          <Camera size={18} /> @seiszn.in
        </a>
      </footer>
      {panel && (
        <Sheet key={panel} name={panel} close={() => !pending && open("")}>
          {panel === "Menu" && (
            <div className="menu">
              {nav}
              {meesho}
              <button onClick={() => open("My orders")}>My orders</button>
              <button onClick={() => open("Shopping guide")}>
                Shopping guide
              </button>
            </div>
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
                Contact @seiszn.in for delivery coverage, return eligibility and
                assistance before you order.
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
              <button className="under" onClick={clear}>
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
                clear();
                F(f);
                shop();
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
                {invalid && <p>Remove unavailable items before checkout.</p>}
                {live ? (
                  <>
                    <p>
                      Shipping {subtotal >= 999 ? "free" : "₹59"} · ₹30 extra
                      for cash on delivery
                    </p>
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
            <form onSubmit={submit}>
              {items.map((v) => (
                <p key={v.id}>
                  {bag[v.id]} × {v.title} · {v.color} / {v.size} ·{" "}
                  {money(bag[v.id] * v.price)}
                </p>
              ))}
              <h3>Delivery address</h3>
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
              <h3>Payment</h3>
              <label>
                <input
                  type="radio"
                  checked={method === "COD"}
                  onChange={() => choose("COD")}
                />{" "}
                Cash on delivery (+₹30)
              </label>
              {online && (
                <label>
                  <input
                    type="radio"
                    checked={method === "Prepaid"}
                    onChange={() => choose("Prepaid")}
                  />{" "}
                  Pay online with Razorpay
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
                relevant payment and delivery providers. Contact @seiszn.in for
                returns and delivery questions.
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
              <Check />
              <h3>{receipt.no}</h3>
              <p>
                {receipt.method === "COD"
                  ? "Order received. Pay " +
                    money(receipt.total) +
                    " on delivery."
                  : "Payment confirmed · " + money(receipt.total)}
              </p>
              <p>
                Save your order number. We’ll use your delivery details to
                fulfil the order.
              </p>
              <button className="solid" onClick={() => open("My orders")}>
                My orders
              </button>
            </>
          )}
          {panel === "My orders" && (
            <>
              <p>Orders placed on this device</p>
              {past.map((o) => (
                <div key={o.id}>
                  <h3>{o.no}</h3>
                  <p>
                    {money(o.total)} · {o.method} · {o.status} {o.courier}{" "}
                    {o.awb}
                  </p>
                  <button className="under" onClick={() => status(o)}>
                    Refresh status
                  </button>
                </div>
              ))}
              {!past.length && <p>No orders on this device yet.</p>}
            </>
          )}
          {panel !== "Order enquiry" && notice && <p role="alert">{notice}</p>}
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
