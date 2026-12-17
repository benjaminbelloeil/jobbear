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

> **Order:** the public demo goes up first. It's a static build with sample data and no
> backend, so it costs nothing: follow **2. Cloudflare Worker** with the demo build command and
> skip the rest. Steps 1 and 3 are for when the hosted app goes live. To run JobBear on your
> own machine instead, see [Self-hosting](self-hosting.md).

## 1. Railway: database and API

1. **New project → Deploy from GitHub repo** → pick `jobbear`.
2. **Add a database:** in the project, **+ New → Database → PostgreSQL**.
3. **API service settings** (the service created from the repo):
   - **Root Directory:** `/backend`
   - **Config-as-code file path:** `/backend/railway.json`. Railway does *not* look inside the
     root directory for this file, so the absolute path is required.
   - **Networking → Generate Domain** to get the public `https://…up.railway.app` URL.
4. **Variables** on the API service:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (reference variable; `config.py` switches it to psycopg 3) |
   | `JWT_SECRET` | a fresh one: `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
   | `ADMIN_EMAIL` | your sign-in email (the owner's account) |
   | `APP_URL` | the frontend's address, e.g. `https://app.jobbear.org`: sign-in links point there |
   | `EMAIL_PROVIDER` / `RESEND_API_KEY` / `EMAIL_FROM` | `resend`, your Resend key, a sender on your verified domain |
   | `SIGNUP_OPEN` | `false` until passes are on sale; then `true` |
   | `CORS_ORIGINS` | `["https://jobbear.<your-subdomain>.workers.dev"]`, plus any custom domain |
   | `AI_PROVIDER` + key | `gemini` with `GEMINI_API_KEY`, or `anthropic` with `ANTHROPIC_API_KEY`. Hosted users' emails must not go through a free tier that trains on prompts |
   | `SCHEDULER_ENABLED` | `false` until Gmail sync works, then `true` |

   Don't reuse your local secrets.

What `railway.json` does on every deploy:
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
   - Vite bakes this in at build time, so changing it needs a redeploy.

**Demo only (no backend yet):** use `npm run build:demo` as the build command instead. That
build sets `VITE_DEMO=true`: every page runs on the sample data, there is no login, and it never
calls an API, so `VITE_API_URL` isn't needed. Switch the build command back to `npm run build`
once the backend is live.

Node 24 is pinned by `frontend/.nvmrc`, and CI reads the same file. `not_found_handling =
"single-page-application"` in `wrangler.toml` serves `index.html` for unknown paths, so React
Router handles `/dashboard` and so on. `frontend/public/_headers` adds security headers and
long caching for `/assets/*`.

**Waitlist.** The landing page's "Reserve my pass" form posts to `/api/waitlist`, the one route
the Worker runs code for (`frontend/worker/`). Signups go to the D1 database `jobbear-waitlist`,
one row per email. Count them in **Storage & databases → D1 → jobbear-waitlist → Console**:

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
   demo). If the demo should stay online too, give it its own Worker (and `wrangler` name) and a
   subdomain such as `demo.jobbear.org`.
2. **Railway:** API service → **Settings → Networking → Custom Domain** → `api.jobbear.org`.
   Railway shows a `CNAME` target; add it in DNS. On Cloudflare, set that record to
   **DNS only** (grey cloud) so Railway can issue its own certificate.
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

## Later: Gmail

The Gmail OAuth client needs the deployed redirect URI added in Google Cloud Console, and
`client_secret.json` / the token can't live in the image (`secrets/` is excluded by
`.dockerignore`). Plan to load them from env vars or a Railway volume when you get there.

---

<p align="center">
  <a href="development.md"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/readme/buttons/next-development-dark.svg"><img src="brand/readme/buttons/next-development-light.svg" alt="Next: Development" height="64"></picture></a>
</p>
