# SEISZN production storefront

The public GitHub Pages site uses public-build.jsx, app/PublicStore.jsx, app/Dispatch.jsx and lib/live.js. The published branch is Coming-soon. Keep CNAME and edit-v2 assets. Build from store with Node 24, npm ci and npx --yes esbuild@0.28.2 public-build.jsx --bundle --minify --outfile=accounts.js. Deploy as edit-v2/accounts.js with app/accounts.css at edit-v2/accounts.css, pages-index.html at /index.html, pages-account.html at /account/index.html and pages-dispatch.html at /admin/index.html and /dispatch/index.html. The existing edit-v2/style.css uses absolute font paths under /edit-v2/. Serve from https://seiszn.in. Only the Supabase anon key appears in browser code.

Supabase stores active products, order items, orders, stock movements and payment/dispatch metadata. The live checkout migration is already applied. The site refreshes every 45 seconds while visible and on focus. It falls back to the last catalogue on failure, with checkout disabled. Website orders reserve stock immediately. The sales table distinguishes COD from prepaid and separates the ₹30 COD fee from total shipping charges. Cash orders remain pending until handled. Confirm every order with the customer before shipping. Cancellation in /dispatch/ restores stock on pending unpacked COD orders. The new workflow is independent of the older Vercel admin. Avoid editing the same order through multiple admin apps. No Meesho stock synchronisation.

## Provider setup

Set Edge Function secrets privately in the Supabase dashboard. Never commit them.

- Enable email and password in Supabase Auth, keep email confirmation required and configure a production SMTP sender. Set Site URL to https://seiszn.in/ and allow redirects to https://seiszn.in/account/ and https://seiszn.in/admin/. Confirm reset and signup links in the same browser. Only the verified owner email selected in the store function has admin access. Do not disable email verification. Admin password setup uses /admin/ → First sign-in setup. Validate access with the real mailbox before accepting orders.
- Customer history binds the order to the server-verified user ID at checkout. Earlier guest orders stay local to the browser. A retry reuses the initial gateway order after a payment status check. An authorization awaiting capture prevents another attempt. A failed attempt does not immediately release the held stock. Reconcile any provider or settlement discrepancies before shipment.
- Save SHIPROCKET_PASSWORD in Edge Function Secrets. SHIPROCKET_EMAIL defaults to the dedicated SEISZN API user. SHIPROCKET_PICKUP defaults to home, the verified Kovur pickup nickname. Test Shiprocket in Admin → Security before dispatch. Complete domestic KYC in Shiprocket. Use 25 × 30 × 5 cm packages and enter the actual packed grams. A confirmed admin action creates a Shiprocket order. Arrange AWB and pickup in Shiprocket. Reconcile any ambiguous submission with the provider before clearing a review flag.
- Configure payment.captured and payment.failed events for the webhook at https://kvaayidxazvepfblgpgg.supabase.co/functions/v1/seiszn-payment before saving RAZORPAY_WEBHOOK_SECRET, RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET. Use auto capture. The checkout option requires live keys. Verify provider configuration in staging first. The webhook function validates the signature on the raw body and has gateway JWT verification disabled. The store function requires a valid gateway JWT. After 30 minutes the store checks the provider before releasing unpaid reservations. If Razorpay cannot be reached or authorization is pending, the reservation remains on hold for reconciliation. Check payment_alert for late captures that require manual reconciliation and refunds.
- Both functions and their migrations are tracked under supabase/. Run node checkout.test.mjs and node provider.test.mjs for the isolated PostgreSQL and simulated provider checks. No live payments or shipments are issued by these tests.

## Separate Next.js development app

The following notes apply to the separate development app only. It is not the checkout backend for the public site.

Next.js App Router, React and PostgreSQL. Use this directory as the app root. Node 24, npm ci, npm test, npm run build, npm start. For local development use npm run dev.

## Preview

No environment variables are required. The snapshot contains 30 styles with 102 variants and 104 gallery filenames. The static preview entry point is preview.jsx. It uses the same customer component without the server. Checkout creates a local demonstration receipt only. The wishlist, bag, measurements and recent receipts live in browser storage. The cover is an editorial image.

## Catalogue

With DATABASE_URL set, the dynamic storefront reads active products from the existing SEISZN Supabase PostgreSQL schema on each page load. Use a server-only restricted role and TLS with certificate verification. The connection needs read access to products, product_images, variants and the scoped store settings. Sales require orders and order_items read/insert, order status and AWB updates, sequence usage, and execution of adjust_stock. Administration also requires variant price updates and scoped settings writes. No schema migration or seed is run by this project.

The storefront uses the selected variant image_file or the first product_images filename in position order. Image URLs use the existing SEISZN Shopify CDN unless VERIFIED_IMAGE_BASE overrides it. The private preview includes local copies of all 104 files under /catalog. Existing WebP files remain as fallbacks. Missing sizes remain visible with checkout disabled. Verify physical stock, sizes, colours and pricing before launch. Charts must be in inches with a matching size. Fit comparison uses a one-inch tolerance, with optional room added to bust and waist.

## Admin and launch

Use .env.example as a checklist. Keep secrets out of git and browser bundles. Set ADMIN_TOKEN to a strong random value of at least 32 characters and protect /admin and the API with HTTPS and platform rate limits. Enter the token only on your trusted deployment. The dashboard shows the mapped variants and the latest 100 COD orders from this app. Refresh to recover from a stock conflict. Settings keys beginning with seiszn.meesho. hold per-variant links. Only enable a verified product URL for the right colour and size. No stock is synchronized with Meesho.

Keep ENABLE_COD=false until staging checkout, refund and delivery policies, PIN coverage, contact information, privacy terms, abuse controls, and order handling have been reviewed. Set SHIPPING_INR to the approved flat fee in whole rupees and RECEIPT_SECRET to a separate random value of at least 32 characters. Enabling COD writes real orders, order items, stock logs via adjust_stock and settings markers under seiszn.cod. in one transaction. The order UUID doubles as a retry key. Customers can refresh status on the original device. Ship with an AWB, mark delivered or cancel a pending COD order to restore stock. Online payments, automatic courier booking and marketplace inventory synchronization are not enabled.

## Tests

npm test covers local photo coverage, size matching, marketplace link isolation, price and quantity tampering, anonymous access and an isolated PGlite transaction with a simplified stock function. The integration test does not connect to production. Test the real database role, concurrent stock changes and dispatch workflow in staging before launch.
