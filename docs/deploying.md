<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/readme/headers/deploying-dark.svg"><img src="brand/readme/headers/deploying-light.svg" alt="Deploying JobBear" width="100%"></picture></p>

<p align="center">
  <a href="../README.md"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/readme/nav/home-dark.svg"><img src="brand/readme/nav/home-light.svg" alt="Home" height="38"></picture></a>
  <a href="README.md"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/readme/nav/docs-dark.svg"><img src="brand/readme/nav/docs-light.svg" alt="Docs" height="38"></picture></a>
  <a href="self-hosting.md"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/readme/nav/self-hosting-dark.svg"><img src="brand/readme/nav/self-hosting-light.svg" alt="Self-hosting" height="38"></picture></a>
  <a href="deploying.md"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/readme/nav/deploying-current-dark.svg"><img src="brand/readme/nav/deploying-current-light.svg" alt="Deploying" height="38"></picture></a>
  <a href="development.md"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/readme/nav/development-dark.svg"><img src="brand/readme/nav/development-light.svg" alt="Development" height="38"></picture></a>
  <a href="backend-map.md"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/readme/nav/backend-map-dark.svg"><img src="brand/readme/nav/backend-map-light.svg" alt="Backend map" height="38"></picture></a>
  <a href="brand/README.md"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/readme/nav/brand-dark.svg"><img src="brand/readme/nav/brand-light.svg" alt="Brand kit" height="38"></picture></a>
</p>

```
Cloudflare Worker (frontend, static Vite build)
        │  HTTPS, VITE_API_URL
        ▼
Railway service "api" (FastAPI in backend/Dockerfile, one process, runs APScheduler)
        │  DATABASE_URL (private network)
        ▼
Railway Postgres
```

## Going live: the whole order

The public demo and landing page are already up (section 2, demo build). Turning on the hosted
app for real users is these steps, in this order. Each one ends with a check; don't start the
next until it passes.

1. **Sign-in email:** verify `jobbear.org` in Resend and create a sending key (section 5).
2. **Railway:** database, API service, every variable in the table below, `ENVIRONMENT=production`
   included (section 1). Check: the deploy goes green and `/health` answers.
