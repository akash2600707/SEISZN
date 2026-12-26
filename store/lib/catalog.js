import photos from "./photos.json" with { type: "json" };
export const money = (n) => "₹" + n.toLocaleString("en-IN");
export const order = [
  22, 26, 24, 19, 18, 29, 27, 31, 17, 16, 33, 23, 32, 28, 30, 25,
];
export function marketplace(url) {
  try {
    let u = new URL(url);
    return u.protocol === "https:" &&
      ["meesho.com", "www.meesho.com"].includes(u.hostname) &&
      u.pathname.length > 1 &&
      !u.username &&
      !u.password
      ? u.href
      : null;
  } catch {
    return null;
  }
}
export const shopImages =
  "https://cdn.shopify.com/s/files/1/0955/3267/9455/files";
export function catalogue(rows, links = {}, base = "") {
  return rows
    .flatMap((p) =>
      p.variants.map((v) => {
        const sku = v.sku || photos[v.id],
          photoCode = photos[v.id] || sku,
          code = Number(photoCode?.slice(4, 7)),
          size = v.size?.trim().toUpperCase() || "Size pending";
        const chart = p.size_chart,
          measure =
            chart?.unit === "inch" &&
            chart.rows?.find((r) => r.Size?.toUpperCase() === size);
        const file = v.file || p.gallery?.[0];
        const img = file
          ? (base || shopImages).replace(/\/$/, "") +
            "/" +
            encodeURIComponent(file)
          : photoCode
            ? "/" + photoCode + ".webp"
            : null;
        const ready = !!img && size !== "Size pending" && v.price > 0;
        const link = links[v.id];
        return {
          id: v.id,
          group: p.id,
          sku,
          photoCode,
          code,
          title: p.title.replace(/^Women['’]s /, ""),
          type: p.type,
          category: /Dress/i.test(p.type)
            ? "Dresses"
            : /Tunic|Kurti/.test(p.type)
              ? "Tunics"
              : /Top/.test(p.type)
                ? "Tops"
                : "Layers & sets",
          color: v.color || "As shown",
          size,
          price: v.price,
          stock: v.stock,
          description: p.description,
          img,
          extras: (p.gallery || [])
            .filter(
              (name) =>
                !p.variants.some((x) => (x.file || p.gallery[0]) === name),
            )
            .map(
              (name) =>
                (base || shopImages).replace(/\/$/, "") +
                "/" +
                encodeURIComponent(name),
            ),
          ready,
          measure: measure || null,
          url: link?.enabled
            ? marketplace(link.url)
            : marketplace(v.meesho_url),
        };
      }),
    )

    .sort(
      (a, b) =>
        (order.indexOf(a.code) + 1 || 99) - (order.indexOf(b.code) + 1 || 99),
    );
}
export function fits(v, f) {
  if (!f) return true;
  return ["Bust", "Waist", "Length"].every((k) => {
    if (!f[k]) return true;
    const n = Number(v.measure?.[k]);
    if (!n) return false;
    return (
      Math.abs(n - Number(f[k]) - (k === "Length" ? 0 : Number(f.ease))) <= 1
    );
  });
}
export function pack(items, products) {
  if (
    !Array.isArray(items) ||
    !items.length ||
    items.length > 30 ||
    new Set(items.map((i) => i.id)).size !== items.length
  )
    throw Error("Check your bag.");
  let total = 0;
  const lines = items.map((i) => {
    const p = products.find((v) => v.id === i.id);
    if (
      !p ||
      !p.ready ||
      !Number.isInteger(i.qty) ||
      i.qty < 1 ||
      i.qty > p.stock ||
      i.qty > 10 ||
      i.price !== p.price
    )
      throw Error("Price or stock changed. Refresh your bag.");
    total += p.price * i.qty;
    return { ...p, qty: i.qty };
  });
  return { total, lines };
}
