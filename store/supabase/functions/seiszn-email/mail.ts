// Only the verified Auth hook or a trusted server-side order event may construct a message.
import nodemailer from "npm:nodemailer@11.2.0";
type Message = {
  role?: "support" | "hello" | "orders";
  footer?: string;
  to: string;
  subject: string;
  body: string;
  action?: string;
  url?: string;
};
function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
export function envelope(m: Message) {
  if (
    typeof m.to !== "string" ||
    m.to.length > 254 ||
    !/^[a-zA-Z0-9._%+'-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}$/.test(m.to)
  )
    throw Error("Recipient");
  const footer =
    m.footer ?? "If you did not request this, you can ignore this email.";
  const text = [
    "SEISZN",
    m.subject,
    m.body,
    m.url && m.action + "\n" + m.url,
    footer,
    "SEISZN · Chennai, India · support@seiszn.in",
  ]
    .filter(Boolean)
    .join("\n\n");
  const html = `<!doctype html><html lang="en"><body style="background:#f9f6f1;color:#302421;margin:0;font:16px/1.6 Arial,sans-serif">
    <div style="max-width:500px;margin:32px auto;padding:30px;background:white;border-top:4px solid #183d32">
    <div style="font:26px Georgia,serif;letter-spacing:5px;color:#183d32">SEISZN</div>
    <h1 style="font:30px/1.2 Georgia,serif;margin-top:32px">${escape(m.subject)}</h1>
    <p>${escape(m.body)}</p>
    ${m.url && m.action ? `<p style="margin:26px 0"><a href="${escape(m.url)}" style="display:inline-block;padding:13px 22px;background:#183d32;color:white;text-decoration:none;border-radius:6px">${escape(m.action)}</a></p>` : ""}
    <p style="font-size:13px;color:#706660">${escape(footer)}</p><p style="font-size:13px;color:#706660">SEISZN · Chennai, India · <a href="mailto:support@seiszn.in" style="color:#183d32">support@seiszn.in</a></p></div></body></html>`;

  const role = m.role || "support";
  const name = {
    support: "SEISZN Support",
    hello: "Hello SEISZN",
    orders: "SEISZN Orders",
  }[role];
  // Preserve the exact local-part registered in Gmail Send As.
  const address = (role === "support" ? "Support" : role) + "@seiszn.in";
  return {
    from: { name, address },
    replyTo: address,
    to: m.to,
    subject: m.subject,
    text,
    html,
  };
}
export function gmail() {
  const user = Deno.env.get("GMAIL_USER")?.trim();
  const pass = Deno.env.get("GMAIL_APP_PASSWORD")?.replace(/\s/g, "");
  if (!user || !pass || !/^[a-z0-9]{16}$/i.test(pass)) return null;
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
    disableFileAccess: true,
    disableUrlAccess: true,
    connectionTimeout: 3500,
    greetingTimeout: 3500,
    socketTimeout: 5000,
  });
}
export async function send(
  transport: NonNullable<ReturnType<typeof gmail>>,
  mail: ReturnType<typeof envelope>,
) {
  const result = await transport.sendMail(mail);
  if (!result.accepted?.length || result.rejected?.length)
    throw Error("Email not accepted");
}
export function notice(data: {
  kind: string;
  to: string;
  no?: string;
  total?: number;
  occurred: string;
  admin?: boolean;
}) {
  const { kind, to, no, total } = data;
  const time =
    new Date(data.occurred).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "short",
    }) + " IST";
  if (kind === "welcome")
    return envelope({
      to,
      role: "hello",
      subject: "Welcome to SEISZN",
      body: "Your email is verified. Compare the measurements of a favourite top with our pieces using Find my fit. Enjoy free shipping on orders of ₹999 or more. No code needed.",
      action: "Explore the collection",
      url: "https://seiszn.in/",
      footer: "For help choosing a size, reply to this email.",
    });
  const security = new Map([
    ["login", "A new sign-in"],
    ["logout", "A session ended"],
    ["password", "Your password changed"],
  ]);
  if (security.has(kind))
    return envelope({
      to,
      subject: security.get(kind) + " · SEISZN",
      body:
        security.get(kind) +
        " on your SEISZN account on " +
        time +
        ". If this was you, no action is needed.",
      action: "Review account",
      url:
        "https://seiszn.in/" +
        (to.toLowerCase() === "admin@seiszn.in" ? "admin" : "account") +
        "/",
      footer:
        "If you do not recognise this activity, reset your password using Forgot password and contact support.",
    });
  if (
    !no ||
    !/^[A-Za-z0-9-]{1,32}$/.test(no) ||
    !Number.isSafeInteger(total) ||
    Number(total) <= 0
  )
    throw Error("Invalid order");
  const amount = "₹" + Number(total).toLocaleString("en-IN");
  const copy = new Map([
    [
      "cod",
      [
        "Order confirmed",
        "Pay " + amount + " on delivery. This includes your COD fee.",
      ],
    ],
    [
      "paid",
      [
        "Payment received",
        "We verified your payment of " + amount + ". Your order is confirmed.",
      ],
    ],
    [
      "failed",
      [
        "Payment attempt failed",
        "Check My orders before retrying. If your bank shows a debit, please contact us before paying again. Unpaid stock is reserved for 30 minutes from checkout.",
      ],
    ],
    [
      "cancelled",
      [
        "Order cancelled",
        "Your order has been cancelled. Reply to this email if you need help.",
      ],
    ],
    [
      "expired",
      [
        "Reservation expired",
        "This unpaid reservation has ended. If you see a debit, contact us before placing a new order.",
      ],
    ],
    [
      "shipped",
      [
        "Order shipped",
        "Your order has shipped. Check My orders for available tracking details.",
      ],
    ],
    [
      "delivered",
      [
        "Order delivered",
        "The courier marked your order delivered. Contact us if you did not receive it.",
      ],
    ],
    [
      "cancel_request",
      [
        "Cancellation requested",
        "We received your cancellation request. Your order is still active while we review it.",
      ],
    ],
    [
      "cancel_declined",
      [
        "Cancellation request declined",
        "We couldn’t cancel this order. Open My orders to see our reply.",
      ],
    ],
    [
      "return_request",
      [
        "Return requested",
        "We received your return request. Please keep your unpacking video and wait for our instructions before shipping the item.",
      ],
    ],
    [
      "return_approved",
      [
        "Return approved",
        "We approved your return. Check My orders for the next steps. SEISZN covers eligible return shipping.",
      ],
    ],
    [
      "return_received",
      [
        "Returned item received",
        "We received your return. We’ll send a separate confirmation when a refund is recorded.",
      ],
    ],
    [
      "return_declined",
      [
        "Return request declined",
        "We couldn’t approve this return. Open My orders to read the reason or reply to this email for help.",
      ],
    ],
    [
      "refund",
      [
        "Refund recorded",
        "SEISZN has recorded a refund of " +
          amount +
          " for order " +
          no +
          ". Please check your payment account. If the credit hasn’t appeared, reply to this email with your order number.",
      ],
    ],
  ]).get(kind);
  if (!copy) throw Error("Invalid event");
  if (data.admin === true) {
    if (to !== "admin@seiszn.in") throw Error("Invalid admin recipient");
    const event =
      kind === "cod"
        ? "New COD order"
        : kind === "paid"
          ? "New prepaid order · payment received"
          : copy[0];
    return envelope({
      to,
      role: "orders",
      subject: "SEISZN admin · " + event + " · " + no,
      body:
        event +
        " for " +
        no +
        ". " +
        (kind === "refund" ? "Refund" : "Order total") +
        " " +
        amount +
        ". Recorded " +
        time +
        ".",
      url: "https://seiszn.in/admin/",
      action: "Open admin",
      footer:
        "Sign in to review this order and any actions needed. This is a separate store alert.",
    });
  }
  return envelope({
    to,
    role: "orders",
    subject: copy[0] + " · " + no,
    body: copy[1],
    url: "https://seiszn.in/account/?view=orders",
    action: "My orders",
    footer: ["cod", "paid", "shipped", "delivered"].includes(kind)
      ? "Please record an unpacking video starting with the sealed parcel. Report wrong, damaged or defective items within 7 days. We cover eligible return shipping."
      : "For help, reply with your order number. Never share an OTP or UPI PIN.",
  });
}
