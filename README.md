<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/hero/hero-dark.svg">
    <img src="docs/brand/readme/hero/hero-light.svg" alt="JobBear: your pipeline updates itself. A job tracker that reads your inbox and moves each application along." width="100%">
  </picture>
</p>

<p align="center">
  <a href="docs/self-hosting.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/buttons/self-host-dark.svg"><img src="docs/brand/readme/buttons/self-host-light.svg" alt="Self-host it free" height="64"></picture></a>
  <a href="#quick-start"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/buttons/quick-start-dark.svg"><img src="docs/brand/readme/buttons/quick-start-light.svg" alt="Quick start" height="64"></picture></a>
  <a href="docs/README.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/buttons/docs-dark.svg"><img src="docs/brand/readme/buttons/docs-light.svg" alt="Read the docs" height="64"></picture></a>
  <a href="#roadmap"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/buttons/roadmap-dark.svg"><img src="docs/brand/readme/buttons/roadmap-light.svg" alt="Roadmap" height="64"></picture></a>
</p>

<p align="center">
  <a href="https://github.com/benjaminbelloeil/jobbear/actions/workflows/ci.yml"><img src="https://github.com/benjaminbelloeil/jobbear/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2A1F19.svg" alt="License: AGPL-3.0"></a>
  <img src="https://img.shields.io/badge/python-3.12-2A1F19.svg" alt="Python 3.12">
  <img src="https://img.shields.io/badge/self--host-free%20forever-E9A825.svg" alt="Self-host: free forever">
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-E9A825.svg" alt="PRs welcome"></a>
</p>

<br>

JobBear pulls job emails from Gmail, has an AI model (Gemini or Claude, on your own key)
classify them, and moves each application along on its own. You see your real pipeline: response rate, OA rate and time to
first reply.

> Built to replace my Notion + manual tracking while I apply to 5+ software engineering roles a day.

