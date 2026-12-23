# Email Worker (forwarding intake)

A [Cloudflare Email Worker](https://developers.cloudflare.com/email-routing/email-workers/)
that receives forwarded job emails, turns each one into JSON and POSTs it to
`POST /emails/inbound` with the `X-Inbound-Secret` header.

```
Gmail filter ──forward──▶ u-<token>@in.<your-domain> ──Email Routing──▶ this worker ──POST──▶ JobBear API
```

**Two ways to run it:**
- **Hosted (many users):** every account has its own address `u-<token>@<INBOUND_EMAIL_DOMAIN>`.
  The worker sends `recipient` (the address the email was delivered to) and the API picks the
  account from it; an address that belongs to nobody gets a 404 and the email bounces. Setup:
  [docs/deploying.md, section 6](../../docs/deploying.md#6-forwarding-inbox-injobbearorg).
- **Self-hosted (just you):** leave `INBOUND_EMAIL_DOMAIN` empty and route one address
  (e.g. `jobs@…`) here; every email lands in the owner's account. Checklist below.

The JSON shape is the contract in
[`backend/tests/fixtures/inbound_email.json`](../../backend/tests/fixtures/inbound_email.json):
`message_id` (the email's own `Message-ID` header), `sender` and `subject` (as they arrive: the
API decodes accents), `received_at` (ISO 8601 with a time zone), `text` (plain-text body),
`html` (optional, read for its links), `invites` (optional: the text of attached calendar
invites, `.ics`, at most 5 of 100 KB; no other attachment is sent) and `recipient` (the envelope recipient, `message.to`).

The API answers 201 for a new email and 200 `{stored: false}` for one it already has, so
retries are safe. A 404 (nobody has that address) bounces the email and never goes to the
fallback. On any other answer the worker forwards the email to `FALLBACK_ADDRESS` (if set) or
bounces it, so nothing disappears silently.

## Self-hosted setup checklist (owner does these, nothing here is deployed)

- [ ] **Cloudflare account** with your domain on it, and **Email Routing** turned on for
      the domain (Cloudflare adds the MX and SPF records).
- [ ] **Generate the shared secret** and keep it out of git:
      `python -c "import secrets; print(secrets.token_urlsafe(32))"`
- [ ] **API side:** set `INBOUND_EMAIL_SECRET` to that value in the backend's environment
      (Railway variables in production, `.env` locally). Empty means every call gets 401.
- [ ] **Worker side:** in this folder, `npm install`, then
      `npx wrangler secret put INBOUND_EMAIL_SECRET` (same value).
- [ ] Set `API_URL` in `wrangler.toml` to the public API URL. Optionally set
      `FALLBACK_ADDRESS` to a verified destination address.
- [ ] `npx wrangler deploy`. If `wrangler.toml` still has the placeholder `API_URL`, pass the
      real one, or the deploy overwrites it: `npx wrangler deploy --var API_URL:https://…`.
- [ ] **Routing rule:** Email Routing → Routing rules → custom address (e.g. `jobs@…`)
      → action "Send to a Worker" → `jobbear-email-intake`.
- [ ] **Gmail:** add `jobs@…` as a forwarding address. Gmail mails a confirmation code to
      it; JobBear catches it and shows the code and a "Confirm in Gmail" button in
      Settings → Email. Then make a filter that forwards job emails to `jobs@…`.
- [ ] **Check it:** send yourself a test email to `jobs@…` and look for a new row in
      `emails`. `npx wrangler tail` shows the worker's logs (never the body).

The worker and the API can be deployed in any order: an older API ignores `invites`, and a
newer one works without it.

## Testing without Cloudflare

`npm test` runs the invite reader on a real multipart email.

You don't need any of the above to work on the API. Send the fixture by hand:

```bash
curl -X POST localhost:8000/emails/inbound \
  -H "X-Inbound-Secret: $INBOUND_EMAIL_SECRET" \
  -H "Content-Type: application/json" \
  -d @backend/tests/fixtures/inbound_email.json
```

First call: 201. Second call: 200 with `"stored": false`.
