# SEISZN transactional mail

ImprovMX handles inbound forwarding. Outbound messages use Gmail with the verified Send As aliases on the sending mailbox. Support handles account mail and security notices. Hello handles the one-time welcome. Orders handles checkout, payment and delivery notices. Keep CEO and Shiprocket API credentials or operational addresses out of customer emails. Sales is the public inbox for offer enquiries. There are no bulk campaigns or new discount codes.

## Configuration

1. Confirm Gmail Send As for support@seiszn.in, hello@seiszn.in and orders@seiszn.in. Check that inbound forwarding works. Store the primary Gmail address as GMAIL_USER and the dedicated Google app password as GMAIL_APP_PASSWORD in Supabase Edge Function secrets. Never save passwords in source or the storefront. Port 465 uses implicit TLS.
2. Deploy seiszn-email with --no-verify-jwt. The auth route verifies the signed raw Supabase webhook. The event route accepts only one-time private database tickets. Apply the mail events migration. Only new events are considered. It does not import or send to older accounts or orders.
3. Confirm the Auth URL settings allow https://seiszn.in/account/ and https://seiszn.in/admin/ and set https://seiszn.in/ as the Site URL. Leave other valid redirects intact.
4. For sign-up and password recovery links, configure Send Email in Supabase Auth Hooks as HTTP with https://kvaayidxazvepfblgpgg.supabase.co/functions/v1/seiszn-email. Generate the signing secret and store the same full value with the v1,whsec_ prefix as SEND_EMAIL_HOOK_SECRET in Edge Function secrets. Only enable the hook once Gmail is configured. Disable the hook to return these links to the previous Supabase sender.
5. Test with a controlled inbox before relying on delivery. Confirm the actual From and Reply-To addresses as well as spam placement, verification, password reset, sign-in and sign-out. Check the live domain authentication results. A successful SMTP handshake or acceptance is not proof of delivery.

## Operations

The mail event trigger submits an opaque ticket to pg_net after commit. Delivery attempts do not change the order or block login on provider failure. Session deletion generates a session-ended notification and may include server session revocations. The event handler ignores outdated payment attempts and duplicate claims. An expired or failed event is not automatically resent. Check aggregate counts by kind and state in seiszn_notifications.events, including queued rows older than five minutes. Check function logs for configuration errors. Avoid sharing email links, access credentials or raw hook payloads.

From store, run node email.test.mjs and node notices.test.mjs after installing dev dependencies. These use mocked SMTP, pg_net and an isolated local database. They do not send emails.

## Order notifications

Deploy the email handler before applying the order alerts migration. Apply the customer-only and new-order recipients migrations in order. Configure slots 1 and 2 privately in seiszn_notifications.order_recipients. Each slot receives a separate alert only for a new COD order or verified prepaid payment. Customer notices still go to the checkout email. No separate copy goes to the admin alias. Account notices remain private. COD placement, verified payment, failed or expired payment, shipping, delivery, cancellation, returns and recorded refunds use the store's own state changes. A refund notice requires a matching positive refund record and reference. Recording a refund does not move funds.

In Admin → Orders, open an order and expand Order emails for the last 30 days of delivery attempts. Refresh to see changes. Gmail accepted means SMTP accepted the message. When the recipient forwards back to the sending mailbox, check Sent as well as Inbox. There is no historical resend.
