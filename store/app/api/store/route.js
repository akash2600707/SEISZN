import { authorized, checkout, manage, track } from "../../../lib/server";
const send = (x, status = 200) =>
  Response.json(x, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function GET(req) {
  try {
    return send(await track(new URL(req.url).searchParams.get("receipt")));
  } catch {
    return send({ error: "Order unavailable" }, 404);
  }
}
export async function POST(req) {
  try {
    if (
      req.headers.get("content-type") !== "application/json" ||
      Number(req.headers.get("content-length")) > 16000
    )
      return send({}, 400);
    const b = await req.json();
    if (b.action) {
      if (!authorized(req.headers.get("authorization")))
        return send(
          { error: "Admin access unavailable. Check configuration and token." },
          403,
        );
      return send(await manage(b));
    }
    return send(await checkout(b));
  } catch {
    return send(
      {
        error:
          "Unable to confirm. Check your details, availability and prices before retrying.",
      },
      409,
    );
  }
}
