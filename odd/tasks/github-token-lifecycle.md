# GitHub OAuth token lifecycle (Paso 46 follow-up)

Objective: keep the stored GitHub OAuth tokens fresh after login and refresh, and handle revocation safely before Steps 47/48 consume them. Tokens stay encrypted and hidden; no new scopes, migration, or dependencies.
Branch: `fix/github-token-lifecycle` (API).
Delivery: local commit(s) on the API branch; push/PR/merge are the user's decision.
Tests: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:e2e`, `pnpm openapi:export`.

## Specs

- S1: Every successful GitHub login callback for a linked developer persists the freshly exchanged token set encrypted (access token, refresh token when returned, expiry when returned) together with the GitHub username, so logging in again renews stored credentials without unlinking. No OAuth scopes are requested; tokens never appear in responses, Swagger or logs.
- S2: Before the stored token is used, an access token whose `githubTokenExpiresAt` is within one minute (or already past) is refreshed with GitHub's `grant_type=refresh_token` flow and the rotated access token, refresh token and expiry are persisted encrypted. Non-expiring tokens (no expiry) are used directly. An expired token without a refresh token clears the stored token fields and requires reauthorization.
- S3: Refresh failures distinguish revocation from transient/config failures: only GitHub's `bad_refresh_token` (or an expired token without refresh token) clears the stored token fields and raises a typed reauthorization-required error; network/HTTP/config failures propagate without clearing. Refresh calls are coalesced per developer and writes are conditional so concurrent requests cannot overwrite or clear a newer rotated token.
- S4: A 401 from a GitHub API call made through `withGithubAccessToken` triggers one forced refresh (or uses a newer token already stored) and one retry. If the retry is still 401 or no refresh token exists, only the failing stored token fields are cleared while `githubId`, `githubUsername` and `githubLinkedAt` stay (GitHub login keeps working); a typed reauthorization-required error is thrown. Non-401 errors propagate untouched. `GithubApiClient` throws typed `GithubUnauthorizedError` on 401 and `GithubTokenRefreshError` (with `githubError`) when refresh is rejected.
- S5: Tests cover the GitHub token client (refresh request, rejected refresh, 401 typing), service login token persistence, proactive refresh/rotation, invalidation, transient failures, 401 retry/reauth, concurrent coalescing and rotation race, plus e2e login token refresh and refresh/invalidation against real Prisma with a mocked GitHub provider. Existing link/login/unlink behavior stays unchanged; lint 0/0, typecheck, build, unit, e2e and `openapi:export` stay green; API docs updated.

## Tasks

- T1 — Sync API `dev`, branch `fix/github-token-lifecycle`, this ODD document and Engram mirror. Status: done.
- T2 — RED: add/update unit and e2e tests for login token persistence, refresh/rotation/revocation and 401 handling. Status: done — focused unit run failed 18 tests / passed 24 before implementation (missing `refreshAccessToken`, typed errors, token persistence, `getValidAccessToken`/`withGithubAccessToken`; verifier baseline reproduction 19 failed / 24 passed).
- T3 — GREEN: implement token update helper, refresh + typed errors + coalescing/conditional writes, `withGithubAccessToken`, and tests pass. Status: done — implementation commit `0e205b2`; focused unit 42/42, full unit 18 suites / 143 passed + 1 todo, focused/full e2e 14/14 and 7 suites / 82 passed, lint 0/0, typecheck, build, openapi export.
- T4 — Checks, docs, assess/verification, commit. Status: done — independent verifier S1–S5 met without blockers; 9 durable probes added as `src/modules/auth/github/github-token-lifecycle.spec.ts` (19 suites / 152 passed + 1 todo). Native review `review-967f8bef2a4616ad` approved for `review-risk`, `review-resilience` and `review-reliability` and authority burned; advisories non-blocking recorded in L3. Pending user push/PR/merge/deploy.

## Log

### L1 — 2026-12-30 — User confirmation

> ataquemoslo, ademas en las opcional features del mi oauth, me sale Token expiration
> Access tokens will expire after 8 hours. A refresh token will be provided which can be used to request an updated access token. Existing tokens are not affected.  y al lado un boton que dice opt-out, creo que ya esta activo

Decision: implement the token-lifecycle follow-up now. The GitHub OAuth App has token expiration active (8 h access token, refresh token provided).

### L2 — 2026-12-30 — Implementation and independent verification

- Commit `0e205b2` (`fix(auth): persist and refresh GitHub OAuth tokens`) on `fix/github-token-lifecycle` from baseline `decd0ae`.
- Implementation: login callback persists fresh encrypted access/refresh/expiry; `GitHubApiClient.refreshAccessToken` uses `grant_type=refresh_token`; `GitHubOAuthService.getValidAccessToken` refreshes within 60 s of expiry with coalescing and conditional update; `withGithubAccessToken` retries a 401 once and clears only token fields + `GithubReauthorizationRequiredError` on persistent 401/revocation; `GithubUnauthorizedError`/`GithubTokenRefreshError` typed errors.
- Checks before probes: lint 0/0, typecheck, build, unit 18 suites / 143 passed + 1 todo, focused e2e 14/14, full e2e 7 suites / 82 passed, `pnpm openapi:export` unchanged. E2E run required exporting test GitHub env values because local `.env` has real values and `@nestjs/config` skips `.env` keys already present in `process.env`.
- Independent verifier: S1–S5 met, no blockers. Advisories: (1) login `developer.update({ where: { id } })` lacks a `githubId` guard, so a concurrent unlink/relink between `findUnique` and `update` could write tokens onto a mismatched account (pre-existing race for username, widened by token write; follow-up); (2) task doc statuses (fixed in this entry); (3) root docs modified by parent.
- Verifier durable probes added as `src/modules/auth/github/github-token-lifecycle.spec.ts` (9 tests covering 60 s boundary, non-`bad_refresh_token`/config errors, per-developer coalescing, newer-token reuse, retry non-401, missing link/tokens, null optional fields, DB-failure redirect, log redaction). Full unit after adding: 19 suites / 152 passed + 1 todo.

### L3 — 2026-12-30 — Native review approved and acknowledged

- Review lineage `review-967f8bef2a4616ad`, target `sha256:6509f4a5e9b6d8b7aabb16190f8ca2816847fc1cf484b69804c20ff2b5d5eb80`, lenses `review-risk`, `review-resilience`, `review-reliability`, consent granted by the user through the native question.
- Final state `approved`; exact `review.acknowledge-approved` returned `gentle-ai.review-acknowledged/v1` with `authority: burned` (revision `sha256:5607c7050fb8c1973af8f7a97a9afcd558eeb3bc5a202cf8afb052e9bc901afc`).
- Non-blocking advisories (no correction requested; follow-ups): `R1-login-token-update-race` / `R4-2` / `R3-A` login token write by id lacks a `githubId` guard against concurrent unlink/relink (pre-existing race widened to tokens; task doc previously logged it); `R4-1` ambiguous refresh rotation after a timeout/failed write can later clear tokens when GitHub returns `bad_refresh_token` for the consumed token; `R4-3` a still-valid token within the 60 s margin propagates transient refresh errors instead of using the remaining validity; `R3-B` add a unit test for the post-401 missing/unlinked guard in `withGithubAccessToken`.
- Candidate tree frozen for review: commits `0e205b2` + `28d6d86`; docs/status-only updates after the burn do not change reviewed code.
