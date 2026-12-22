# GitHub OAuth: link existing accounts and login (Paso 46)

Objective: let an existing developer link/unlink a GitHub account from the dashboard and sign in with either email+password or GitHub. OAuth registration is explicitly out of scope: GitHub never creates accounts and never auto-links by email. API first, user deploys, then WEB. One migration and new API secrets.
Branch: `feat/github-oauth` (API); WEB branch after the API contract is final.
Delivery: API issue + PR to `dev`, promote to `main`, sync `main` into `dev`, user creates the GitHub OAuth App and adds env vars, deploys API; then WEB issue + PR to `main` (web `dev` mirror); workspace docs PR.
Tests: API `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:e2e`, `pnpm openapi:export`; WEB `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm api-types:check`.

## Specs

- S1: OAuth is available only for accounts already registered with email+password. The dashboard links/unlinks GitHub and `/login` offers "Sign in with GitHub". There is no GitHub button on `/register`, no account creation from OAuth, and no automatic account linking by email/username. A linked developer can sign in with either email+password or GitHub; traditional login/register endpoints keep their current contract.
- S2: The API validates a signed, expiring `state` with separate purposes: `link` is bound to the authenticated user id; `login` is bound to a single-use HttpOnly cookie nonce. GitHub identity is resolved by the immutable numeric GitHub user id stored as a unique string (`githubId`), never by username or email. Conflicts: a GitHub account already linked to another developer and a developer trying to link a second GitHub account are rejected; linking the same account again is idempotent; unlink clears the link and stops GitHub login.
- S3: Minimal scopes: the authorize request asks for no OAuth scopes (public profile only). The API exchanges the code server-side with the client secret, fetches `GET /user` with a timeout and User-Agent, and stores the access token (and refresh token/expiry when GitHub returns them) encrypted at rest with AES-256-GCM using `TOKEN_ENCRYPTION_KEY`. Tokens and GitHub ids never appear in any API response, Swagger schema, or server log; the callback must not leak the temporary `code` in logs. GitHub errors (denied access, invalid state, token exchange failure, API failure) redirect to the frontend error state.
- S4: Prisma migration adds the GitHub link fields and unique `githubId`; `.env.example`, API docs, RUNBOOK (VPS env vars and GitHub OAuth App setup) document the new secrets. Vercel needs no new secrets (the existing `NEXT_PUBLIC_API_URL` is reused). `GET /developer/me` and `PATCH /developer/me` expose only `githubLinked` and `githubUsername` for the own profile; public developer responses do not expose GitHub link fields or tokens.
- S5: API endpoints: `POST /api/v1/auth/github/link` (JWT) returns `{ authorizeUrl }`; `DELETE /api/v1/auth/github/link` (JWT) unlinks; `GET /api/v1/auth/github/login` redirects to GitHub; `GET /api/v1/auth/github/callback` handles both login and link; `POST /api/v1/auth/github/exchange` exchanges the short-lived redirect code for the app JWT. Swagger/OpenAPI documents all routes and errors; unit tests cover state signing, token encryption, GitHub HTTP client, auth login and developer link/unlink; e2e tests mock the GitHub provider and cover happy paths, error flows and unlink.
- S6: WEB: `/login` adds an accessible "Sign in with GitHub" action; `/auth/github/callback` exchanges the one-time code, stores the app token through `AuthContext`, redirects to `/dashboard`, and shows friendly errors for unlinked/cancelled/failed flows; `/dashboard` adds a "Connected accounts" section with GitHub status (`@username`), connect and unlink (with inline confirmation), plus success/error feedback after the redirect. OpenAPI types are regenerated; UI tests cover login button, callback success/error, dashboard connect/unlink and feedback.
- S7: Docs updated in both repos and the workspace (`README.md`, `ARCHITECTURE.md`, `AGENTS.md`, workspace `architecture.md`, `AGENTS.md`, `RUNBOOK.md`, `ROADMAP.md`). RUNBOOK documents the user actions: create the GitHub OAuth App (callback URLs for local and production), add `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL`, `TOKEN_ENCRYPTION_KEY` (and optional `FRONTEND_URL`) to the VPS `.env`, restart PM2, and deploy API before WEB.
- S8: Verification stays green: API lint 0/0, typecheck, build (`dist/main.js`), unit tests, e2e against the disposable database, `pnpm openapi:export`; WEB lint 0/0, typecheck, tests, build, `pnpm api-types:check`. No new dependencies.

## Tasks

