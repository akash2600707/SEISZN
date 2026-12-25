import { Webhook } from "npm:standardwebhooks@1.0.0";
import { envelope, send } from "./mail.ts";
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
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  if (!req.headers.get("webhook-signature")) return reject(401);
  const hook = Deno.env.get("SEND_EMAIL_HOOK_SECRET")?.trim();
  const key = Deno.env.get("IMPROVMX_API_KEY")?.trim();
  if (!hook || !key) return reject(503);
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
    await Promise.all(batch.map((mail) => send(key, mail)));
    return Response.json({});
  } catch {
    return reject(502);
  }
});
