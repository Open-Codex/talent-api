# API CI (ROADMAP Paso 13)

Objective: add a GitHub Actions workflow that proves every pull request keeps lint, typecheck, build, unit tests, e2e and the generated OpenAPI contract green, against a disposable PostgreSQL 18 service container, and publishes the OpenAPI document as an artifact. No API runtime behavior changes.
Branch: `ci/api`
Delivery: work-unit commits on the feature branch; push and PR are a separate user decision.
Tests: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:e2e`, `pnpm openapi:export`.

## Specs

- S1: `.github/workflows/ci.yml` runs on `pull_request` and on pushes to `dev` and `main`.
- S2: The job uses Node 24 and pnpm with dependency caching.
- S3: The job runs a PostgreSQL service container on the same major as production (PostgreSQL 18).
- S4: The job runs `pnpm install --frozen-lockfile`, `pnpm prisma:generate`, `pnpm prisma:deploy`, `pnpm lint`, `pnpm build`, `pnpm test` and `pnpm test:e2e`.
- S5: The job uses only test values: a disposable `DATABASE_URL`, a `TEST_DATABASE_URL` for the e2e harness and a dummy `JWT_SECRET_KEY`. No production secret is referenced.
- S6: The workflow uploads the generated `openapi.json` as a build artifact.
- S7: The workflow is verified on a pull request: CI must run green there.
- S8: CI fails when lint, typecheck, build, unit tests or e2e tests fail.
- S9: The exported `openapi.json` comes from the compiled `dist/` output, where the Swagger CLI plugin runs, and the export fails if the document contains `passwordHash` (Step 12 follow-up).
- S10: No dependency, runtime, contract or deploy behavior changes.

## Tasks

- T1 — Sync, branch `ci/api`, ODD document. Status: done.
- T2 — Workflow `.github/workflows/ci.yml` (S1–S5, S8). Status: done.
- T3 — OpenAPI export script from `dist/`, artifact upload and `passwordHash` guard (S6, S9). Status: done.
- T4 — Local verification: install frozen, generate, deploy on a fresh database, lint, typecheck, build, unit, e2e and export (S4, S8, S9). Status: done.
- T5 — Push branch and open the test PR; confirm green CI on GitHub (S7). Status: done (run 49020553931 on PR #72, all steps green).

## Log

### L1 — 2026-12-12 — User request

> Ataquemos @ROADMAP.md la parte Paso 13 — API: CI, si tienes dudas o debo hacer algo mientras estes atacando el problema, hazmelo saber. Antes de continuar, explicame si es totalmente necesario y que podria suceder si lo implemento. Una vez que me expliques, te confirmare si lo atacamos implementadolo o no

### L2 — 2026-12-12 — User authorization

> si, ataquemoslo implementandolo

### L3 — 2026-12-12 — Design decisions

- The e2e harness refuses to run when `DATABASE_URL` and `TEST_DATABASE_URL` normalize to the same database. CI therefore runs one PostgreSQL service container with two databases: `opencodex_ci` (workflow `DATABASE_URL`, used by the standalone `prisma:deploy`) and `opencodex_test` (created by a step, used by the e2e global setup). This exercises the guard instead of weakening it.
- The workflow adds `pnpm typecheck` after lint: `nest build` checks only `tsconfig.build.json`, which excludes tests, while `typecheck` covers the whole project. It is the same command already required by the repository instructions.
- The OpenAPI artifact is exported from the compiled `dist/` output on purpose: the Swagger CLI plugin only runs during `nest build`, so this is the only artifact that reflects what production serves. The export fails on `passwordHash`, the Step 12 follow-up.
- Public repository: GitHub-hosted standard runners are free. No production secret, deploy or write permission is used; the workflow declares `contents: read`.

### L4 — 2026-12-12 — Implementation

- `.github/workflows/ci.yml`: `pull_request` plus pushes to `dev`/`main`, concurrency cancel-in-progress, `postgres:18-alpine` service with health check, Node 24, pnpm from `packageManager`, cache, frozen install, generate, fresh-database deploy, lint, typecheck, build, unit tests, e2e, OpenAPI export and artifact upload (`actions/upload-artifact@v4`).
- `scripts/export-openapi.js`: boots the compiled `AppModule` through `@nestjs/testing` with `PrismaService` overridden (no database needed), applies `configureApp` for the real prefix/pipes, writes `openapi.json` and refuses to export when the document contains `passwordHash`.
- `package.json`: new `openapi:export` script. `.gitignore`: ignores the generated `openapi.json`. `AGENTS.md`: replaces the stale "There is no CI yet" note.

### L5 — 2026-12-12 — Local verification evidence

- `actionlint -verbose .github/workflows/ci.yml`: 0 parse errors, 0 rule errors.
- `pnpm install --frozen-lockfile`: lockfile unchanged; `pnpm prisma:generate` succeeded.
- Fresh-database deploy mirrored the workflow wiring: disposable PostgreSQL 18 container, second database created with the exact `docker exec ... psql` command from the workflow, `prisma:deploy` against the empty `opencodex_ci` applied `0_init` and `20261211130000_drop_uuidv7_defaults`.
- `pnpm lint` 0 errors / 0 warnings; `pnpm typecheck` clean; `pnpm build` emitted `dist/main.js`, `dist/app.setup.js` and `dist/prisma/prisma.service.js`.
- `pnpm openapi:export`: 14 paths, 20 operations, 22 component schemas, no `passwordHash`.
- `pnpm test`: 9 suites / 34 passed + 2 todo.
- `pnpm test:e2e` with the CI environment (`DATABASE_URL` on `opencodex_ci`, `TEST_DATABASE_URL` on `opencodex_test`, dummy `JWT_SECRET_KEY`): 5/5 in 15.9 s, migrations and seed inside the suite.
- Pending: the GitHub run on a pull request (S7/T5), which needs the branch pushed and the PR opened.

### L6 — 2026-12-12 — Native review outcome

- Assessment: `high` risk, `review_due: true`, escalated item 5 (delivery or environment) plus the workflow's `process_boundary` and `shell_source` signals.
- Consent was relayed losslessly and the user chose "Review this change" (`granted`).
- Lineage `review-95db908a4d347175`, lenses `review-risk` + `review-reliability`; final state `approved`, authority burned.
- `review-risk`: no findings.
- `review-reliability`: R3-001 blocker (CI does not reject a committed `.only` in unit tests) was refuted by the provider refuter (proof_refs: `probe unavailable on opencode`). R3-002 warning (the `passwordHash` export guard has no automated assertion) and R3-003 suggestion (the export command can consume a stale `dist/` if run alone) remain non-blocking advisories; the approved envelope classifies them as separate later work. The workflow already orders build before export.
- Native signoff is informational; delivery remains a user decision.

### L7 — 2026-12-12 — Independent verification

- Verdicts per spec: S1-S6 and S8-S10 met; S7 unverified because no GitHub run exists yet.
- Probes: `actionlint` 0 parse/0 rule errors; fresh-database deploy on the same PostgreSQL 18 image; the full local pipeline in CI order; removing `dist/` makes the export fail with `MODULE_NOT_FOUND`; injecting `passwordHash` into the compiled document makes the export exit 1 with the expected message; workflow commands, env values, triggers and artifact match the specs; `git diff --name-status ee41dbe..b2a148b` stays inside the six expected paths and the lockfile hash is unchanged.
- No blockers. Scratch `/tmp/opencode/verify-ci-api.uMp4hR` removed by the parent.
- Notes: the verifier's scratch store was empty, so its first install used the network (a disclosed deviation from its no-network rule); pre-existing `AGENTS.md` inaccuracies (the Swagger CLI plugin note and the 8 suites/25 tests count) predate this step and belong to Step 18; `pnpm openapi:export` needs `JWT_SECRET_KEY` (the workflow supplies the dummy, locally `.env` has it).
- A static workflow regression test was offered (`src/ci-workflow.spec.ts`, 8 assertions) but not adopted, to keep the approved candidate frozen; recorded as an optional follow-up.

### L8 — 2026-12-12 — GitHub run

- Issue #71 and PR #72 (base `dev`) created from the branch.
- Workflow run `49020553931` on PR #72: all steps green in 1m 5s, including the fresh-database deploy, the e2e suite and the OpenAPI artifact upload. S7 and the Step 13 acceptance are met.
- Only annotation: Node.js 20 deprecation for `actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4` and `pnpm/action-setup@v4` (GitHub now forces them onto Node 24). Non-blocking; a major-version bump is a separate maintenance task.
- Merge to `dev` and promotion to `main` remain user decisions; the ROADMAP execution note is recorded after both land.