- T1 — Sync API `dev`, branch `feat/github-oauth`, this ODD document and Engram mirror. Status: done.
- T2 — RED: API unit/e2e/OpenAPI tests for state, token cipher, GitHub client, link/unlink, login/exchange and error flows. Status: done for the new OAuth helpers/services (focused unit run failed with missing modules before implementation); endpoint/e2e/OpenAPI specs were added alongside the controller and verified GREEN (not observed RED first).
- T3 — GREEN: Prisma schema + migration, env/cipher/state helpers, GitHub OAuth client, auth and developer endpoints, Swagger and API docs. Status: done.
- T4 — API checks, assess, commit. Status: done — commits `f6cd8ae`, `3d6b7f5`, `ba64c5c`, `2a6d42c`; independent verification blockers fixed; native review `review-f652c9f4f1c6b235` approved and authority burned.
- T5 — WEB: branch, regenerate OpenAPI types, login button, callback page, dashboard connected accounts + tests + docs. Status: done (commits `ccd2776`, `31e46e7`, `95ed517`, `681fc2b`).
- T6 — WEB checks, assess, commit. Status: done — lint 0/0, typecheck, api-types:check, 32 files / 144 tests, build 18 routes; native review `review-4bc5f348210fdb7b` approved and authority burned.
- T7 — Workspace docs (`architecture.md`, `AGENTS.md`, `RUNBOOK.md`, `ROADMAP.md`), mirror update, close with pending user deploy steps. Status: in progress — docs committed; pending user: GitHub OAuth App, VPS env vars, backup + `prisma:deploy`, API deploy before WEB, push/PR/merge, real-browser smoke.

## Log

### L1 — 2026-12-21 — User request (ROADMAP Paso 46)

> Ataquemos @ROADMAP.md la parte Fase 2 — Features (en orden de viabilidad) Paso 46
> GitHub OAuth
> API + WEB
> Desde el dashboard se vincula/desvincula la cuenta de GitHub con scopes mínimos; la API valida state, identifica por el id inmutable de GitHub (no por username) y persiste el vínculo sin exponer tokens en respuestas ni logs (migración y campos nuevos; secretos documentados en API/VPS/Vercel). Tests con proveedor mockeado/e2e, flujo de error y desvinculación; docs y runbook actualizados. , si tienes dudas o debo hacer algo mientras estes atacando el problema, hazmelo saber. Antes de continuar, explicame si es totalmente necesario y que podria suceder si lo implemento. Una vez que me expliques, te confirmare si lo atacamos implementadolo o no

### L2 — 2026-12-21 — Scope decisions (user)

> quiero que el oauth se pueda ocupar para el login, que si un usuario ya esta registrado sin oauth, lo pueda vincular e iniciar sesion con cualquiera de las 2 alternativas. evalua si tambien deberia permitir registrarse con el oauth y como manejaria el login tradicional sin oauth

> sabes que, mejor quiero que el oauth se vincule con cuentas ya registradas tradicionalmente, y que sirva tambien para el login, no lo quiero en el register, asi seria mas simple

Decision: OAuth link from the authenticated dashboard + OAuth login for already-linked accounts. No OAuth registration, no auto-create, no auto-link by email. Traditional email+password register/login unchanged. Every account keeps a password (no nullable `passwordHash`), so unlink never locks anyone out.

### L3 — 2026-12-21 — API design and implementation

