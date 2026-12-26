import assert from "node:assert/strict";
import { Webhook } from "standardwebhooks";
import { randomBytes } from "node:crypto";
import { stripTypeScriptTypes } from "node:module";
import { readFileSync } from "node:fs";
const env = {
  GMAIL_USER: "qa@example.invalid",
  GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop",
  SUPABASE_SERVICE_ROLE_KEY: "fixture",
  SEND_EMAIL_HOOK_SECRET: "v1,whsec_" + randomBytes(32).toString("base64"),
  SUPABASE_URL: "https://project.example.invalid",
};
const signer = new Webhook(env.SEND_EMAIL_HOOK_SECRET.slice(3));
const sent = [];
let handler,
  status = 200;
globalThis.Deno = {
  env: { get: (k) => env[k] },
  serve: (fn) => {
    handler = fn;
  },
};
import nodemailer from "nodemailer";
nodemailer.createTransport = (options) => {
  assert.equal(options.host, "smtp.gmail.com");
  assert.equal(options.port, 465);
  assert.equal(options.secure, true);
  assert.equal(options.auth.pass, "abcdefghijklmnop");
  return {
    sendMail: async (mail) => {
      if (status !== 200) throw Error("private provider detail");
      sent.push(mail);
      return { accepted: [mail.to], rejected: [] };
    },
  };
};
let record = null,
  done = [];
globalThis.fetch = async (url, init) => {
  assert.equal(init.headers.apikey, "fixture");
  if (url.endsWith("mail_claim")) {
    const current = record;
    record = null;
    return Response.json(current);
  }
  assert.ok(url.endsWith("mail_finish"));
  done.push(JSON.parse(init.body));
  return new Response();
};
const code = (f) =>
  stripTypeScriptTypes(
    readFileSync("supabase/functions/seiszn-email/" + f + ".ts", "utf8"),
  );
const moduleUrl = (s) =>
  "data:text/javascript;base64," + Buffer.from(s).toString("base64");
await import(
  moduleUrl(
    code("index")
      .replace(
        "npm:standardwebhooks@1.0.0",
        import.meta.resolve("standardwebhooks"),
      )
      .replace(
        "./mail.ts",
        moduleUrl(
          code("mail").replace(
            "npm:nodemailer@11.2.0",
            import.meta.resolve("nodemailer"),
          ),
        ),
      ),
  )
);
const hash = "pkce_" + "a".repeat(56),
  alt = "b".repeat(56);
