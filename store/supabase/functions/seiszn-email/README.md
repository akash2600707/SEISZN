# SEISZN email

The Supabase Send Email Hook handles account verification and resend, password recovery, sign-in links, invites, reauthentication and email changes. A valid Standard Webhooks signature is required. Never put a service role key, an ImprovMX key or a hook secret in the website or repository.

## Activation

1. Verify sending DNS for seiszn.in in ImprovMX and confirm the plan includes the Send API. Make sure admin@seiszn.in receives replies and admin account verification messages.
2. Store the ImprovMX API key in Supabase Edge Function secrets as `IMPROVMX_API_KEY`. The sender is admin@seiszn.in.
3. In Supabase Auth URL Configuration set the site URL to https://seiszn.in/ and allow https://seiszn.in/account/ and https://seiszn.in/admin/ as redirect URLs. Keep existing valid redirects.
4. Deploy with `supabase functions deploy seiszn-email --no-verify-jwt`. The handler verifies the raw signed payload before processing any addresses or tokens.
5. In Auth Hooks choose Send Email, HTTP and the endpoint `https://kvaayidxazvepfblgpgg.supabase.co/functions/v1/seiszn-email`. Generate a secret. Save the full value including the v1,whsec_ prefix in Edge Function secrets as `SEND_EMAIL_HOOK_SECRET` before enabling the hook. Keep the dashboard hook secret identical.
6. With a controlled inbox verify sign-up, resend and reset links in the browser that requested them. Confirm actual delivery in ImprovMX. If the provider is unavailable, disable the hook to restore the previous Supabase mailer. Avoid sharing email links, provider logs or raw hook payloads.

## Local checks

From store run `node email.test.mjs` after installing dependencies. The test stubs fetch, uses session-only signing material and sends no real mail. A provider receipt means acceptance only. Check delivery separately.
