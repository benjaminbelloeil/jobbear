<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/headers/contributing-dark.svg"><img src="docs/brand/readme/headers/contributing-light.svg" alt="Contributing to JobBear" width="100%"></picture></p>

<p align="center">
  <a href="README.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/nav/home-dark.svg"><img src="docs/brand/readme/nav/home-light.svg" alt="Home" height="38"></picture></a>
  <a href="docs/README.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/nav/docs-dark.svg"><img src="docs/brand/readme/nav/docs-light.svg" alt="Docs" height="38"></picture></a>
  <a href="docs/self-hosting.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/nav/self-hosting-dark.svg"><img src="docs/brand/readme/nav/self-hosting-light.svg" alt="Self-hosting" height="38"></picture></a>
  <a href="docs/deploying.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/nav/deploying-dark.svg"><img src="docs/brand/readme/nav/deploying-light.svg" alt="Deploying" height="38"></picture></a>
  <a href="docs/development.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/nav/development-dark.svg"><img src="docs/brand/readme/nav/development-light.svg" alt="Development" height="38"></picture></a>
  <a href="docs/backend-map.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/nav/backend-map-dark.svg"><img src="docs/brand/readme/nav/backend-map-light.svg" alt="Backend map" height="38"></picture></a>
  <a href="docs/brand/README.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/nav/brand-dark.svg"><img src="docs/brand/readme/nav/brand-light.svg" alt="Brand kit" height="38"></picture></a>
</p>

Thanks for your interest! JobBear is an open-source job application tracker, and
contributions to every part of it are welcome. For backend work, agree on the approach in an
issue before you write the code.

## What's welcome

| Area | Contributions |
|---|---|
| Bugs | Issues with clear steps to reproduce, always welcome |
| Frontend presentation | Components, styling, accessibility, responsive fixes (`frontend/src/components`, `frontend/src/pages`) |
| Docs | README, guides in `docs/`, typos, diagrams |
| Tooling / CI | GitHub Actions, Docker, lint config |
| Backend | Models, endpoints, services, integrations and migrations, with their tests. **Comment on the issue first** (see below) |

## Before you start on the backend

1. Find the issue, or open one that describes the problem.
2. Comment with a short plan: what you would change, and any new table, setting or dependency.
3. Wait for the maintainer to agree, then open the pull request.

This is so nobody spends a weekend on something that doesn't fit. Backend pull requests without an
agreed issue may be closed, however good the code is. Small fixes, such as a typo or a clear
bug with a test, don't need a plan.

New here? Start with a
[good first issue](https://github.com/benjaminbelloeil/jobbear/labels/good%20first%20issue).

## Getting set up

[docs/development.md](docs/development.md) covers the architecture, running JobBear locally
(including frontend-only on sample data) and the checks to run before a pull request. CI runs
the same checks on every pull request.

## Branches and releases

| Branch | What it is | How code gets in |
|---|---|---|
| `dev` | Where finished work comes together. The default branch | A pull request from your branch, with CI passing |
| `main` | Production. Every commit is deployed to jobbear.org | A release pull request from `dev`, or an urgent `hotfix/*` |

1. Branch from `dev` (or fork the repository) and open your pull request into `dev`.
2. CI has to pass and every review comment has to be resolved. The maintainer reviews and merges.
3. To release, the maintainer opens a pull request from `dev` into `main` and merges it with a
   **merge commit**. A squash would give the two branches different histories.
4. For an urgent production bug, the maintainer branches `hotfix/<topic>` from `main`, opens the
   pull request into `main`, then opens one from `main` into `dev` so the fix isn't lost.

GitHub enforces this: nobody, the maintainer included, can push to `dev` or `main` directly,
force-push them or delete them.

## Conventions

- **Branches:** `feat/<topic>`, `fix/<topic>`, `docs/<topic>`, `chore/<topic>`. Always start from `dev`.
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/) with an optional scope:
  `feat(frontend): …`, `fix(backend): …`, `docs: …`, `chore: …`, `test: …`. One logical change per commit.
- **Pull requests:** small and focused, filled-in template, linked issue (`Closes #12`).
- **Design:** UI changes follow the [brand kit](docs/brand/README.md) (birch, bark, honey;
  Bricolage Grotesque + Onest; the bear in SVG and PNG) and the
  [Impeccable](.claude/skills/impeccable) craft rules. Respect
  `prefers-reduced-motion`, keep text contrast at WCAG AA, and test at 375px wide.
- **Secrets:** never commit API keys, OAuth client secrets or tokens. Everything goes through `.env`.

## License

By contributing, you agree that your contributions are licensed under the
[GNU AGPL-3.0](LICENSE), the same license as the project.

## Contributor License Agreement (CLA)

JobBear is free to self-host under AGPL-3.0, and the maintainer may also run a paid hosted
version or offer the code under other terms. To keep that possible, every pull request needs
this agreement. Tick the CLA box in the pull request template to accept it.

You keep the copyright to your contribution. This is a license grant, not a transfer.

1. **Definitions.** "You" means the person or legal entity submitting a contribution.
   "Contribution" means any code, documentation or other material you submit to this
   repository. "Maintainer" means Benjamin Belloeil, the copyright holder of JobBear, and any
   successor that takes over the project.
2. **Copyright license.** You grant the Maintainer, and anyone who receives software from the
   Maintainer, a perpetual, worldwide, non-exclusive, royalty-free, irrevocable license to
   use, copy, modify, publish, distribute, sublicense and relicense your Contribution, under
   AGPL-3.0 or under any other license, including proprietary and commercial licenses.
3. **Patent license.** You grant the same parties a perpetual, worldwide, non-exclusive,
   royalty-free, irrevocable patent license for any patent claims you can license that your
   Contribution, alone or combined with JobBear, would infringe.
4. **Your Contribution stays open.** The public repository remains AGPL-3.0. This agreement
   does not stop you from using your own Contribution in any way you like.
5. **You have the right to submit it.** The Contribution is your original work, or you have
   permission to submit it under these terms. If your employer has rights to work you create,
   you have their permission or they have waived those rights. You will say so in the pull
   request if any part comes from someone else, along with its license.
6. **No warranty.** You provide your Contribution "as is", without warranties of any kind.

If you can't accept these terms, open an issue instead: ideas, bug reports and reviews are
just as welcome.

---

<p align="center">
  <a href="docs/development.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/readme/buttons/next-development-dark.svg"><img src="docs/brand/readme/buttons/next-development-light.svg" alt="Next: Development" height="64"></picture></a>
</p>