const user = {
  email: "test+sample@example.invalid",
  user_metadata: { redirect_to: "https://bad.invalid" },
};
const request = async (
  type,
  email = user.email,
  changes = {},
  valid = true,
  age = 0,
) => {
  const body = JSON.stringify({
    user: { ...user, email, new_email: "new@example.invalid" },
    email_data: {
      email_action_type: type,
      redirect_to: "https://bad.invalid",
      token_hash: hash,
      ...changes,
    },
  });
  const ts = new Date(Date.now() - age),
    id = crypto.randomUUID();
  return handler(
    new Request("https://service.invalid", {
      method: "POST",
      body,
      headers: {
        "webhook-timestamp": String(Math.floor(ts.getTime() / 1000)),
        "webhook-id": id,
        "webhook-signature": signer.sign(id, ts, valid ? body : "wrong"),
      },
    }),
  );
};
assert.equal((await request("signup", undefined, {}, false)).status, 401);
assert.equal(
  (await request("signup", undefined, {}, true, 600000)).status,
  401,
);
assert.equal((await request("signup", "a@x.in,b@x.in")).status, 502);
assert.equal(
  (await request("signup", undefined, { token_hash: "" })).status,
  502,
);
assert.equal((await request("custom")).status, 502);
assert.equal(sent.length, 0);
for (const [type, email, page] of [
  ["signup", user.email, "account"],
  ["recovery", "admin@seiszn.in", "admin"],
  ["signup", "admin@seiszn.in", "admin"],
  ["recovery", user.email, "account"],
  ["magiclink", user.email, "account"],
]) {
  const res = await request(type, email);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {});
  const mail = sent.at(-1);
  assert.equal(mail.from.address, "Support@seiszn.in");
  assert.equal(mail.replyTo, mail.from.address);
  assert.equal(mail.to, email);
  const url = new URL(mail.text.match(/https:\/\/[^\s]+/)[0]);
  assert.equal(url.origin, env.SUPABASE_URL);
  assert.equal(url.pathname, "/auth/v1/verify");
  assert.equal(
    url.searchParams.get("redirect_to"),
    "https://seiszn.in/" + page + "/",
  );
  assert.equal(url.searchParams.get("type"), type);
  assert.equal(url.searchParams.get("token"), hash);
  assert.ok(mail.html.includes(url.href.replaceAll("&", "&amp;")));
  assert.doesNotMatch(JSON.stringify(mail), /bad\.invalid|fixture/);
}
assert.equal(
  (await request("email_change", undefined, { token_hash_new: alt })).status,
  200,
);
assert.ok(sent.at(-2).text.includes(alt) && sent.at(-2).to === user.email);
assert.ok(
  sent.at(-1).text.includes(hash) && sent.at(-1).to === "new@example.invalid",
);
status = 403;
let res = await request("signup");
assert.equal(res.status, 502);
assert.doesNotMatch(await res.text(), /private provider detail/);
status = 200;
const ticket = crypto.randomUUID();
const event = () =>
  handler(
    new Request("https://service.invalid/event", {
      method: "POST",
      headers: { "x-seiszn-ticket": ticket },
      body: JSON.stringify({ to: "ignored@example.invalid" }),
    }),
  );
for (const kind of [
  "welcome",
  "login",
  "logout",
  "password",
  "cod",
  "paid",
  "failed",
  "cancelled",
  "expired",
  "shipped",
  "delivered",
  "return_request",
  "return_approved",
  "return_declined",
  "return_received",
  "cancel_request",
  "cancel_declined",
  "refund",
]) {
  record = {
    kind,
    no: "SZ1234",
    total: 438,
    to: user.email,
    occurred: new Date().toISOString(),
  };
  assert.equal((await event()).status, 200);
  assert.equal((await event()).status, 401);
  assert.equal(sent.at(-1).to, user.email);
  assert.equal(done.at(-1).ok, true);
  assert.equal(
    sent.at(-1).from.address,
    (kind === "welcome"
      ? "hello"
      : ["login", "logout", "password"].includes(kind)
        ? "Support"
        : "orders") + "@seiszn.in",
  );
}
for (const kind of ["cod", "paid"]) {
  for (const alertSlot of [1, 2]) {
    const to = "fixture" + alertSlot + "@gmail.com";
    record = {
      kind,
      alertSlot,
      no: "SZ999",
      admin: true,
      total: 468,
      to,
      occurred: new Date().toISOString(),
    };
    assert.equal((await event()).status, 200);
    const mail = sent.at(-1);
    assert.equal(mail.to, to);
    assert(!mail.cc && !mail.bcc);
    assert(mail.subject.includes("SZ999"));
    assert(mail.text.includes("https://seiszn.in/admin/"));
    assert(!mail.text.includes(user.email));
  }
}
for (const [kind, alertSlot] of [
  ["refund", 1],
  ["paid", 3],
  ["cod", null],
]) {
  record = {
    kind,
    alertSlot,
    no: "SZ999",
    admin: true,
    total: 468,
    to: "fixture@gmail.com",
    occurred: new Date().toISOString(),
  };
  assert.equal((await event()).status, 502);
}
delete env.GMAIL_APP_PASSWORD;
assert.equal((await request("signup")).status, 503);
console.log(
  "PASS Gmail hooks and customer notices and separate new-order alerts. SMTP mocked.",
);
