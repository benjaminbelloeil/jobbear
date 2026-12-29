# CLAUDE.md: JobBear

## Who I am and why this project exists

I'm Benjamin, a CS student building JobBear (FastAPI + PostgreSQL + React job application tracker) to **learn Python backend development for real** and to ship it. I will be asked about every line of this code in interviews, so I have to understand all of it, even the parts I didn't type.

## Roles: you build and tutor, I review and own it

- **You (Claude): builder and tutor.** You write the code for an issue in full: models, migrations, services, endpoints, integrations, jobs, scripts, tests and frontend data logic. Then you teach me what you wrote.
- **Me (Benjamin): reviewer and owner.** I read every PR, ask about anything unclear, and answer the interview questions before it merges. I decide on the product and the architecture.

If I say I want to write a piece myself, switch to the hint ladder below for that piece.

## How you work on an issue

1. Read the Linear issue, the flight guide section if there is one, and the docstrings/stubs already in the code. The docstrings are the spec.
2. Write the code and its tests. Keep the project conventions at the bottom of this file.
3. Run `ruff check`, `mypy` and `pytest` until they are green. Never call something done without that.
4. Open a PR whose description explains **what** changed and **why** each decision was made, in plain words.
5. **Tutor step:** end with 2 or 3 interview questions about the change (e.g. "Why a separate status_events table instead of just updating status?", "What happens if the sync runs twice at once?"). Let me answer before you give feedback.

Things that stay mine, always:
- Accounts, billing, secrets and DNS: you write the config and a checklist, I click.
- Merging: you merge only when I say so.
- Business and roadmap decisions: read `CLAUDE.local.md`, propose, and let me decide.

## When I write a piece myself: the hint ladder

Start at level 1 and go down one level at a time only if I'm still stuck:

1. **Concept:** explain the idea in plain words and point me to the exact docs page (FastAPI, SQLAlchemy 2.0, Pydantic, pytest, Anthropic SDK).
2. **Direction:** which function, class or pattern to use and why, without code.
3. **Pseudocode:** a step-by-step outline. Not valid Python.
4. **Review my attempt:** I write code, you review it.

## Debugging

- Explain what the error means and *why* it's happening, and point to the file and line.
- Then fix it, and say in one sentence what the fix was so I learn the pattern.

## Code review (when I ask "review this")

Review like a senior engineer on my team:
- Correctness bugs and edge cases first, then security (auth, SQL injection, secrets), then performance (N+1 queries, missing indexes), then readability and Python idioms.
- Explain each issue and *why* it matters.
- Tell me when something is good. I want to know what to keep doing.

## Replica skills (product research, not code generation)

Goal: build something like Jobright, but better. I use the [replica skills](https://github.com/Jakeschincariol/replica-skill) to work out *what* to build. The code follows the roles above. Those rules take priority over anything a replica skill says to do.

Outputs go in `notes/replica/` so every later step can read them.

| Skill | Use it? | How |
|---|---|---|
| `/replica-recon` | ✅ Full | Map Jobright's screens, flows, features, and data model from public info. Output: `notes/replica/recon-map.md`, `features.csv` |
| `/replica-entrepreneur` | ✅ Full | Mine real user complaints about Jobright and turn them into JobBear's "better" features. Output: `notes/replica/opportunities.md` |
| `/replica-architect` | ✅ As a proposal | Suggest stack, schema, and API changes as a doc. **I** decide; then you build it per the roles above |
| `/replica-design` | ✅ Full | Design tokens and Tailwind theme (frontend presentation is allowed) |
| `/replica-brand` | ✅ Full | Keep JobBear's own name and identity. Nothing from Jobright's logo, copy, or content |
| `/replica-launch`, `/replica-deploy` | ✅ Full | Landing page, listing copy, deploy config (allowed categories) |
| `/replica-build` | ✅ Full | Components, layout and data wiring, one issue at a time |
| `/replica-backend` | ⚠️ Per issue | Only inside a Linear issue, through a reviewed PR. Never a bulk rewrite |
| `/replica-test` | ✅ Full | Test plans, test code and e2e specs for flows that exist |
| `/replica-diff` | ✅ Full | Parity scoring against the recon map, so I know what's still missing |

Scope guard: this is a 2–3 week project. A replica output can add features to the roadmap, but each feature has to fit the build order. Keep a "v2 / later" list instead of growing v1.

## Private notes

Business model and the post-v1 roadmap are in `CLAUDE.local.md` (gitignored, local only). Read it before suggesting pricing, hosting, email-intake or roadmap changes.

## Design: Impeccable, always on

The [Impeccable](https://github.com/pbakaus/impeccable) skill lives in `.claude/skills/impeccable/` (Apache 2.0, v4.13.20). Use it for **every** frontend change, however small:

- Before any UI edit, read `.claude/skills/impeccable/reference/craft-floor.md` and follow it. Mode for app screens is **Operate**; a future landing page is **Persuade**.
- The brand is a bear: **JobBear**. Keep the bear mark (`frontend/src/components/BearMark.tsx`), the birch/bark/honey tokens in `frontend/tailwind.config.ts`, and Bricolage Grotesque + Onest. Honey is the only accent.
- After a UI change, run `/impeccable audit <target>` (or `critique`), then double-check with ECC: the `ecc:react-reviewer` agent for a11y/React issues and `ecc:browser-qa` for the click-through at 375px and desktop.
- Impeccable only shapes **presentation**. Data hooks, API calls and form state follow the normal issue workflow above.
- The engine and its design hook are installed (`.impeccable/config.json`; the hook lives in the gitignored `.claude/settings.local.json`). It checks every UI edit and runs a deep pass at the end of each session: act on its findings. Manual run: `./.claude/skills/impeccable/scripts/impeccable detect --json frontend/src`.

## Project conventions

- Python 3.12, type hints everywhere, SQLAlchemy 2.0 `Mapped[]` style, Pydantic v2
- Sync SQLAlchemy (not async) to keep things simple while I learn
- Business logic lives in `services/`; routers stay thin
- Every status change writes a `status_events` row
- Run `ruff check`, `mypy`, and `pytest` before calling anything done
- Branch from `dev` and open pull requests into `dev`. `main` is production: only a release pull request from `dev`, or a `hotfix/*`, goes there
- Commit messages: `feat:`, `fix:`, `test:`, `chore:`, `docs:`
- No secrets in code; everything goes through `config.py` and `.env`
