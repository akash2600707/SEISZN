const bytes = new TextEncoder();
async function signature(secret: string, payload: string, sig: string) {
  if (!secret || !/^([a-f0-9]{2}){32}$/i.test(sig)) return false;
  const k = await crypto.subtle.importKey(
    "raw",
    bytes.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    k,
    Uint8Array.from(sig.match(/../g)!, (x) => parseInt(x, 16)),
    bytes.encode(payload),
  );
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  const raw = await req.text();
  if (
    !await signature(
      Deno.env.get("RAZORPAY_WEBHOOK_SECRET") || "",
      raw,
      req.headers.get("x-razorpay-signature") || "",
    )
  ) return new Response(null, { status: 401 });
  try {
    const event = JSON.parse(raw);
    if (event.event !== "payment.captured") return new Response("ignored");
    const p = event.payload.payment.entity;
    if (
      !p.order_id || p.currency !== "INR" || p.status !== "captured" ||
      !p.captured || !p.id || !Number.isSafeInteger(p.amount)
    ) return new Response("ignored");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const r = await fetch(
      Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/seiszn_capture",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          apikey: key,
          authorization: "Bearer " + key,
        },
        body: JSON.stringify({
          gateway: p.order_id,
          pay_id: p.id,
          paise: p.amount,
        }),
      },
    );
    if (!r.ok) return new Response("reconciliation required", { status: 503 });
    return new Response("received");
  } catch {
    return new Response(null, { status: 500 });
  }
});
