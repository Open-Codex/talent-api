# Contributing to talent-api

REST API for OpenCodex Talent Hub: NestJS 11, Prisma 7 and PostgreSQL (Neon).
This document is the public workflow; the execution plan for both repositories lives
in the workspace `ROADMAP.md`.

## Before you start

- Every change starts as a GitHub issue, using the bug or feature template.
- One repository per pull request. Contract changes land here first, then in `opencodex`.
- Do not add dependencies or move lockfiles inside an unrelated pull request; the pnpm
  consolidation is tracked in ROADMAP Fase 0 (R-T01).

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

## Pull requests

- Keep them review-sized: around ≤ 400 changed lines. Split larger work into stacked
  pull requests.
- Tests and documentation travel with the behavior.
- Report exactly which commands you ran and their result. Do not claim checks you did
  not run.

## Verification

```bash
pnpm build
pnpm lint
pnpm test
```

`pnpm test` currently has known module-resolution failures, tracked in ROADMAP Fase 0;
do not report a green suite until that baseline lands. `pnpm start:prod` is broken until
ROADMAP R-T05; use `node dist/src/main.js` for production checks.

## Code of conduct

See `CODE_OF_CONDUCT.md`.
