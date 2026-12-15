# Contributing to talent-api

REST API for OpenCodex Talent Hub: NestJS 11, Prisma 7 and PostgreSQL (Neon).
This document is the public workflow; the execution plan for both repositories lives
in the workspace `ROADMAP.md`.

## Before you start

- Every change starts as a GitHub issue, using the bug or feature template.
- One repository per pull request. Contract changes land here first, then in `opencodex`.
- Do not add dependencies or move lockfiles inside an unrelated pull request; pnpm is
  the only package manager and `pnpm-lock.yaml` is the only tracked lockfile.

## Workflow

1. Fetch and fast-forward the integration branch before branching:
   ```bash
   git checkout dev
   git fetch origin
   git merge --ff-only origin/dev
   ```
2. Create a branch: `feat/...`, `fix/...`, `test/...`, `chore/...` or `docs/...`.
   Repository-wide files that GitHub reads only from the default branch (issue and pull
   request templates) target `main`.
3. Commit with [Conventional Commits](https://www.conventionalcommits.org/), for example
   `fix(auth): reject expired tokens`.
4. Open a pull request that links the issue with `Closes #N`.
5. CI must be green before merge.

Titles, descriptions and commit messages are in English, with no AI attribution.

## Branch protection and contribution flow

`main` and `dev` are protected on GitHub.

- `main` is the production branch. Changes reach it only through a pull request
  with a green CI; direct pushes, force pushes and branch deletion are blocked,
  including for administrators.
- `dev` is the integration branch. Pull requests into `dev` require a green CI,
  but maintainers may push directly to it for fast iteration. Force pushes and
  branch deletion are blocked.
- No approval is required: maintainers merge their own pull requests.

### Maintainer flow

1. Branch from `dev`, commit, and open a pull request against `dev`.
2. Wait for the `Lint, build, unit tests and e2e` check to pass.
3. Merge the pull request with a merge commit and delete the feature branch.
4. Promote to production with a pull request from `dev` to `main`. Wait for CI,
   merge with a merge commit, and do not delete `dev`.
5. Merge `main` back into `dev` with a pull request (no file changes, only the
   commit history) so `dev` keeps `main`'s history.

### External contributions

Issues are open to everyone. To contribute code without write access:

1. Fork the repository and create a branch in your fork.
2. Open a pull request against `dev` that links the issue with `Closes #N`.
3. CI runs on the pull request. The first contribution from a new contributor
   needs a maintainer to approve the workflow run.
4. A maintainer reviews and merges the pull request. External contributors
   cannot push to `main` or `dev`, and cannot merge pull requests; they can
   rewrite their own fork.

If the CI job name changes, update the required status check in the branch
protection settings; otherwise pull requests wait for a check that no longer
exists.

## Pull requests

- Keep them review-sized: around ≤ 400 changed lines. Split larger work into stacked
  pull requests.
- Tests and documentation travel with the behavior.
- Report exactly which commands you ran and their result. Do not claim checks you did
  not run.

## Verification

Run the same commands CI runs:

```bash
pnpm install --frozen-lockfile
pnpm prisma:generate
pnpm lint
pnpm typecheck
pnpm build
pnpm test
pnpm test:e2e
```

The e2e suite needs an isolated database. Start the disposable PostgreSQL container and
keep `TEST_DATABASE_URL` in `.env` (it must differ from `DATABASE_URL`):

```bash
pnpm test:e2e:db:up
pnpm test:e2e
pnpm test:e2e:db:down
```

`pnpm test` is green with 11 suites, 47 passing tests and 2 `it.todo`; the todos track
known debt, not failures. If you change the schema, add the migration and run
`pnpm prisma:deploy` against a database you can reset; never use `prisma db push`
against shared data.

## Code of conduct

See `CODE_OF_CONDUCT.md`.