3. **API domain:** `api.jobbear.org` on the Railway service (section 4, "the API on
   api.jobbear.org"). Check: `https://api.jobbear.org/health`.
4. **Keep the demo:** give it its own Worker on `demo.jobbear.org` (section 7).
5. **Frontend:** switch the `jobbear` Worker to `npm run build` with `VITE_API_URL`, and set
   `CORS_ORIGINS` (section 3). Check: sign in on `https://jobbear.org/login` with your own email.
6. **Forwarding inbox:** `in.jobbear.org`, the Email Worker, `INBOUND_EMAIL_DOMAIN` (section 6).
   Check: Settings → Email shows your address and a forwarded email gets the tick.
7. **Spending guards and backups** (sections 8 and 9).
8. **Passes:** Polar products, webhook and keys, sandbox first (section 10). Check: a sandbox
   purchase shows up under Settings → Billing.
9. **Open the doors:** only once live payments work, set `SIGNUP_OPEN=true` (section 10). Until
   then only you (and accounts you already have) can sign in.

If `ENVIRONMENT=production` finds an unsafe setting, the API refuses to start and the deploy
log lists every problem (a default `JWT_SECRET`, `EMAIL_PROVIDER=log`, an `http://` URL...).
The previous version keeps serving meanwhile, so fix the variable and redeploy.

To run JobBear on your own machine instead, see [Self-hosting](self-hosting.md).

## Releasing a new version

Railway and Cloudflare deploy the `main` branch, so production changes only when `main` does.
Daily work is merged into `dev`. To release it, open a pull request from `dev` into `main`,
wait for CI, and merge it with a merge commit:

```bash
gh pr create --base main --head dev --title "release: <what is new>"
```

Urgent fixes and the rules on both branches are in
[CONTRIBUTING.md](../CONTRIBUTING.md#branches-and-releases).

## 1. Railway: database and API

1. **New project → Deploy from GitHub repo** → pick `jobbear`.
2. **Add a database:** in the project, **+ New → Database → PostgreSQL**.
3. **API service settings** (the service created from the repo):
   - **Root Directory:** `/backend`
   - **Watch Paths:** `/backend/**`
   - **Deploy → Add pre-deploy step:** `alembic upgrade head`
   - **Deploy → Healthcheck:** path `/health`
   - Leave **Custom Start Command** empty: the Dockerfile's `CMD` starts uvicorn on `$PORT`.
   - **Networking → Generate Domain**, target port **8080** (the `PORT` Railway gives the
     container), to get the public `https://…up.railway.app` URL.

   Railway closed config-as-code to services that never used it (from 2026-08-28), so a new
   service may ignore `backend/railway.json`. Setting the four values above by hand gives the
   same result; `railway.json` stays in the repo as the record of what they should be.
   Railway batches these as **staged changes**: nothing happens until you press **Deploy**.
4. **Variables** on the API service:

   | Variable | Value |
   |---|---|
   | `ENVIRONMENT` | `production`: the API then refuses to start with unsafe settings (`services/production_checks.py`) |
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (reference variable; `config.py` switches it to psycopg 3) |
   | `JWT_SECRET` | a fresh one: `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
   | `ADMIN_EMAIL` | your sign-in email (the owner's account) |
   | `APP_URL` | the frontend's address, `https://jobbear.org`: sign-in links point there |
   | `EMAIL_PROVIDER` / `RESEND_API_KEY` / `EMAIL_FROM` | `resend`, the key from section 5, `JobBear <login@jobbear.org>` |
   | `SIGNUP_OPEN` | `false` until payments work; until then only existing accounts sign in |
   | `BILLING_ENABLED` / `POLAR_*` | trial and passes, see section 10; leave unset until then |
   | `INBOUND_EMAIL_SECRET` | a fresh one: `python -c "import secrets; print(secrets.token_urlsafe(32))"` (the Email Worker sends it) |
   | `INBOUND_EMAIL_DOMAIN` | `in.jobbear.org`, once section 6 is done; empty until then |
   | `SENTRY_DSN` | optional: crash reports. Empty sends nothing |
   | `CORS_ORIGINS` | `["https://jobbear.org"]`: exact https origins only, never `*` |
   | `AI_PROVIDER` + key | `gemini` with `GEMINI_API_KEY`, or `anthropic` with `ANTHROPIC_API_KEY`. Hosted users' emails must not go through a free tier that trains on prompts |
   | `GEMINI_PAID_PLAN` | `true` once billing is on for the key's Google project (AI Studio → **Projects** → **Billing Tier**). Do it before anyone else's email goes through it: the API refuses `SIGNUP_OPEN=true` on Gemini without this |
   | `AI_DAILY_LIMIT_PER_USER` | `100`: most emails the AI sorts per account in 24 hours (section 8). Required before `SIGNUP_OPEN=true` |
   | `AI_READS_FULL_EMAIL` | `true` lets the AI read the whole email instead of the first 500 characters. With users on board, email them 14 days before and update the privacy pages first (`frontend/src/pages/legal/legal.ts`) |
   | `BACKUP_*` | the nightly backup, see section 9. Required before `SIGNUP_OPEN=true` |
   | `SCHEDULER_ENABLED` | `false` until Gmail sync works, then `true`. Automatic renewal needs `true` (section 10) |

   Don't reuse your local secrets. Add secrets one by one with **New Variable**: the
   **Raw Editor** shows every value in clear text, and the **Suggested Variables** list is
   copied from `.env.example` placeholders (`localhost`, `you@example.com`), so don't accept it.

What those settings (and `railway.json`) do on every deploy:
- builds `backend/Dockerfile` (which already listens on Railway's `$PORT`)
- runs `alembic upgrade head` before the new version takes traffic; a failed migration
  stops the deploy
- waits for `GET /health` to pass before switching over
- only redeploys when something under `/backend` changes

Keep the service at **one replica**. Each process runs its own APScheduler, so two replicas
would sync Gmail twice.

## 2. Cloudflare Worker: frontend

The frontend is a static site served by a Cloudflare Worker with static assets (Cloudflare's
current replacement for Pages). `frontend/wrangler.toml` tells it to serve `dist/`.

1. **Workers & Pages → Create → Import a repository** → pick `jobbear`. Name the Worker
   `jobbear`: it must match `name` in `frontend/wrangler.toml`.
2. **Build settings** (Worker → **Settings → Build**):

   | Setting | Value |
   |---|---|
   | Root directory | `frontend` (not `/`: `package.json` lives there) |
   | Build command | `npm run build` |
   | Deploy command | `npx wrangler deploy` |

3. **Build variables:**
   - `VITE_API_URL` = your Railway URL, e.g. `https://jobbear-api.up.railway.app`
   - `VITE_DEMO_URL` = `https://demo.jobbear.org/dashboard` once the demo has its own Worker
     (section 7)
   - Vite bakes these in at build time, so changing one needs a redeploy.

**Demo only (no backend yet):** use `npm run build:demo` as the build command instead. That
build sets `VITE_DEMO=true`: every page runs on the sample data, there is no login, and it never
calls an API, so `VITE_API_URL` isn't needed. Switch the build command back to `npm run build`
once the backend is live.

Node 24 is pinned by `frontend/.nvmrc`, and CI reads the same file. `frontend/public/_headers`
adds security headers and the caching rule for `/assets/*`.

**Search engines.** `npm run build` ends with `frontend/scripts/prerender.ts`. It writes one HTML
file per public page (`/`, `/login`, the legal pages) with its own text, title and description,
plus `sitemap.xml` and `robots.txt`. The app's own paths (`/dashboard`, …) all get `app.html`
through the generated `_redirects`; any other path answers with `404.html` and a real 404.
A new page or route has to be listed in `frontend/src/seo/pages.ts`; a test fails if it isn't.

**Waitlist.** Sign-up is open, so the landing page no longer shows the waitlist form. Its route
`/api/waitlist`, the only one the Worker runs code for (`frontend/worker/`), still works. Signups
are in the D1 database `jobbear-waitlist`, one row per email. Count them in **Storage & databases
→ D1 → jobbear-waitlist → Console**:

```sql
SELECT pass, COUNT(*) FROM waitlist GROUP BY pass;
```

A new D1 database needs its table once:
`npx wrangler d1 migrations apply jobbear-waitlist --remote` (from `frontend/`), or paste
`frontend/migrations/0001_waitlist.sql` into that console.

## 3. Connect the two

1. Put the Worker's URL into the API's `CORS_ORIGINS` on Railway (it redeploys).
2. Open the site and sign in.
3. Preview deploys get their own `*.workers.dev` URLs. Add one to `CORS_ORIGINS` if you need
   to test a preview against the real API.

## 4. Custom domain (jobbear.org)

One frontend build serves the landing page and the app, so it needs one domain. The API
gets its own subdomain:

| Address | Points at | Serves |
|---|---|---|
| `jobbear.org` | the Cloudflare Worker | landing page and the app (`/login`, `/dashboard`, …) |
| `www.jobbear.org` | redirect to `jobbear.org` | nothing of its own |
| `api.jobbear.org` | Railway API service | FastAPI |

### Now: DNS on Cloudflare, demo on jobbear.org

The domain is registered at Vercel. Registration and renewal stay there; only the DNS moves
to Cloudflare (free). Cloudflare DNS is what lets the Worker add its own records and what Email
Routing needs later for the forwarding inbox.

1. **Add the domain to Cloudflare:** dashboard → **Add a domain** → `jobbear.org` → **Free**
   plan. Cloudflare scans the records Vercel has now.
2. **Compare the records:** Vercel → **Domains → jobbear.org → DNS Records**. Anything
   there that you added yourself (an `MX` for email, a `TXT` for a verification) must also
   be in Cloudflare's list; add what the scan missed. Records Vercel made for a Vercel
   project can go.
3. **DNSSEC:** if it's on at Vercel, turn it off before the switch, or the domain stops
   resolving for a while. Turn it on again in Cloudflare (**DNS → Settings**) once the
   domain is active there.
4. **Switch the nameservers:** copy the two Cloudflare shows (`…ns.cloudflare.com`), then in
   Vercel → **Domains → jobbear.org → Nameservers → Edit**, replace Vercel's with those two.
5. **Wait for "Active":** Cloudflare emails you when it sees the change (usually under an
   hour, up to a day). Nothing breaks meanwhile: the domain doesn't serve anything yet.
6. **Worker:** `jobbear` → **Settings → Domains & Routes → Add → Custom domain** →
   `jobbear.org`. With the DNS on Cloudflare, it creates the record itself. Repeat for `www.jobbear.org`,
   then add a redirect rule (**Rules → Redirect Rules**) from `www.jobbear.org/*` to
   `https://jobbear.org/$1`.
7. **Check:** `https://jobbear.org` opens the demo with a valid certificate, and
   `https://www.jobbear.org/dashboard` redirects to `https://jobbear.org/dashboard`.

### Later: the API on api.jobbear.org

When the hosted backend goes live, in this order:

1. **Worker:** switch the build command back to `npm run build` (the real app instead of the
   demo). To keep the demo online, give it its own Worker first (section 7).
2. **Railway:** API service → **Settings → Networking → Custom Domain** → `api.jobbear.org`,
   port **8080**. Railway shows two records: a `CNAME` for `api` and a `TXT` for
   `_railway-verify.api`. Add both in Cloudflare DNS, the `CNAME` as **DNS only** (grey cloud)
   so Railway can issue its own certificate. Skip Railway's "Connect Cloudflare" button: adding
   two records by hand gives Railway no access to your DNS.
3. **Wait for HTTPS:** both dashboards show the certificate as active (minutes, sometimes an
   hour). Then open `https://jobbear.org` and `https://api.jobbear.org/health`.
4. **Point them at each other:**
   - Worker build variables → `VITE_API_URL` = `https://api.jobbear.org`, then redeploy (it's baked in at
     build time).
   - Railway → `CORS_ORIGINS` = `["https://jobbear.org"]`. List exact origins only, never
     `*`: the browser sends your login token to this API.
5. **Check:** log in on `https://jobbear.org/login` with the browser console open. No CORS
   errors means it's done.

To keep the app apart from the marketing site (`app.jobbear.org`), add it as a second
custom domain on the same Worker and to `CORS_ORIGINS`; nothing else changes.

## 5. Sign-in email (Resend)

JobBear has no passwords: it emails a one-time sign-in link. Locally the link is printed in
the API's log (`EMAIL_PROVIDER=log`); hosted users need it in their inbox.

1. Create a [Resend](https://resend.com) account.
2. **Domains → Add domain** → `jobbear.org`.
3. Choose **Manual setup** (not "Auto configure", which asks for access to your Cloudflare
   account). Resend lists: a `TXT` for `resend._domainkey` (DKIM), two `CNAME`s (`send` and
   `rsend`) and a `TXT` for `_dmarc`. Add each in Cloudflare → **DNS → Records**, every one
   **DNS only** (grey cloud; Cloudflare turns the proxy on by default for some `CNAME`s, so
   check). **Leave "Enable receiving" off:** its `MX` record on `jobbear.org` would take mail
   away from Cloudflare Email Routing and break `support@`. The page shortens long values
   with "[…]"; use its copy buttons to get the full value.
4. Wait for **Verified** in Resend (usually minutes).
5. **API Keys → Create** with **Sending access** only, for `jobbear.org`. Put it in Railway as
   `RESEND_API_KEY`, with `EMAIL_PROVIDER=resend`.
6. **Check:** request a link on `https://jobbear.org/login`. It arrives from
   `login@jobbear.org`, not in spam, and opens the dashboard.

## 5b. Sign in with Google (optional)

The button shows only when both variables below are set. It asks Google for the person's email
and name, never for their mailbox, so it needs no yearly security review.

1. [Google Cloud console](https://console.cloud.google.com/) → pick or create a project.
2. **Google Auth Platform → Branding:** app name `JobBear`, support email, home page
   `https://jobbear.org`, privacy policy `https://jobbear.org/privacy`, terms
   `https://jobbear.org/terms`, authorized domain `jobbear.org`.
3. **Audience:** External, then **Publish app**. While it says "Testing", only the test users
   you list can sign in.
4. **Data access:** only `openid`, `userinfo.email` and `userinfo.profile`.
5. **Clients → Create client → Web application.** Authorized redirect URI:
   `https://jobbear.org/auth/google` (exactly: `APP_URL` plus `/auth/google`). For local use add
   `http://localhost:5173/auth/google`. This is a new client, not the one for reading Gmail.
6. In Railway set `GOOGLE_SIGNIN_CLIENT_ID` and `GOOGLE_SIGNIN_CLIENT_SECRET`.
7. **Check:** on `https://jobbear.org/login`, "Continue with Google" with the email of an
   account you already have opens that same account.

## 5c. Send from people's own Gmail (optional)

Lets people send their follow-ups from JobBear. It is off until all three variables below are
set; without them, JobBear opens a draft in the person's own mailbox. With
`BILLING_ENABLED=true` (section 10), sending needs an active trial or pass, also while checkout
isn't set up; opening a draft stays free. It asks for `gmail.send` only, which can send and can't
read. Google calls that scope *sensitive*: it needs a review, but not the yearly security
assessment that reading a mailbox needs.

**First, tell people, if anybody besides you has an account.** Google becomes a new company that
sees their email, so the privacy policy promises account holders an email at least 14 days before (`noticeDays` in
`frontend/src/pages/legal/legal.ts`). Send it, wait, and only then set the variables in step 6.

1. [Google Cloud console](https://console.cloud.google.com/) → **APIs & Services → Library →
   Gmail API → Enable**.
2. **Clients → Create client → Web application**, separate from the sign-in one. Authorized
   redirect URI: `https://jobbear.org/auth/gmail` (exactly: `APP_URL` plus `/auth/gmail`). For
   local use add `http://localhost:5173/auth/gmail`.
3. **Data access:** add `https://www.googleapis.com/auth/gmail.send`.
4. **Audience:** until Google has reviewed the app, people see an "unverified app" warning and
   the number of new users is capped. To try it alone first, use a separate Google project in
   "Testing" with yourself as a test user; Google ends those connections after 7 days.
5. Make the encryption key and keep a copy somewhere safe:
   ```bash
   python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
   ```
6. In Railway set `GMAIL_SEND_CLIENT_ID`, `GMAIL_SEND_CLIENT_SECRET` and
   `MAILBOX_ENCRYPTION_KEY`. With only some of them, the API refuses to start in production.
   Sections 5d and 5e use the same encryption key: don't make a second one, or everybody
   connected has to connect again.
7. **Check:** Settings → Email → **Connect Gmail**, then send an email to yourself from an
   application. It has to arrive with the resume, and show in your Sent folder.
8. **Verification:** in **Verification Center**, submit the app with a short video that shows the
   connection, the confirmation and the sent email.

## 5d. Send from people's own Outlook (optional)

The same as 5c for Outlook, Hotmail, Live and Microsoft 365. It asks for `Mail.Send` only, which
can send and can't read. Microsoft takes resumes under 3 MB this way; for a bigger one, JobBear
says so and offers a draft.

**First, tell people**, as in 5c: Microsoft is one more company that sees their email.

1. [Microsoft Entra admin center](https://entra.microsoft.com) → **Entra ID → App registrations →
   New registration**. This needs a Microsoft account with a directory; a free Azure account
   comes with one.
2. Name `JobBear`. Supported account types: **any Entra ID tenant + personal Microsoft accounts**.
   Any other choice locks out either work accounts or outlook.com.
3. Redirect URI, type **Web**: `https://jobbear.org/auth/outlook` (exactly: `APP_URL` plus
   `/auth/outlook`). For local use add `http://localhost:5173/auth/outlook`.
4. **API permissions → Microsoft Graph → Delegated:** `Mail.Send`, `openid`, `email`, `profile`
   and `offline_access`. No others.
5. **Certificates & secrets → New client secret.** Copy the **Value**, not the Secret ID: it is
   shown once. It expires, so put a reminder in your calendar: after that day nobody can send
   from Outlook until you set a new one.
6. In Railway set `OUTLOOK_SEND_CLIENT_ID` (the Application ID) and `OUTLOOK_SEND_CLIENT_SECRET`,
   next to the `MAILBOX_ENCRYPTION_KEY` you already have.
7. **Check:** Settings → Email → **Connect Outlook**, then send an email to yourself from an
   application. It has to arrive with the resume, and show in Sent Items.

Until the app has a verified publisher, Microsoft shows it as unverified, and many companies and
universities don't let their people connect it. Personal accounts can.

## 5e. Send from iCloud and Yahoo (optional)

Neither has a permission that only sends, so people make an **app password** there and type it in
JobBear. That password could also open the mailbox. JobBear uses it only to send, encrypts it with
`MAILBOX_ENCRYPTION_KEY`, and says all this on the form.

It needs a host that lets SMTP out (ports 587 and 465). **Railway only does from its Pro plan
up**; on a smaller plan every try would end in "didn't answer".

1. Tell people first, as in 5c.
2. Set `MAILBOX_ENCRYPTION_KEY` if it isn't set yet (5c, step 5). If it is, keep it.
3. Set `SMTP_SENDING_ENABLED=true`. Without the key, the API refuses to start in production.

## 6. Forwarding inbox (in.jobbear.org)

Each account gets a private address like `u-k7m2xq9prt4h@in.jobbear.org`. Cloudflare Email
Routing receives everything sent to `in.jobbear.org` and hands it to the Email Worker
(`infra/email-worker`), which posts it to the API with the address it was sent to. The API
picks the account from that address and refuses addresses that belong to nobody.

1. **Email Routing for the subdomain:** Cloudflare → `jobbear.org` → **Email → Email Routing →
   Settings → Subdomains** → add `in`. Cloudflare adds the `MX` and `SPF` records for
   `in.jobbear.org`. Your existing `support@jobbear.org` route is not affected.
2. **Deploy the Email Worker** from `infra/email-worker/`:
   ```bash
   npm install
   npx wrangler secret put INBOUND_EMAIL_SECRET   # paste the same value as on Railway
   npx wrangler deploy --var API_URL:https://api.jobbear.org
   ```
   Run the last command again after any change to `infra/email-worker`: unlike the API and the
   website, merging to `main` doesn't deploy it.
3. **Catch-all to the Worker:** Email Routing → **Routing rules** → the catch-all for
   `in.jobbear.org` → action **Send to a Worker** → `jobbear-email-intake` → enable it.
4. **Railway:** set `INBOUND_EMAIL_DOMAIN=in.jobbear.org` (it redeploys).
5. **Check:** Settings → Email shows your address. Follow its Gmail steps: the confirmation code
   appears on that page within a minute, and after confirming, a forwarded job email turns
   the status line to "Forwarding works". `npx wrangler tail` shows the Worker's log (never
   the body). An email to a made-up `u-…@in.jobbear.org` address bounces.

## 7. Keep the demo online (demo.jobbear.org)

Once `jobbear.org` serves the real app, the demo needs its own Worker. Same repo, same
`wrangler.toml`, a different name:

1. **Workers & Pages → Create → Import a repository** → `jobbear` again.
2. Build settings: root directory `frontend`, build command `npm run build:demo`, deploy command
   `npx wrangler deploy --name jobbear-demo`.
3. **Settings → Domains & Routes → Add → Custom domain** → `demo.jobbear.org`.
4. On the main `jobbear` Worker, add the build variable `VITE_DEMO_URL` =
   `https://demo.jobbear.org/dashboard` and redeploy. The landing page's "Try the demo" button
   and the login page's demo link use it; without it, both are hidden in the real build.
5. **Check:** `https://demo.jobbear.org/dashboard` opens on sample data with no login.

## 8. Spending guards

Every forwarded email that isn't a job alert or newsletter costs one AI call. Put limits in
three places, so a bug or a flood of mail can't run up a bill:

- **At the provider:** a monthly spending limit (Anthropic console → **Limits**; Google Cloud →
  **Billing → Budgets & alerts** for Gemini). This is the hard backstop.
- **In JobBear:** `AI_REQUESTS_PER_MINUTE` spaces out classifier calls. Keep the cheapest model
  that sorts well (`ANTHROPIC_MODEL=claude-haiku-5-5` or `GEMINI_MODEL=gemini-3.1-flash-lite`).
  To compare models, see [Measure the AI](development.md#measure-the-ai).
- **Per account:** `AI_DAILY_LIMIT_PER_USER` caps how many emails the AI sorts for one account in
  24 hours, so one flooded inbox can't use up everyone's budget. Emails over the limit aren't
  lost: they wait in that person's inbox, and a later sync sorts them.
- **Sign-in emails:** `NEW_ADDRESS_EMAILS_PER_DAY` (60) keeps strangers from using up the email
  plan's daily total, which would lock everyone out. People with an account are never held back.
  The API logs an error when the limit is hit (Sentry shows it if it's on): raise it after moving
  to a bigger email plan. `MAGIC_LINK_MAX_PER_IP_PER_HOUR` (30) limits one visitor.
- Use a **paid** API tier for hosted users: a free tier may use prompts for training, and these
  prompts are other people's email.

## 9. Backups

The database is the product: losing it loses every user's history.

JobBear stores one encrypted copy a day in a bucket away from the database's host. The server
only has the public key, so it can write backups but not read them.

**Set it up once**

1. Make the key pair on your own computer (`brew install age`), not on the server:

   ```bash
   age-keygen -o jobbear-backup-key.txt
   ```

   It prints the public key (`age1...`). The file is the private key: keep it in your password
   manager and in one other safe place. **Without it, no backup can be opened.**
2. Cloudflare → **R2** → create a private bucket, `jobbear-backups`.
3. In the bucket's **Settings**, add an **object lifecycle rule** that deletes objects after
   30 days. The privacy policy promises this limit.
4. R2 → **Manage API tokens** → create a token with **Object Read & Write**, for this bucket only.
5. On Railway, set `BACKUP_S3_ENDPOINT` (`https://<account id>.r2.cloudflarestorage.com`),
   `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` and
   `BACKUP_AGE_RECIPIENT` (the public key). `SCHEDULER_ENABLED` must be `true`.

The first backup runs at 17 minutes past the next hour, then once per UTC day. If one fails, the
server retries every hour and emails `ADMIN_EMAIL`. It can't email you if the whole server is
down, so look in the bucket now and then.

**Restore one**, to test it or to recover. Do it once before relying on it. The database must be
empty; the script refuses one with tables. Docker brings the right versions of the tools:

```bash
docker build -t jobbear-api backend
```

Put the four `BACKUP_S3_*` lines in a file called `backup.env` outside the repo, next to the
private key, and run this from that folder:

```bash
docker run --rm --env-file backup.env -v "$PWD:/keys:ro" jobbear-api \
  python -m app.scripts.restore_backup --identity /keys/jobbear-backup-key.txt \
  --into "postgresql://user:password@host:5432/empty_database"
```

It takes the newest backup and prints the rows in each table. For another day, add
`--key jobbear-2026-12-22.dump.age`. After a real recovery, point `DATABASE_URL` at the restored
database, and delete again any account that was deleted after that backup was made.

## Later: Gmail

The Gmail OAuth client needs the deployed redirect URI added in Google Cloud Console, and
`client_secret.json` / the token can't live in the image (`secrets/` is excluded by
`.dockerignore`). Plan to load them from env vars or a Railway volume when you get there.

---

<p align="center">
  <a href="development.md"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/readme/buttons/next-development-dark.svg"><img src="brand/readme/buttons/next-development-light.svg" alt="Next: Development" height="64"></picture></a>
</p>

## 10. Passes and payments (Polar)

Tracking by hand is free for hosted accounts. Reading email, and sending from your own Gmail, need a pass, or the 7 free days each
account can start once (tracked by JobBear, no card). A pass is a one-time payment for 30 or 90 days. It ends on its own, unless the user turns on automatic
renewal in **Settings → Billing**, which they can cancel there at any time. [Polar](https://polar.sh) sells
the passes as merchant of record, so it handles the card, the receipt and sales tax. Only
`backend/app/integrations/polar.py` talks to it.

Without a pass, `POST /emails/sync`, connecting Gmail and sending from it answer `402` and the scheduled sync skips the account; everything
else works. Forwarded email is still stored and gets sorted once a pass is bought. A Season Pass can be
paused twice: the days wait until the user resumes it or buys more. The owner (`ADMIN_EMAIL`) never needs a pass, and with `BILLING_ENABLED=false`
(the default, and what self-hosting uses) nobody does.

Do everything in the **sandbox** first: it is a separate Polar with test cards, its own
products, keys and webhook secret.

1. **Sandbox account:** sign up at `https://sandbox.polar.sh/start` and create an organization.
2. **Access token:** **Settings → Developers → New token** with these scopes: `checkouts:write`,
   `subscriptions:write`, `customer_sessions:write`, `products:read`, `products:write`,
   `webhooks:read`, `webhooks:write`, `discounts:read` and `discounts:write`. Put it in `.env` as `POLAR_ACCESS_TOKEN`, with
   `POLAR_SERVER=sandbox`.
3. **Products and webhook:** a script makes them, so the ids can't be mixed up. Without
   `--apply` it only prints what it would do:

   ```bash
   cd backend && uv run python -m app.scripts.polar_setup \
     --price-30 usd=12 mxn=199 --price-90 usd=29 mxn=499 \
     --founding-30 usd=9 mxn=149 --founding-90 usd=19 mxn=329 \
     --webhook-url https://api.jobbear.org/billing/webhooks/polar --apply
   ```

   It creates four products (each pass once as a one-time product, and once recurring every 30 or
   90 days for automatic renewal) and a webhook with the events `order.paid`, `order.refunded`,
   `subscription.created`, `subscription.updated` and `subscription.revoked`. Then it prints the
   settings for step 5. Running it again reuses what is already there.

   Buyers in Mexico can see and pay pesos, tax included; everyone else pays dollars. The website asks
   Cloudflare for the visitor's country and opens the checkout in the currency it showed. **Run
   the script before deploying a version that sells in a new currency:** Polar refuses a checkout
   in a currency the product has no price for. `PESOS_ON_SALE` in
   `frontend/src/lib/currency.ts` switches pesos off for everyone. A change of price also goes in
   `frontend/src/lib/passes.ts`.
4. **Polar settings:** keep **Prevent trial abuse** off: JobBear uses Polar's trial to delay the
   first charge until the user's paid days run out, and that setting would charge at once. In the
   **Customer Portal** settings, turn off changing plans and pausing: JobBear handles neither.
   **Founding price (optional):** the first 50 buyers get their first pass for less. The two
   `--founding` options above create one discount per pass, without a code; leave them out for no
   founding price. Polar locks a discount once somebody has used it, so to change one the script
   makes a new one: copy its new id to Railway. Don't add redemption limits in Polar. JobBear counts the 50 and allows one per account; a second limit in Polar would show
   someone the price and then refuse their payment. When all 50 are sold, the Billing tab goes back
   to the full price by itself, but the landing page has to be edited (`pages/Landing.tsx`).
5. **Railway variables** (it redeploys):

   | Variable | Value |
   |---|---|
   | `BILLING_ENABLED` | `true` |
   | `POLAR_SERVER` | `sandbox` (then `production`) |
   | `POLAR_ACCESS_TOKEN` | the token from step 2 |
   | `POLAR_WEBHOOK_SECRET` | the `whsec_…` secret from step 3 |
   | `POLAR_PRODUCT_PASS_30` / `POLAR_PRODUCT_PASS_90` | the one-time product ids from step 3 |
   | `POLAR_PRODUCT_RENEW_30` / `POLAR_PRODUCT_RENEW_90` | the recurring product ids from step 3. Leave both empty to sell passes without automatic renewal |
   | `POLAR_DISCOUNT_FOUNDING_30` / `POLAR_DISCOUNT_FOUNDING_90` | the two founding-price discount ids (**⋮ → Copy Discount ID**). Leave both empty for no founding price |
   | `SCHEDULER_ENABLED` | `true` if the two `RENEW` ids are set: it sends the reminder before each charge |

   With `ENVIRONMENT=production` the API refuses to start if billing is on and any of these is
   missing, and refuses `SIGNUP_OPEN=true` unless billing is on with `POLAR_SERVER=production`
   (open sign-up without real payments would host anyone for free).
6. **Check in the sandbox:** sign in, open **Settings → Billing**, buy a pass with the test card
   `4242 4242 4242 4242` (any future date, any CVC). You come back to the Billing tab, and the
   pass appears within seconds. In Polar, **Webhooks → your endpoint → Deliveries** shows
   `202` for the `order.paid` delivery. Refund it from Polar's order page: the days come back
   off the pass. Then turn on automatic renewal and cancel it again: the Billing tab should follow
   both within seconds.
7. **Go live:** repeat steps 2–4 in the production Polar (`https://polar.sh`), whose payouts need
   its account review, with `POLAR_SERVER=production` in `.env` while the script runs. Then set
   the production token, secret and product ids on Railway. Only then set `SIGNUP_OPEN=true`.

What the webhook does, and why it's safe to retry:
- It checks Polar's signature (Standard Webhooks: HMAC-SHA256 over the id, timestamp and raw
  body) and refuses anything older than five minutes, so a forged or replayed call gets `403`.
- Each paid order is stored once (unique order id). Polar retries until it gets a `2xx`, and a
  retry of an order already recorded changes nothing.
- A new pass starts where the current trial or pass ends, so buying early never loses a day.
- Automatic renewal never grants access by itself. Each charge arrives as a paid order and adds a
  pass like any other, so a failed charge simply adds nothing.
- People hear about a renewal a week before it charges: an email (an hourly job,
  `services/renewal_reminders.py`) and a notice in the app. Mexican law asks for at least five
  days. A failed email is retried every hour and logged as an error, so watch for those.
- Refunding an order in Polar doesn't cancel the renewal: cancel the subscription there too.
- A refund that arrives before its payment answers `409`, and Polar delivers it again later.
