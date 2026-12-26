// Public Supabase anon role. No server or admin keys belong in this bundle.
const anon =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt2YWF5aWR4YXp2ZXBmYmxncGdnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIwNTQyNzUsImV4cCI6MjEwNzYzMDI3NX0.TDX3OpYKMN8L1JgtnR7eZ3TR0XJfzkFEmHF6UJaAXPc";
const origin = "https://kvaayidxazvepfblgpgg.supabase.co";
const headers = {
  apikey: anon,
  Authorization: "Bearer " + anon,
  "Content-Type": "application/json",
};
export async function api(payload) {
  const secure = { ...headers };
  if (authClient && payload) {
    const { data, error } = await authClient.getSession();
    if (error) throw Error("Sign in again to continue.");
    if (data.session?.access_token)
      secure["x-seiszn-session"] = data.session.access_token;
    if (payload.signedIn && !data.session)
      throw Error("Your session expired. Sign in before ordering.");
  }
  const r = await fetch(origin + "/functions/v1/seiszn-store", {
    headers: secure,
    method: payload ? "POST" : "GET",
    body: payload ? JSON.stringify(payload) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(40000),
  });
  const x = await r.json();
  if (!r.ok)
    throw Object.assign(Error(x.error || "Store temporarily unavailable."), {
      reset: x.reset,
      mfa: x.mfa,
    });
  return x;
}
export async function inventory() {
  const r = await fetch(
    origin +
      "/rest/v1/products?active=eq.true&select=id,title,type,description,size_chart,variants(id,color,size,stock,price,sku,meesho_url,file:image_file),product_images(file_name,position)&order=sort_order,id&variants.order=image_file,id",
    { headers, cache: "no-store", signal: AbortSignal.timeout(15000) },
  );
  if (!r.ok) throw Error("Catalogue unavailable");
  return (await r.json()).map((p) => ({
    ...p,
    variants: p.variants || [],
    gallery: p.product_images
      .sort((a, b) => a.position - b.position)
      .map((i) => i.file_name),
  }));
}
export function charge(subtotal, cod) {
  const shipping = subtotal >= 999 ? 0 : 59,
    fee = cod ? 30 : 0;
  return { shipping, fee, total: subtotal + shipping + fee };
}

let authClient;
export function configureAuth() {
  return {
    url: origin + "/auth/v1",
    headers: { apikey: anon },
    storageKey: "seiszn-login-v1",
    flowType: "pkce",
    detectSessionInUrl: true,
    autoRefreshToken: true,
    persistSession: true,
  };
}
export function connectAuth(client) {
  authClient = client;
}

// Public rate quote. Never send a login session, customer name or street address.
export async function deliveryQuote(pin, cod, units, signal) {
  const response = await fetch(origin + "/functions/v1/seiszn-delivery", {
    method: "POST",
    headers,
    signal,
    cache: "no-store",
    body: JSON.stringify({ pin, cod, units }),
  });
  if (!response.ok) throw Error("Quote unavailable");
  return response.json();
}