> [!TIP]
> **[Try the live demo](https://demo.jobbear.org)**: the full interface on sample data, no sign-up. To use it
> with your own email, [self-host it](docs/self-hosting.md) for free.

## See it

<p align="center">
  <img src="docs/brand/readme/screens/dashboard.png" alt="The JobBear dashboard: response rate, applications, OA and interview rates, what needs you today, and applications going quiet" width="100%">
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/brand/readme/screens/applications.png" alt="The applications table with a status badge and next step for each application" width="100%">
      <p><b>Every application, one place.</b> Status, next step and last activity at a glance, as a table or a board.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/brand/readme/screens/inbox.png" alt="The review inbox: recruiter emails JobBear was unsure about, each with its guess and confidence" width="100%">
      <p><b>Nothing changes behind your back.</b> Emails the AI isn't sure about wait in a review inbox until you decide.</p>
    </td>
  </tr>
</table>

## What it does

| Feature | Details |
|---|---|
| **Tracks the whole story** | Applications, companies and a full status history: Applied → OA → Interviewing → Offer |
| **Reads your inbox** | Read-only Gmail sync, or forward emails in. An AI model (Gemini or Claude) sorts each email: rejection, OA invite, interview invite, offer |
| **Notices the silence** | Marks an application "Ghosted" after 21 days without a reply (configurable) |
| **Shows what works** | Response, OA and interview rates, days to first reply, weekly volume against your goal |
| **Says what gets you replies** | A search report that names a winning channel only when the numbers back it up, with an image to share that has no company names |
| **Moves in with you** | Imports your existing applications from a Notion CSV export, with a preview before anything is saved |
| **Tells you if it's working** | A setup checklist on first run and a status page: database, AI key, email, last sync |
| **Stays yours** | Open source. Self-host it for free, on your own AI key |

## How it works

```mermaid
flowchart LR
    A[Job email arrives] --> B[Match it to an application]
    B --> C[AI classifies it]
    C -->|confident| D[Status updates itself]
    C -->|not sure| E[Review inbox: you decide]
    D --> F[Dashboard stats]
    E --> D
```

Every status change is written to a history table, so the dashboard numbers always come from
what actually happened and when.

## Ways to use it

| | What you get | Cost |
|---|---|---|
| **[Demo](https://demo.jobbear.org)** | The full interface on sample data, no sign-up | Free |
| **[Self-hosted](docs/self-hosting.md)** | Everything, on your own machine, with your own AI key | Free, forever |
| **[JobBear Cloud](https://jobbear.org)** | Hosted for you. Track by hand for free; a 30- or 90-day pass has JobBear read your email and send your follow-ups from your own Gmail, AI included | Free, or per pass |

Every feature is in the open-source version. Cloud passes pay for convenience, not features.

## Quick start

```bash
git clone --branch main https://github.com/benjaminbelloeil/jobbear.git && cd jobbear
cp .env.example .env            # then fill in the values (see the self-hosting guide)
docker compose up -d --build
docker compose exec backend alembic upgrade head
```

Open http://localhost:5173 and sign in with the `ADMIN_EMAIL` you set. There are no passwords:
JobBear sends a sign-in link, and with the default `EMAIL_PROVIDER=log` the link is printed in
`docker compose logs backend`. The full walkthrough, including Gmail, is in
[docs/self-hosting.md](docs/self-hosting.md).

## Tech stack

| Layer | Tech |
|---|---|
| Backend | Python 3.12, FastAPI, SQLAlchemy 2.0, Alembic, Pydantic v2 |
| Database | PostgreSQL 16 |
| Frontend | React, TypeScript, Vite, Tailwind CSS, TanStack Query, Recharts |
| AI and email | Gemini or Claude API, Gmail API, Resend (sign-in emails) |
| Testing | pytest, Vitest, React Testing Library |
| DevOps | Docker Compose, GitHub Actions, Cloudflare Workers (frontend), Railway (API) |

## Documentation

<p>
  <a href="docs/self-hosting.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/buttons/guide-self-hosting-dark.svg"><img src="docs/brand/readme/buttons/guide-self-hosting-light.svg" alt="Self-hosting" height="64"></picture></a>
  <a href="docs/deploying.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/buttons/guide-deploying-dark.svg"><img src="docs/brand/readme/buttons/guide-deploying-light.svg" alt="Deploying" height="64"></picture></a>
  <a href="docs/development.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/buttons/guide-development-dark.svg"><img src="docs/brand/readme/buttons/guide-development-light.svg" alt="Development" height="64"></picture></a>
  <a href="docs/brand/README.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/buttons/guide-brand-dark.svg"><img src="docs/brand/readme/buttons/guide-brand-light.svg" alt="Brand kit" height="64"></picture></a>
</p>

| Guide | What's in it |
|---|---|
| [Self-hosting](docs/self-hosting.md) | Install, Gmail setup, settings, backups, troubleshooting |
| [Deploying](docs/deploying.md) | Cloudflare Workers, Railway, custom domain |
| [Development](docs/development.md) | Architecture, project structure, tests |
| [Brand kit](docs/brand/README.md) | The bear, logos, colors and type |

## Roadmap

- [x] Core CRUD + status history
- [x] Dashboard analytics
- [x] Gmail sync + AI classification, with a review inbox for unsure emails
- [x] Accounts with email sign-in links (no passwords)
- [x] Notion import, setup checklist and status page
- [x] [Live demo](https://demo.jobbear.org)
- [x] Hosted backend on Railway, with nightly encrypted backups
- [x] Forwarding address, so any email provider works
- [x] Applications added by themselves from "we received your application" emails
- [x] Save the job posting with each application (pasted)
- [x] Resume versions: which resume went where, and how each one performs
- [x] Default resume, recorded on every new application
- [x] Fill in the job posting from Greenhouse, Lever, Ashby, Workable and SmartRecruiters links
- [x] Keyword match: which skills in the posting your resume covers, with the evidence
- [x] Send follow-ups from your own Gmail, after you confirm
- [x] [Browser extension](extension/README.md): save the job you're looking at from a panel beside the page
- [ ] More AI providers: OpenAI, Grok, Ollama (Gemini and Claude work today)
- [ ] Production compose file for VPS hosting
- [ ] Sign in with Google
- [ ] JobBear Cloud open to everyone

## Contributing

Contributions are welcome, to every part of JobBear:

- **Report a bug** with steps to reproduce
- **Improve the frontend**: components, styling, accessibility, responsive fixes
- **Work on the backend**: comment on the issue with a short plan first, and start once it's agreed
- **Improve the docs**: typos, guides, diagrams
- **Tooling and CI**: GitHub Actions, Docker, lint config

New here? Pick a [good first issue](https://github.com/benjaminbelloeil/jobbear/labels/good%20first%20issue).

How to start:

1. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the branch, commit and PR conventions, and the
   short contributor license agreement (CLA) you accept in the pull request template.
2. Set JobBear up locally with [docs/development.md](docs/development.md). You can run the
   frontend alone on sample data.
3. Open a small, focused pull request into `dev`. CI runs the same checks you can run locally.

Please follow the [Code of Conduct](.github/CODE_OF_CONDUCT.md). Report security problems
privately, as described in [SECURITY.md](.github/SECURITY.md).

## What I learned

- **A number can be wrong while every test passes.** After I imported my old applications, "days
  to first reply" said about 70. The imported replies were dated on import day, so I was measuring
  my import, not the companies. Counting only replies with a real date brought it down to 7.4.
- **Check who owns the data in the database query.** "Sync now" used to process everyone's email.
  Filtering by owner in the query means another account's email is never loaded at all.
- **Payment webhooks can arrive twice, or in the wrong order.** A unique order id makes a repeated
  event harmless, and a refund that arrives before its payment is refused so it gets sent again.
- **Save work as you go.** Emails are committed one at a time, so if the AI fails on email 40, the
  first 39 stay done and aren't paid for twice.

**A decision I'd defend:** every status change is its own row in `status_events` instead of just
overwriting the status. Response times, the timeline and the charts all come from that history,
and none of it could be rebuilt from the latest status alone.

**A decision I'd change:** I built direct Gmail access before email forwarding. Offering Gmail
access to the public needs a yearly security review that costs money, so the hosted version uses
forwarding, which also works with any email provider. I'd build forwarding first.

## License

[GNU AGPL-3.0](LICENSE). Use, modify and self-host JobBear freely. If you run a modified
version as a hosted service, you must publish your changes under the same license.

<br>

<p align="center">
  <img src="docs/brand/logo/bear-asleep.svg" alt="" width="56"><br>
  <sub>Made for everyone sending out applications. <a href="#readme">Back to top</a></sub>
</p>
