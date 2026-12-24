# SEISZN storefront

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