- Schema: `Developer.githubId String? @unique`, `githubUsername`, `githubAccessToken`, `githubRefreshToken`, `githubTokenExpiresAt`, `githubLinkedAt`; migration `20261221173000_add_github_oauth`.
- Endpoints: `POST /auth/github/link` (JWT, `{ authorizeUrl }`), `DELETE /auth/github/link` (JWT), `GET /auth/github/login` (302 + HttpOnly state cookie), `GET /auth/github/callback` (302, login/link), `POST /auth/github/exchange` (short-lived signed code → `{ access_token }`). No OAuth scopes requested.
- Security: HMAC-signed state/exchange with domain-separated keys from `JWT_SECRET_KEY` (10 min state, 60 s exchange), login bound to cookie nonce, immutable GitHub id stored as string, tokens AES-256-GCM encrypted with `TOKEN_ENCRYPTION_KEY`, callback never throws to the global filter (avoids logging the `code` query), tokens/ids never serialized. `GET/PATCH /developer/me` expose only `githubLinked`/`githubUsername`; public entity excludes them.
- Env: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL`, `TOKEN_ENCRYPTION_KEY`, optional `FRONTEND_URL`; e2e test defaults in `test/setup-env.ts`.
- Docs: API `README.md`, `ARCHITECTURE.md`, `AGENTS.md`, `.env.example`.

### L4 — 2026-12-21 — API verification evidence

- RED before implementation: focused unit run failed to load the new specs (missing `token-cipher`, `github-oauth-state.service`, `github-api.client`, `github-oauth.service` modules).
- GREEN: `pnpm lint` 0/0; `pnpm typecheck`; `pnpm build` (`dist/main.js`); `pnpm test --runInBand` 18 suites / 123 passed + 1 todo; `pnpm test:e2e --runInBand` 7 suites / 77 passed against the disposable PostgreSQL 18 container (migration applied from zero); `pnpm openapi:export` includes the 5 GitHub routes, no `githubId`/token fields in the document. Disposable DB stopped with `pnpm test:e2e:db:down`.
- Deviation: endpoint/OpenAPI/e2e specs were written after the controller existed and verified GREEN; only the helper/service specs observed RED first.

### L5 — 2026-12-21 — Independent verifier blockers fixed (single-use nonces)

- Verifier blockers: (1) the signed exchange code could be replayed within 60 s and `POST /auth/github/exchange` returned 200 twice; (2) the login `state` + cookie nonce could be replayed with a fresh provider code and succeeded twice.
- Fix: new `GithubOAuthNonce` table in the same migration (`nonce` PK, `purpose`, `expiresAt`, `createdAt`, index on `expiresAt`); `GithubOAuthService.consumeNonce` prunes expired rows and inserts the nonce, treating a unique conflict (`P2002`) as replay. Login/link callbacks consume the state nonce after validating the cookie/purpose, and `exchangeCode` consumes the exchange nonce before issuing the app JWT. Replays redirect with `invalid_state` (callback) or return 401 (exchange).
- Regression tests: unit tests for state/exchange consumption and replay; e2e tests `rejects replaying a login callback state/cookie nonce` and `rejects replaying an exchange code`.
- Re-verified: `pnpm lint` 0/0; `pnpm typecheck`; `pnpm build`; `pnpm test --runInBand` 18 suites / 124 passed + 1 todo; `pnpm test:e2e --runInBand` 7 suites / 79 passed; disposable DB stopped.

### L6 — 2026-12-21 — Native review of the API candidate

- Review lineage `review-f652c9f4f1c6b235`, lenses `review-risk`, `review-resilience`, `review-reliability`, consent granted by the user.
- Findings: CRITICAL `R1-GITHUB-LINK-CSRF` (link callback trusted only `state.sub`; a victim's GitHub authorization could be linked to an attacker's account), plus non-blocking warnings/suggestions (R4-1, R4-2, R3-LINK-RACE, R3-LOGIN-TOKEN-STALE, R3-* coverage).
- Refuter corroborated `R1-GITHUB-LINK-CSRF`. One bounded correction (plan declared 80 lines, budget 200) committed as `ba64c5c`: `POST /auth/github/link` now sets the same short-lived HttpOnly `oct_github_oauth_state` cookie nonce as login, `handleLinkCallback` requires the matching cookie nonce before consuming the nonce or exchanging the code (redirects to `dashboard?github=error&reason=invalid_state` otherwise and clears the cookie), link outcomes clear the cookie, frontend `startGithubLink()` sends `credentials: "include"`, and unit/e2e tests cover missing/wrong cookie rejection and cookie attributes.
- Targeted validator approved the correction (original criteria passed, no regressions). Acknowledgement executed: `review.acknowledge-approved` reported `authority: burned` for target `sha256:384aa69e...`.
- Non-blocking findings remain as follow-ups (not blocking delivery): concurrent link race (check-then-act), login callback not refreshing stored tokens, missing disabled-OAuth/callback-catch/base64-key/nonce-prune coverage, link-flow unexpected-error redirect page.

### L7 — 2026-12-21 — WEB independent verification and advisory

- Verifier: S1–S8 met, no blockers; real-browser GitHub round-trip pending deployment. Advisory fixed in `31e46e7`: linked GitHub with `githubUsername: null` renders "Connected" instead of "Connected as @".
- Correction `95ed517`: `AuthService.startGithubLink()` sends `credentials: "include"` so the browser stores the link state cookie; test asserts it. WEB checks re-run: lint 0/0, typecheck, 32 files / 142 tests, build 18 routes.

### L8 — 2026-12-21 — API docs commit and status

- API docs (`README.md`, `ARCHITECTURE.md`, `AGENTS.md`) updated for link cookie binding and committed after the review burn; branch `feat/github-oauth` HEAD includes `f6cd8ae`, `3d6b7f5`, `ba64c5c` plus the docs commit. API review approved and authority burned.

### L9 — 2026-12-21 — Native review of the WEB candidate

- Review lineage `review-4bc5f348210fdb7b`, lenses `review-risk`, `review-resilience`, `review-reliability`, consent granted by the user.
- Findings: CRITICAL `R3-001` (`lib/github-oauth.ts` indexed error/reason message maps with untrusted query values; prototype keys like `__proto__`/`constructor` returned non-string values and could crash React rendering), plus non-blocking warnings/suggestions (Strict Mode double exchange, dashboard loading stuck on bfcache, missing error-branch/Cancel/query-code tests, callback timeout/retry, observability).
- Refuter corroborated `R3-001`. One bounded correction committed as `681fc2b`: `lookupMessage` guards map access with `Object.prototype.hasOwnProperty.call` and falls back to the generic string; tests cover `__proto__`, `constructor`, `toString` for callback errors and link reasons. Targeted validator approved the correction with no regressions; `review.acknowledge-approved` reported `authority: burned`.
- Final WEB checks: `pnpm lint` 0/0, `pnpm typecheck`, `pnpm api-types:check`, `pnpm test` 32 files / 144 tests, `pnpm build` 18 routes. Non-blocking findings remain follow-ups.
