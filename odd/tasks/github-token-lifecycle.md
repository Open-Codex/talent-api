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
- T2 — RED: add/update unit and e2e tests for login token persistence, refresh/rotation/revocation and 401 handling. Status: pending.
- T3 — GREEN: implement token update helper, refresh + typed errors + coalescing/conditional writes, `withGithubAccessToken`, and tests pass. Status: pending.
- T4 — Checks, docs, assess/verification, commit. Status: pending.

## Log

### L1 — 2026-12-30 — User confirmation

> ataquemoslo, ademas en las opcional features del mi oauth, me sale Token expiration
> Access tokens will expire after 8 hours. A refresh token will be provided which can be used to request an updated access token. Existing tokens are not affected.  y al lado un boton que dice opt-out, creo que ya esta activo

Decision: implement the token-lifecycle follow-up now. The GitHub OAuth App has token expiration active (8 h access token, refresh token provided).
