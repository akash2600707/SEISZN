// A quote has no access to orders. Only a PIN, COD flag and parcel size go to serviceability.
const headers = {
  "access-control-allow-origin": "https://seiszn.in",
  "access-control-allow-methods": "POST,OPTIONS",
  "access-control-allow-headers":
    "authorization, apikey, content-type, x-client-info",
  "cache-control": "no-store",
  vary: "Origin",
};
const json = (body: unknown, status = 200) =>
  Response.json(body, { headers, status });
const env = (name: string) => Deno.env.get(name)?.trim() || "";
const now = () => Date.now();
type Account = { token: string; origin: string; until: number };
let account: Account | undefined,
  refreshing: Promise<Account> | undefined,
  backoff = 0;
const service = "https://apiv2.shiprocket.in/v1/external/";
async function provider(path: string, token?: string, body?: object) {
  const res = await fetch(service + path, {
    method: body ? "POST" : "GET",
    redirect: "error",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(6500),
  });
  if (res.status === 401 && account?.token === token) account = undefined;
  if (!res.ok) throw Error("quote unavailable");
  return res.json();
}
async function login(): Promise<Account> {
  const password = Deno.env.get("SHIPROCKET_PASSWORD");
  if (!password) throw Error();
  const { token } = await provider("auth/login", undefined, {
    email: env("SHIPROCKET_EMAIL") || "shiprocketapi@seiszn.in",
    password,
  });
  if (typeof token !== "string" || !token) throw Error();
  const { data } = await provider("settings/company/pickup", token);
  const points = data?.shipping_address ?? data?.pickup_locations ?? data;
  const name = (env("SHIPROCKET_PICKUP") || "home").toLowerCase();
  const matches = points.filter(
    (p: Record<string, unknown>) =>
      String(p.pickup_location).trim().toLowerCase() === name,
  );
  const p = matches[0];
  if (
    matches.length !== 1 ||
    [p.status, p.is_active, p.is_address_verified].some((v) =>
      ["0", "false", "inactive", "disabled"].includes(String(v).toLowerCase()),
    )
  )
    throw Error();
  const origin = String(p.pin_code ?? p.pincode ?? p.postcode ?? "").trim();
  if (!/^[1-9]\d{5}$/.test(origin)) throw Error();
  return { token, origin, until: now() + 3600000 };
}
async function session() {
  if (account && account.until > now()) return account;
  if (now() < backoff) throw Error();
  refreshing ??= login()
    .then((a) => (account = a))
    .catch(() => {
      backoff = now() + 30000;
      throw Error();
    })
    .finally(() => {
      refreshing = undefined;
    });
  return refreshing;
}
// Use dates in India even for shoppers elsewhere. Dispatch takes 1–2 working days.
function estimatedDates(days: number[]) {
  const today = new Date(now() + 19800000).toISOString().slice(0, 10);
  const delivery = (packing: number, transit: number) => {
    const date = new Date(today + "T00:00:00Z");
    while (packing > 0) {
      date.setUTCDate(date.getUTCDate() + 1);
      if (![0, 6].includes(date.getUTCDay())) packing--;
    }
    date.setUTCDate(date.getUTCDate() + transit);
    if (!date.getUTCDay()) date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10);
  };
  return { from: delivery(1, days[0]), to: delivery(2, days[days.length - 1]) };
}
async function estimate(pin: string, cod: boolean, units: number) {
  const { origin, token } = await session();
  // Provisional parcel weight for quoting only. Dispatch uses the weighed parcel.
  const query = new URLSearchParams({
    pickup_postcode: origin,
    delivery_postcode: pin,
    cod: cod ? "1" : "0",
    weight: String(0.5 * units),
    length: "25",
    breadth: "30",
    height: "5",
  });
  const data = await provider("courier/serviceability/?" + query, token);
  const rows = data?.data?.available_courier_companies;
  if (!Array.isArray(rows)) throw Error();
  const eligible = rows.filter(
    (c) => !c.blocked && (!cod || c.cod == null || Number(c.cod) === 1),
  );
  if (!eligible.length) return { status: "no_quote" };
  const days = eligible
    .map((c) => Number(c.estimated_delivery_days))
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= 45)
    .sort((a, b) => a - b);
  if (!days.length) throw Error();
  return { status: "estimate", ...estimatedDates(days) };
}
const rates = new Map<string, number>(),
  cache = new Map<
    string,
    { until: number; value: ReturnType<typeof estimate> }
  >();
let windowAt = now(),
  calls = 0;
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (
    req.method !== "POST" ||
    req.headers.get("origin") !== "https://seiszn.in"
  )
    return json({ status: "forbidden" }, 403);
  if (
    !req.headers.get("content-type")?.includes("application/json") ||
    Number(req.headers.get("content-length")) > 150
  )
    return json({ status: "invalid" }, 400);
  const b = await req.json().catch(() => null);
  if (
    typeof b?.pin !== "string" ||
    !/^([1-9]\d{5})$/.test(b.pin) ||
    typeof b.cod !== "boolean" ||
    !Number.isInteger(b.units) ||
    b.units < 1 ||
    b.units > 60
  )
    return json({ status: "invalid" }, 400);
  const today = new Date(now() + 19800000).toISOString().slice(0, 10);
  const key = [today, b.pin, b.cod, b.units].join("-");
  try {
    let hit = cache.get(key);
    if (!hit || hit.until < now()) {
      if (now() - windowAt >= 60000) {
        rates.clear();
        windowAt = now();
        calls = 0;
      }
      const ip = req.headers.get("x-forwarded-for")?.split(",")[0] || "unknown";
      const n = rates.get(ip) || 0;
      if (n >= 16 || calls >= 100) return json({ status: "busy" }, 429);
      rates.set(ip, n + 1);
      calls++;
      if (cache.size >= 500) cache.delete(cache.keys().next().value!);
      const value = estimate(b.pin, b.cod, b.units).catch(() => {
        cache.delete(key);
        throw Error();
      });
      hit = { until: now() + 10 * 60000, value };
      cache.set(key, hit);
    }
    return json(await hit.value);
  } catch {
    return json({ status: "unavailable" }, 503);
  }
});
