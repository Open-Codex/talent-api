# GitHub OAuth link race (Paso 46 follow-up)

Objective: close the check-then-act race in `linkAccount` so concurrent callbacks for the same developer with different GitHub accounts cannot silently overwrite each other. No migration, dependency or API contract change.
Branch: `fix/github-link-race` (API).
Delivery: local commit(s) on the API branch; push/PR/merge are the user's decision. Tests: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:e2e`, `pnpm openapi:export`.

## Specs

- S1: `GithubOAuthService.linkAccount` performs the developer-side check and write on `githubId` atomically: linking while unlinked (`githubId` null) or relinking the same GitHub account succeeds; if another GitHub account won the race first, the losing call throws `ConflictException` mapped to the `already_linked` redirect and never overwrites the winner's link or tokens. The winning row is internally consistent (githubId, username and encrypted tokens from the same callback).
- S2: Existing conflict behavior stays intact: a GitHub account already owned by another developer still fails with `ConflictException` mapped to `github_taken` (including a concurrent unique-constraint violation), and a missing developer still throws `NotFoundException`. No change to normal single-request behavior, state/nonce handling, token encryption or redirects, and no frontend change is required.
- S3: Tests cover the conditional write predicate, the post-write conflict (`count === 0`) and the missing-developer path deterministically, plus an e2e regression where two link flows for the same developer with different GitHub identities cannot both end linked. Existing link/login/unlink behavior stays unchanged; lint 0/0, typecheck, build, unit, e2e and `openapi:export` stay green; API and workspace docs updated.

## Tasks

- T1 — Sync API `dev`, branch `fix/github-link-race`, create this ODD document and Engram mirror. Status: done.
- T2 — RED: update/add unit tests for the atomic conditional write and post-write conflict. Status: done — focused unit run failed 5 tests / passed 32 before the implementation (old unconditional `update`, missing race-loser/NotFound/P2002 paths); the new e2e race test fails on the baseline with both callbacks redirecting `github=linked`.
- T3 — GREEN: implement the conditional `updateMany` guard in `linkAccount` and make the tests pass. Status: done — focused unit 37/37, full unit 19 suites / 155 passed + 1 todo, focused and full e2e 7 suites / 83 passed, lint 0/0, typecheck, build, `openapi:export` unchanged.
- T4 — Checks, docs, assess/verification, commit. Status: done — independent verifier S1–S3 met; native review approved and acknowledged; docs/task record updated; local commits only (push/PR/merge pending user decision).

## Log

### L1 — 2026-12-31 — User confirmation (verbatim)

> si atacalo y hazlo con tus recomendaciones

### L2 — 2026-12-31 — Implementation and verification evidence

- Implementation: `GithubOAuthService.linkAccount` now performs the developer-side write with `prisma.developer.updateMany({ where: { id: userId, OR: [{ githubId: null }, { githubId }] }, data })`. When `count === 0` it re-reads the developer: missing → `NotFoundException`; otherwise `ConflictException('A different GitHub account is already linked to this developer')`, which `handleLinkCallback` maps to the existing `already_linked` redirect. The `P2002` catch stays for the same-`githubId` race across developers (`github_taken`). Prechecks kept for early and precise errors; normal first-link, idempotent relink and cross-developer conflicts behave the same. No migration, dependency, contract or frontend change.
- Tests: `github-oauth.service.spec.ts` now asserts the conditional `where` predicate, `count === 0` race-loser conflict, disappeared-developer `NotFoundException`, `P2002` → `github_taken`, and no unconditional `developer.update` call; `test/github-oauth.e2e-spec.ts` adds a real-PostgreSQL race test (two link flows for the same developer with different mock GitHub identities, a `SELECT ... FOR UPDATE` lock barrier, both `UPDATE`s queued in `pg_stat_activity`, then one `linked` redirect and one `already_linked` redirect, with the stored `githubId`/username/tokens matching the winner).
- Evidence: focused unit RED 5 failed / 32 passed; focused unit GREEN 37/37; baseline e2e race test fails with both callbacks `github=linked`; fixed e2e race test passes. Full: `pnpm lint` 0/0, `pnpm typecheck`, `pnpm build` (`dist/main.js`), `pnpm test --runInBand` 19 suites / 155 passed + 1 todo, `pnpm test:e2e --runInBand` 7 suites / 83 tests (with exported test GitHub env values), `pnpm openapi:export` no diff. Docs updated: API `README`, `ARCHITECTURE`, `AGENTS`; workspace `architecture.md`, `AGENTS.md`, `ROADMAP.md`.

### L3 — 2026-12-31 — Independent verification and durable probes

- Independent verifier: S1–S3 met, no blockers. Probes against baseline reproduced the old unconditional `update` (`where: { id }`) and the race where both callbacks redirect `github=linked`; on the change, one callback wins and the row/tokens stay consistent, cross-developer same-account races map to `github_taken`, rejected writes leave rows untouched, and link/login/unlink/public-serialization parity holds. Advisory only: workspace `ROADMAP.md` was not yet updated at verification time (resolved in the docs step).
- Durable probes added from the verifier: `src/modules/auth/github/github-link-race.spec.ts` (9 tests) and `test/github-link-race.e2e-spec.ts` (6 tests against real PostgreSQL, including the same-account two-developer race, real P2002 collision, replay rejection and missing developer).
- Counts after probes: `pnpm test` 20 suites / 164 passed + 1 todo; `pnpm test:e2e` 8 suites / 89 tests; focused link specs 46 unit and 6 e2e passed; `pnpm lint`, `pnpm typecheck` and `pnpm openapi:export` unchanged. Docs updated to the new counts.

### L4 — 2026-12-31 — Native review approved and acknowledged

- Candidate: commits `65eb018` + `1885a1c` on `fix/github-link-race`, base `dev` (`040c812`), target `sha256:0f4382d60be1902fd71147d16ee5a6f390fc1768552c10482d1fc7ec24ef5e8e`, candidate tree `15e034f98d3a15c82ce2c3e7df20d43ea996c3cb`.
- Review lineage `review-1e8b62c79d215e63`, lenses `review-risk`, `review-resilience`, `review-readability`, `review-reliability`; consent granted by the user through the native question.
- Final state `approved`; exact `review.acknowledge-approved` returned `gentle-ai.review-acknowledged/v1` with `authority: burned` (revision `sha256:f6788078033cae890dcf8f449c25d1e7e91e53bd24320745685e2d732fe860b4`).
- Non-blocking advisories (no correction requested): `R4-1` zero-count classification re-reads only `id`, so a concurrent unlink between the failed conditional write and the re-read still redirects `already_linked`; `R2-E2E-RACE-HELPER-DUP` duplicated PostgreSQL wait helper/race test between `test/github-oauth.e2e-spec.ts` and `test/github-link-race.e2e-spec.ts`; `R2-UNIT-RACE-SPEC-DUP` overlap between `github-link-race.spec.ts` and `github-oauth.service.spec.ts` (only raw non-unique error propagation is new); `R2-E2E-MEGA-TEST` 193-line multi-flow parity test; `R3-1` database-wide `developer.count()` assertion in the missing-developer e2e; `R3-2` pg_stat_activity wait counter not scoped to the test's own connections; `R3-3` overall duplicated e2e coverage. Docs/status updates after the burn do not change the reviewed source; workspace `ROADMAP.md` checkbox and execution note updated.
