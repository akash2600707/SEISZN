import { Webhook } from "npm:standardwebhooks@1.0.0";
import { envelope, send, gmail, notice } from "./mail.ts";
type EventData = {
  user: { email: string; new_email?: string };
  email_data: Record<string, string>;
};
const actions = new Map([
  [
    "signup",
    [
      "Verify your SEISZN email",
      "Confirm your email to finish setting up your SEISZN account.",
      "Verify email",
    ],
  ],
  [
    "recovery",
    [
      "Reset your SEISZN password",
      "Choose a new password for your SEISZN account.",
      "Reset password",
    ],
  ],
  [
    "magiclink",
    ["Sign in to SEISZN", "Use this one-time link to sign in.", "Sign in"],
  ],
  [
    "invite",
    [
      "Your SEISZN invitation",
      "Accept this invitation to set up your account.",
      "Accept invitation",
    ],
  ],
  [
    "email_change",
    [
      "Confirm your SEISZN email change",
      "Only confirm if you requested a change to your account email.",
      "Confirm change",
    ],
  ],
]);
function messages({ user, email_data: d }: EventData) {
  const type = d.email_action_type;
  if (type === "reauthentication" && /^\d{6,10}$/.test(d.token))
    return [
      envelope({
        to: user.email,
        subject: "Your SEISZN verification code",
        body:
          "Enter " +
          d.token +
          " to confirm your identity. Do not share this code.",
      }),
    ];
  const copy = actions.get(type);
  if (!copy) throw Error("Unsupported action");
  const [subject, description, action] = copy;
  function link(to: string, hash: string) {
    if (typeof hash !== "string" || !/^[A-Za-z0-9_-]{24,256}$/.test(hash))
      throw Error("No token");
    const url = new URL("/auth/v1/verify", Deno.env.get("SUPABASE_URL")!);
    const page = to.toLowerCase() === "admin@seiszn.in" ? "admin" : "account";
    url.search = new URLSearchParams({
      type,
      token: hash,
      redirect_to: "https://seiszn.in/" + page + "/",
    }).toString();
    return envelope({
      to,
      subject,
      body:
        description +
        " Open the link in the same browser you used on seiszn.in.",
      action,
      url: url.href,
    });
  }
  if (type === "email_change") {
    if (!user.new_email) throw Error("No new address");
    const next = link(user.new_email, d.token_hash);
    return d.token_hash_new
      ? [link(user.email, d.token_hash_new), next]
      : [next];
  }
  return [link(user.email, d.token_hash)];
}
const reject = (status: number) =>
  Response.json(
    {
      error: {
        http_code: status,
        message: "Unable to send account email. Please try again later.",
      },
    },
    { status },
  );
// An opaque, short-lived ticket is handed directly to pg_net after commit.
// The caller cannot supply an email address, order, URL, or message.
async function lifecycle(req: Request) {
  const ticket = req.headers.get("x-seiszn-ticket") || "";
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      ticket,
    )
  )
    return reject(401);
  const transport = gmail();
  if (!transport) return reject(503);
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  async function rpc(name: string, body: Record<string, unknown>) {
    const r = await fetch(
      Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/seiszn_mail_" + name,
      {
        method: "POST",
        headers: {
          apikey: service,
          Authorization: "Bearer " + service,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!r.ok) throw Error("Mail event unavailable");
    return name === "claim" ? await r.json() : null;
  }
  try {
    const data = await rpc("claim", { ticket });
    if (!data) return reject(401);
    try {
      await send(transport, notice(data));
    } catch {
      await rpc("finish", { ticket, ok: false });
      return reject(502);
    }
    await rpc("finish", { ticket, ok: true });
    return Response.json({});
  } catch {
    return reject(503);
  }
}
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  if (new URL(req.url).pathname.endsWith("/event")) return lifecycle(req);
  if (!req.headers.get("webhook-signature")) return reject(401);
  const hook = Deno.env.get("SEND_EMAIL_HOOK_SECRET")?.trim();
  const transport = gmail();
  if (!hook || !transport) return reject(503);
  let event: EventData;
  try {
    const raw = await req.text();
    if (raw.length > 128000) return reject(413);
    event = new Webhook(hook.replace(/^v1,whsec_/, "")).verify(
      raw,
      Object.fromEntries(req.headers),
    ) as EventData;
  } catch {
    return reject(401);
  }
  try {
    const batch = messages(event);
    await Promise.all(batch.map((mail) => send(transport, mail)));
    return Response.json({});
  } catch {
    return reject(502);
  }
});
