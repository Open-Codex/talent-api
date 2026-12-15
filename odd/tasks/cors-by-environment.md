# CORS by environment (ROADMAP Paso 25, B-API-05)

Objective: allow the local frontend origin (`http://localhost:3000`) only outside production, while production keeps the existing allowlist, and document the `NODE_ENV=production` requirement on the VPS. No dependency, schema or API contract changes.
Branch: `fix/cors-by-environment`
Delivery: single work-unit commit on the feature branch; push and PR are a separate user decision.
Tests: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:e2e`.

## Specs

- S1: `resolveCorsOrigins(nodeEnv)` returns only `https://opencodex.app` and `https://cv.opencodex.app` when `nodeEnv === 'production'`, and adds `http://localhost:3000` and `http://127.0.0.1:3000` in every other environment (development, test, unset).
- S2: `configureApp` passes the resolved origins to `enableCors` keeping `methods` and `credentials: true` unchanged.
- S3: Tests cover the production branch (localhost excluded), the non-production branch (localhost and `127.0.0.1` preflight allowed with credentials), a rejected origin (no `Access-Control-Allow-Origin`), the production origins still allowed, and a full app configured with `NODE_ENV=production` rejecting localhost.
- S4: `.env.example` and `RUNBOOK.md` document that production must set `NODE_ENV=production`; the VPS `.env` change is a deploy prerequisite, not performed from this workspace (no remote authorization).
- S5: API docs (`README.md`, `ARCHITECTURE.md`, `AGENTS.md`) and workspace docs (`architecture.md`, `AGENTS.md`, `RUNBOOK.md`) reflect the new behavior and mark B-API-05 resolved.
- S6: Existing checks stay green: lint 0/0, typecheck, build (`dist/main.js`), unit suite and e2e suite; no dependencies added.

## Tasks

- T1 — Sync `dev`, branch `fix/cors-by-environment`, create this ODD document. Status: done.
- T2 — RED: unit test for `resolveCorsOrigins` and e2e CORS spec. Status: done (unit 4 failed; e2e 2 failed / 7 passed).
- T3 — Implement `resolveCorsOrigins` in `src/app.setup.ts` and wire it in `configureApp`. Status: done (unit 4/4; e2e 9/9).
- T4 — Update API and workspace docs plus deploy prerequisites. Status: done.
- T5 — Verification: lint, typecheck, build, unit, e2e, risk assessment, independent verifier. Status: done (local checks green; native review approved and authority burned on lineage `review-b4039c12ef7e2c93`; two non-blocking test advisories fixed in follow-up commit; independent verifier S1–S6 met).

## Log

### L1 — 2026-12-14 — User request

> Ataquemos @ROADMAP.md la parte Fase 1 — Bugs (en orden) Paso 25 B-API-05
> API
> CORS por entorno
> localhost permitido en desarrollo  , si tienes dudas o debo hacer algo mientras estes atacando el problema, hazmelo saber. Antes de continuar, explicame si es totalmente necesario y que podria suceder si lo implemento. Una vez que me expliques, te confirmare si lo atacamos implementadolo o no

### L2 — 2026-12-14 — Recommendation and authorization

Recommended environment gate on `NODE_ENV`: production keeps only the two production origins; any other value (including unset) adds `http://localhost:3000` and `http://127.0.0.1:3000`. Production must set `NODE_ENV=production` in the VPS `.env` before deploy because `pnpm start:dev` leaves it unset and PM2 does not set it today; this also activates the existing `db:seed` production guard.

> ya si, implementemoslo asi

### L3 — 2026-12-14 — Design decisions

- `resolveCorsOrigins` lives in `src/app.setup.ts` next to `configureApp`, exported for unit testing; it reads `process.env.NODE_ENV` by default so existing call sites stay unchanged.
- Non-production keeps the production origins too, so a future staging/preview environment does not lose them; `*.vercel.app` previews remain out of scope.
- E2E boots a second app with `NODE_ENV=production` to prove the wiring end to end, restoring `NODE_ENV` after `configureApp` applies the middleware.

### L4 — 2026-12-14 — Implementation

- `src/app.setup.ts`: added `resolveCorsOrigins(nodeEnv = process.env.NODE_ENV)`; production returns only the two production origins; any other environment adds `http://localhost:3000` and `http://127.0.0.1:3000`. `configureApp` passes the resolved list to `enableCors` with the existing methods and `credentials: true`.
- `src/app.setup.spec.ts`: 4 unit tests (production excludes localhost; development, test and undefined include it).
- `test/cors.e2e-spec.ts`: 9 tests across a test-env app and a production-env app (local and production origins allowed outside production with credentials, unknown origin rejected, localhost/127 rejected in production, production origins allowed in production).
- Docs updated: `talent-api/README.md`, `ARCHITECTURE.md`, `AGENTS.md`, `.env.example`; workspace `architecture.md`, `AGENTS.md`, `RUNBOOK.md` (deploy prerequisite and post-deploy curl check).

### L5 — 2026-12-14 — Local verification evidence

- RED: focused unit run failed 4/4 with `resolveCorsOrigins is not a function`; focused e2e run failed 2/9 (localhost and `127.0.0.1` received no `Access-Control-Allow-Origin`).
- GREEN: focused unit 4/4; focused e2e 9/9.
- Full suite: `pnpm lint` 0 errors / 0 warnings; `pnpm typecheck` clean; `pnpm build` emitted `dist/main.js`; `pnpm test` 11 suites / 45 passed + 2 todo; `pnpm test:e2e` 3 suites / 28 passed.
- No VPS change was executed: `NODE_ENV=production` on the VPS `.env` is documented as a deploy prerequisite in `RUNBOOK.md`.

### L6 — 2026-12-14 — Native review and follow-up

- Assess over `db1cfd0..c96f64f` escalated to high by item 2 (security) and entered native review with lenses `review-risk` + `review-reliability`, lineage `review-b4039c12ef7e2c93`; medium tier, approved and authority burned via exact acknowledgement.
- Non-blocking advisories applied in a follow-up commit: the unit test now truly exercises unset `NODE_ENV` (stubbing `process.env.NODE_ENV` instead of hitting the default-parameter path), the e2e spec restores `NODE_ENV` around both app boots and guards `afterAll` against a partial `beforeAll`, and preflight assertions now pin `Access-Control-Allow-Methods`.
- Residual WARNING R1-CORS-ENV-FAILOPEN is the documented deploy prerequisite: `NODE_ENV=production` must exist in the VPS `.env` before deploying this change.
- Re-ran full checks after the advisory fixes: lint 0/0, typecheck, build, unit 11 suites / 45 passed + 2 todo, e2e 3 suites / 28 passed.

### L7 — 2026-12-14 — Independent verification

- Independent verifier returned **S1–S6 met** with its own probes on compiled `dist/app.setup.js` and a real server (production rejects localhost/127 without `Access-Control-Allow-Origin`; development/test/unset echo local origins with credentials; unknown origins rejected; baseline header parity for production origin and unknown origin). It reproduced RED on the baseline copy and observed GREEN on the change copy, and confirmed `pnpm lint`, `typecheck`, `build`, unit 11/45+2 and e2e 3/28 in a scratch copy.
- Residual WARNING confirmed: `NODE_ENV=production` on the VPS `.env` is a deploy prerequisite (documented in `RUNBOOK.md` and `.env.example`); the env-file probe confirmed `ConfigModule` loads `NODE_ENV=production` from `.env` before `configureApp` and explicit process env overrides it.
- Follow-up commit (test and doc fixes) assessed against `c96f64f`: risk `medium`, `under_budget` (no review due).
