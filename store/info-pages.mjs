import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
const out = process.argv[2];
if (!out) throw Error("Provide the Pages output directory");
const email = (name = "support", subject = "") =>
  `<a href="mailto:${name}@seiszn.in${subject ? "?subject=" + encodeURIComponent(subject) : ""}">${name}@seiszn.in</a>`;
const support = email();
const orders = '<a href="/account/?view=orders">My orders</a>';
const contact = '<a href="/contact/">Contact us</a>';
const pages = {
  about: [
    "About SEISZN",
    "Women’s clothing from Chennai, chosen in small batches and measured by hand.",
    [
      [
        "A favourite top is a good place to start",
        "Take the top you reach for most often and lay it flat. Measure across the chest and double that number. Compare it with the bust measurement on a SEISZN piece. You now know something a size label alone can’t tell you.",
      ],
      [
        "The pieces we choose",
        "Our collection brings together dresses, tops and tunics for everyday wear. We select small quantities of each design, so the colours and sizes available can change from one visit to the next.",
      ],
      [
        "How we measure",
        "We list garment measurements in inches. Double the flat width for bust and waist, and measure from shoulder to hem for length. Use Find my fit in the shop to compare your measurements with available pieces.",
      ],
      [
        "Ask us about a piece",
        `Send a style name or screenshot to ${email("hello")}. If you’re between sizes, tell us the measurements of a piece you like and how you prefer it to fit.`,
      ],
    ],
  ],
  contact: [
    "Contact us",
    "SEISZN · Chennai, Tamil Nadu, India",
    [
      [
        "Customer support",
        `${support}<br>For account help, returns, refunds, privacy requests and complaints. For a complaint, include “Grievance” and your order number in the subject so we can follow up in the same email thread.`,
      ],
      [
        "Orders & delivery",
        `${email("orders")}<br>For a cancellation request, delivery update or payment question, include your order number and the email used at checkout. Check ${orders} for the latest status.`,
      ],
      [
        "Fit & product questions",
        `${email("hello")}<br>For sizing, fabric, colour or styling questions, include the product name or a screenshot.`,
      ],
      [
        "Sales & collaborations",
        `${email("sales")}<br>For offers, bulk enquiries and brand collaborations. You can also find us on <a href="https://www.instagram.com/seiszn.in/">Instagram</a>.`,
      ],
      [
        "Keep your details safe",
        "We never need your password, OTP, UPI PIN, card security code or full card number to help with an order. Please leave these out of your message.",
      ],
    ],
  ],
  "policies/shipping": [
    "Shipping & delivery",
    "We ship to serviceable PIN codes within India.",
    [
      [
        "Delivery charges",
        "Shipping is ₹59 for an item subtotal below ₹999 and free from ₹999. Cash on delivery adds ₹30 per order, including orders with free shipping. You can review the total before placing your order.",
      ],
      [
        "When to expect your order",
        "We aim to dispatch within 1–2 working days of order confirmation. Delivery usually takes another 3–7 working days after dispatch. Enter your PIN code on a product or in your bag for a prepaid estimate. Checkout updates the dates for your payment method. The estimate includes dispatch time and may change with courier availability, parcel weight and holidays.",
      ],
      [
        "Track your parcel",
        `Open ${orders} to see your order status and tracking number when available. For a guest order, use the same browser and device you used at checkout.`,
      ],
      [
        "Changes, delays or missing parcels",
        `Email ${email("orders")} with your order number if you need to correct your address or your parcel is late. Contact us as soon as possible for an address change. We may be unable to reroute a parcel after dispatch.`,
      ],
    ],
  ],
  "policies/returns": [
    "Returns & refunds",
    "To request a return, email us within 7 days of delivery.",
    [
      [
        "How to request a return",
        `Email ${email("support", "Return request")} with the order number, item name and reason. Please attach your unpacking video as proof. Start recording with the parcel sealed and show the item and any issue clearly. Keep the video private and send it only to our support team. Wait for return instructions before posting anything.`,
      ],
      [
        "Eligibility & return shipping",
        "We accept returns for wrong, damaged or defective items. SEISZN pays the return courier charge for every eligible return. If we sent a different size or colour from the one you ordered, that counts as a wrong item. We do not accept returns or exchanges for fit, colour preference or a change of mind when the correct item was delivered.",
      ],
      [
        "If you can’t provide a video",
        `Contact ${support} with any other evidence for review. Our proof process and return window do not limit your statutory rights, including remedies for items that differ from their description or qualifying delivery delays.`,
      ],
      [
        "Cancellations",
        `For a cancellation request, email ${email("orders", "Cancellation request")} immediately with your order number. We will check whether dispatch can still be stopped and confirm the outcome. If the parcel has shipped, follow the return process above.`,
      ],
      [
        "Refunds",
        "After the return or cancellation is approved, allow 5–7 working days for the refund. Prepaid refunds go to the original payment method. For COD, support will confirm the refund method with you. Bank processing times can vary.",
      ],
      [
        "Payment debited but order unconfirmed",
        `Check ${orders} before trying again. If money was debited, email ${support} with the order number and payment reference. Never send your UPI PIN or OTP.`,
      ],
      [
        "Marketplace purchases",
        "For orders placed on Meesho, start the request in your Meesho order history. These website policies do not limit your rights under applicable consumer law.",
      ],
    ],
  ],
  "policies/privacy": [
    "Privacy policy",
    "How SEISZN handles your information when you browse, sign in or order.",
    [
      [
        "Information we use",
        "We use your email for account verification and recovery. If you request a return, we use the unpacking video or other evidence you send to review the issue. At checkout we collect your name, phone, email, delivery address, PIN code and order details. We keep payment references and order status for fulfilment and support. The store uses a hashed network or phone identifier to limit repeated orders.",
      ],
      [
        "On your device",
        "Your browser stores your session, bag, saved items, fit preferences and recent order references. Sign out on shared devices. Clearing site data removes local information, including access to guest order history on that device. This does not erase our order records.",
      ],
      [
        "Service providers",
        "Supabase handles authentication, inventory and order records. Razorpay processes online payments. For delivery estimates, we share your PIN code, parcel measurements, estimated weight and payment mode with Shiprocket. Delivery partners receive the details needed to deliver your parcel. We use Gmail and ImprovMX for email and forwarding. Our hosting and image services receive browser requests needed to display the store.",
      ],
      [
        "Messages and retention",
        "We use your contact details for account security, order updates and customer support. We keep records as needed to fulfil orders, resolve disputes and meet legal obligations. You can ask us to stop promotional messages at any time.",
      ],
      [
        "Your choices",
        `Email ${email("support", "Privacy request")} to request access, correction or deletion of your information. We may need to verify your identity and retain records required by law. External sites such as Meesho and Instagram have their own privacy policies.`,
      ],
    ],
  ],
  "policies/terms": [
    "Terms of service",
    "These terms apply to orders placed directly on seiszn.in.",
    [
      [
        "Products and fit",
        "SEISZN is based in Chennai, India. We list garment measurements in inches. Small variations can occur with hand measurements, and colours can appear different across screens. Confirm your size and colour at checkout. Returns cover wrong, damaged or defective items. Record an unpacking video starting with the sealed parcel for proof.",
      ],
      [
        "Prices & availability",
        "We display prices in Indian rupees. Your checkout shows the item subtotal, shipping, any COD fee and the total. Availability is checked again when you order. Saving an item in your bag does not reserve it.",
      ],
      [
        "Payment & confirmation",
        `Pay using Razorpay when available, or choose cash on delivery. A prepaid order is confirmed once the payment is verified. For COD, pay the displayed total when the parcel arrives. Check ${orders} if a payment is pending. Unpaid reservations last 30 minutes, subject to payment checks.`,
      ],
      [
        "Payment help",
        `If your payment failed, use Retry payment on the existing order while it is reserved. If a payment was debited or is still being confirmed, contact ${support} before paying again. For a payment dispute you can also contact <a href="https://razorpay.com/support/">Razorpay support</a> or your bank.`,
      ],
      [
        "Deliveries, returns & concerns",
        `Our <a href="/policies/shipping/">shipping policy</a> and <a href="/policies/returns/">cancellation, return and refund policy</a> apply to website purchases. Purchases through Meesho follow its checkout and policies. ${contact} for help or to raise a complaint. Your statutory consumer rights are unaffected.`,
      ],
    ],
  ],
};
const paths = Object.keys(pages);
for (const [path, [title, intro, rows]] of Object.entries(pages)) {
  const here = "/" + path + "/";
  const links = paths
    .map(
      (p) =>
        `<a href="/${p}/" ${path === p ? 'aria-current="page"' : ""}>${pages[p][0]}</a>`,
    )
    .join("");
  const dir = join(out, path);
  mkdirSync(dir, { recursive: true });
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · SEISZN</title><meta name="description" content="${intro}"><link rel="canonical" href="https://seiszn.in${here}">
<meta name="theme-color" content="#183D32">
<link rel="icon" href="/edit-v2/forest/icon.webp" type="image/webp">
<link rel="apple-touch-icon" href="/edit-v2/forest/touch.png"><link rel="stylesheet" href="/edit-v2/style.css?v=ig-logo-20261225"><link rel="stylesheet" href="/edit-v2/care.css?v=delivery"><link rel="stylesheet" href="/edit-v2/brand.css?v=edit-2">
</head>
<body><div class="note">Free shipping from ₹999 &nbsp; · &nbsp; Across India</div>
<div class="carebar"><a href="/" class="logo"><img class="brandName" src="/edit-v2/forest/wordmark.webp" alt="SEISZN" width="640" height="213" /></a><a href="/#shop">Shop collection <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 12h17m-7-7 7 7-7 7"/></svg></a></div>
<main class="caremain"><div class="carecopy">
<div class="eyebrow">${path === "about" ? "Our story" : path === "contact" ? "Get in touch" : "Customer care"}</div>
<h1>${title}</h1><p class="carelead">${intro}</p>
${path === "about" ? '<img class="careimage" src="/edit-v2/forest/measure.webp" alt="A measuring tape and folded striped shirt">' : ""}
${rows.map(([heading, body]) => `<section><h2>${heading}</h2><p>${body}</p></section>`).join("")}
<a class="carecta" href="${path === "about" ? "/" : "mailto:support@seiszn.in"}">${path === "about" ? "Shop the collection" : "Email support"} <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 12h17m-7-7 7 7-7 7"/></svg></a>
</div>
<aside><div class="eyebrow">Explore SEISZN</div>${links}${orders}</aside></main>
<footer class="infoPartners"><div class="partners"><div><span>Shipping via</span><img class="partnerMark mark-shiprocket" src="/edit-v2/partners/shiprocket.svg" alt="Shiprocket"></div><div><span>Online payments via</span><img class="partnerMark mark-razorpay" src="/edit-v2/partners/razorpay.svg" alt="Razorpay"></div><span class="paymentMarks">${["UPI","Visa","Mastercard","RuPay"].map(name=>`<img class="partnerMark mark-${name.toLowerCase()}" src="/edit-v2/partners/${name.toLowerCase()}.svg" alt="${name}">`).join("")}</span></div></footer><div class="carebase"><span>© 2026 SEISZN · Chennai, India</span>${support}</div></body></html>`;
  writeFileSync(join(dir, "index.html"), html.replaceAll(" & ", " &amp; "));
}
mkdirSync(join(out, "edit-v2"), { recursive: true });
writeFileSync(
  join(out, "edit-v2/care.css"),
  readFileSync(new URL("./app/care.css", import.meta.url)),
);
