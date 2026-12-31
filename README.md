# OpenCodex Talent API

<div align="center">
  <h3>Powered by NestJS and Prisma</h3>
  <p>The type-safe REST API behind OpenCodex Talent Hub: authentication, developer profiles, skills, projects and an experimental CV module.</p>
</div>

---

## Overview

This repository is the backend of [OpenCodex Talent Hub](https://opencodex.app). It owns authentication, validation, role-based access control and persistence in PostgreSQL through Prisma.

The frontend is a separate repository: [Open-Codex/opencodex](https://github.com/Open-Codex/opencodex).

## Tech stack

| Layer | Technology |
|---|---|
| Framework | NestJS 11 (`@nestjs/common`, `@nestjs/platform-express`) |
| Language | TypeScript 5 (strict) |
| ORM | Prisma 7 + `@prisma/adapter-pg` |
| Database | PostgreSQL (Neon in production) |
| Auth | `@nestjs/jwt` + `passport-jwt`, 7-day tokens |
| Passwords | `bcrypt` (cost 10) |
| Validation | `class-validator` + `class-transformer` |
| Docs | Swagger / OpenAPI at `/api/docs` |
| Rate limiting | `@nestjs/throttler` |
| Tests | Jest 30 + Supertest; PostgreSQL 18 for e2e |
| CI | GitHub Actions: lint, typecheck, build, unit tests, e2e and OpenAPI export |

## Requirements

- **Node.js `^20.19 || ^22.12 || >=24`** (Prisma 7 requirement; NestJS 11 needs `>=20`). CI uses Node 24.
- **pnpm `11.22.0`** (`packageManager` pins it). `pnpm-lock.yaml` is the only tracked lockfile.
- **PostgreSQL 17 or newer** for local development (verified on 17 and 18); production runs Neon with PostgreSQL 18.7. The migration baseline does not depend on a database-side `uuidv7()` default.

## Getting started

```bash
git clone https://github.com/Open-Codex/talent-api.git
cd talent-api
pnpm install --frozen-lockfile
```

Create `.env` from `.env.example`:

```env
DATABASE_URL="postgresql://user:password@host:5432/opencodex_talent?schema=public"
JWT_SECRET_KEY="change-me"
PORT=5000
NODE_ENV=development
```

> The variable is `JWT_SECRET_KEY`, not `JWT_SECRET`. Older docs used the wrong name and authentication silently failed.

> GitHub OAuth (link an existing account and sign in with GitHub) needs `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL` and `TOKEN_ENCRYPTION_KEY` (32 bytes, e.g. `openssl rand -hex 32`); `FRONTEND_URL` is optional. Leave the client values empty to keep OAuth disabled without breaking the rest of the API. See `.env.example` and `../RUNBOOK.md`.

> CORS allows only `https://opencodex.app` and `https://cv.opencodex.app` when `NODE_ENV=production`; any other value (including unset) also allows `http://localhost:3000` and `http://127.0.0.1:3000` for local development. Production servers must set `NODE_ENV=production` (see `../RUNBOOK.md`).

Generate the Prisma client, apply the committed migrations and start the API:

```bash
pnpm prisma:generate
pnpm prisma:deploy
pnpm start:dev
```

- API base: `http://localhost:5000/api/v1`
- Swagger UI: `http://localhost:5000/api/docs`
- OpenAPI JSON: `http://localhost:5000/api/docs-json`

`pnpm prisma:migrate` (`prisma migrate dev`) is for creating new migrations against a local database you can reset. Never use `prisma db push` against shared or production data.

### Migration baseline

`prisma migrate deploy` works from an empty database: the committed history is `0_init`, `20261211130000_drop_uuidv7_defaults` and `20261221173000_add_github_oauth`. Prisma generates UUIDv7 ids with `uuid(7)`; the schema has no database-side `uuidv7()` default, so a fresh database does not need PostgreSQL 18. Existing databases were baselined with `prisma migrate resolve --applied 0_init` (ROADMAP Step 6).

### Seed data

`pnpm db:seed` is idempotent and inserts:

- an `ADMIN` developer built from `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`;
- the base skills catalogue;
- a test developer (`developer@opencodex.test`, username `seed-developer`) with skills and projects.

Both seeded accounts authenticate with the `SEED_ADMIN_PASSWORD` value. Set both variables in `.env` (or export them) before running the seed; without them it fails before writing. The script refuses to run when `NODE_ENV=production` and never runs automatically.

### Test database

`TEST_DATABASE_URL` points at an isolated database used only by the e2e suite. It must **differ** from `DATABASE_URL`; the harness fails closed otherwise.

Two options:

**Docker (PostgreSQL 18):**

```bash
pnpm test:e2e:db:up   # disposable container on 127.0.0.1:55432, data on tmpfs

# .env
# DATABASE_URL=<your development database>
# TEST_DATABASE_URL="postgresql://opencodex:opencodex@127.0.0.1:55432/opencodex_test"

pnpm test:e2e         # global setup applies migrations and seeds the test database
pnpm test:e2e:db:down # removes the container and discards its data
```

**Neon branch:** create a branch that is not `dev` or production (the `testing` branch is reserved for this), and set `TEST_DATABASE_URL` to that branch. Never point `TEST_DATABASE_URL` at dev or production.

## Scripts

| Script | Description |
|---|---|
| `pnpm start:dev` | Watch mode |
| `pnpm build` | `nest build`, emits `dist/main.js` |
| `pnpm start:prod` | `node dist/main`; run `pnpm build` first |
| `pnpm lint` | ESLint, check only |
| `pnpm lint:fix` | ESLint with `--fix` |
| `pnpm format` | Prettier |
| `pnpm typecheck` | `tsc -p tsconfig.json --noEmit` |
| `pnpm test` | Jest unit specs, database-free |
| `pnpm test:watch` | Jest in watch mode |
| `pnpm test:cov` | Jest with coverage |
| `pnpm test:e2e` | E2E suite against `TEST_DATABASE_URL` |
| `pnpm test:e2e:db:up` | Start the disposable PostgreSQL container |
| `pnpm test:e2e:db:down` | Remove the container and discard its data |
| `pnpm prisma:generate` | Generate the Prisma client |
| `pnpm prisma:migrate` | `prisma migrate dev` (local only) |
| `pnpm prisma:deploy` | `prisma migrate deploy` |
| `pnpm db:seed` | Idempotent seed for development and test databases |
| `pnpm openapi:export` | Write `openapi.json` from the compiled `dist/` (run `pnpm build` first) |

## API surface

Global prefix: `/api/v1`. All routes below are relative to it.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/` | Public | Health-ish “Hello World” |
| POST | `/auth/register` | Public | Create developer, returns `{ access_token }` (201) |
| POST | `/auth/login` | Public | Returns `{ access_token }` (200) |
| GET | `/auth/github/login` | Public | Redirects (302) to GitHub authorization; sets a short-lived HttpOnly state cookie |
| GET | `/auth/github/callback` | Public | GitHub OAuth callback for login and link flows; redirects (302) to the frontend |
| POST | `/auth/github/exchange` | Public | Exchanges a short-lived redirect code for `{ access_token }` (200) |
| POST | `/auth/github/link` | JWT | Starts linking GitHub to the current account; returns `{ authorizeUrl }` |
| DELETE | `/auth/github/link` | JWT | Unlinks GitHub from the current account |
| GET | `/developer` | Public | Paginated directory (`page`, `limit` ≤ 50, `stack`, `location`, `seniority`, `status`, `role`, `remoteOk`, `search`) |
| GET | `/developer/featured` | Public | Featured profiles (`limit` 1–50, default 6) |
| GET | `/developer/:username` | Public | Profile with skills and projects |
| GET | `/developer/me` | JWT | Own full profile with skills and projects |
| PATCH | `/developer/me` | JWT | Update own profile (including `status`, `avatarStyle`, `avatarSeed` and social URLs) |
| PATCH | `/developer/:id/featured` | JWT + `ADMIN` | Set `featured` (`true`/`false`) on a developer; returns `{ id, username, name, featured }` |
| GET | `/skill` | Public | Full skill catalogue |
| POST | `/skill` | JWT + `ADMIN` | Create a skill |
| PATCH | `/skill/:id` | JWT + `ADMIN` | Edit a skill's `name` and/or `category` |
| DELETE | `/skill/:id` | JWT + `ADMIN` | Delete a skill and its profile assignments in one transaction |
| POST | `/skill/me` | JWT | Replace own skills; an empty array clears all skills |
| POST | `/project` | JWT | Create project |
| GET | `/project/me` | JWT | Own projects |
| GET | `/project/:id` | JWT | Project profile |
| PATCH | `/project/:id` | JWT + owner | Update project |
| DELETE | `/project/:id` | JWT + owner | Delete project |
| GET | `/cv` | JWT | List own CVs (experimental) |
| GET | `/cv/:id` | JWT | Get an own CV by id (experimental) |
| POST | `/cv` | JWT | Create a CV (`title`, `content`, `isDefault`) (experimental) |
| PATCH | `/cv/:id` | JWT | Update an own CV (experimental) |
| DELETE | `/cv/:id` | JWT | Delete an own CV (experimental) |

> **Experimental `/cv` API:** these five JWT endpoints exist but are in a testing phase. Both the endpoints and the CV tool may change drastically; do not treat this contract as stable. Today they are covered only by the OpenAPI contract test (no dedicated unit or e2e suite).

Project `:id` parameters are validated as UUIDs; malformed ids return 400. Admin moderation endpoints (`PATCH /developer/:id/featured`, `PATCH /skill/:id`, `DELETE /skill/:id`) require a JWT with `ADMIN` role (401 without a valid token, 403 for non-admin users), document 400/401/403/404 (and 409 for duplicate skill names) in Swagger, and return 404 for unknown records. `PATCH /skill/:id` accepts `name` and/or `category` (at least one; name trimmed, lowercased and unique case-insensitively); `DELETE /skill/:id` removes only that skill's `DeveloperSkill` rows and the skill itself inside one transaction, so profiles keep their other skills and projects. `GET /developer` accepts an optional boolean `remoteOk` (`true` or `false`; any other value returns 400) and an optional `search` string: it is trimmed and filters case-insensitively by substring over `name`, `username` and `role`, combined (AND) with the other filters and pagination; empty/whitespace-only terms are ignored and a non-string value returns 400. `PATCH /developer/me` validates `bio` (≤ 500 characters), accepts `null` to clear optional social URLs and rejects non-URL strings; `status` must be `AVAILABLE`, `BUSY` or `UNAVAILABLE` (any other value, including `null`, returns 400; Step 41); `POST /auth/register` and `PATCH /developer/me` require a non-empty, non-whitespace `name`, and registration also requires a non-empty, non-whitespace `username`; an explicit `name: null` is rejected with 400 while omitting `name` keeps the partial-update behavior (B-API-10).

Paginated responses use `{ data, meta: { total, page, lastPage } }`.

Errors use a stable shape produced by the global exception filter (B-API-11): `{ statusCode, message, error, code }`. `message` is a string or an array of validation messages, `error` is the standard HTTP reason phrase, and `code` is a stable machine-readable value: `VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500), with `HTTP_ERROR` as the fallback for other 4xx statuses (unmapped 5xx statuses also use `INTERNAL_ERROR`). Unexpected exceptions return a generic 500 `Internal server error`; details are logged server-side and never returned. Throttler headers (`Retry-After`, `X-RateLimit-*`) are preserved on 429. Swagger documents `code` in `ErrorResponseDto`.

## Authentication and authorization

- JWT payload: `{ sub, email, systemRole }`, signed with `JWT_SECRET_KEY`, valid for 7 days.
- `systemRole` is `USER` by default; the register endpoint cannot set it. `ADMIN` is assigned out of band.
- `JwtAuthGuard` protects private routes; `RolesGuard` checks `@Roles(...)` metadata.
- There is no global auth guard: new endpoints are public unless you add `@UseGuards(JwtAuthGuard)`.
- Login failures return the same message for unknown email and wrong password.
- GitHub OAuth (Step 46) is only for accounts already registered with email and password: there is no OAuth registration and no automatic linking by email or username. The dashboard starts the link flow (`POST /auth/github/link`, which also sets the short-lived HttpOnly state cookie), GitHub redirects to `GET /auth/github/callback`, and linked developers can sign in with either email+password or GitHub. Identity is the immutable GitHub user id stored as a unique string (`githubId`), never the username; the authorize request asks for no OAuth scopes (public profile only). The `state` is HMAC-signed with separate `login` and `link` purposes and expires in 10 minutes; both flows bind it to a short-lived HttpOnly cookie nonce (set by `/auth/github/login` or `/auth/github/link`) that the callback must match before consuming the nonce. State and exchange nonces are single-use: consumed nonces are persisted in `GithubOAuthNonce` (expired rows pruned on each consume), so replaying a login/link callback or an exchange code is rejected. Tokens are stored AES-256-GCM encrypted with `TOKEN_ENCRYPTION_KEY` and are never returned, logged or documented; the callback redirects to the frontend with a 60-second signed exchange code that `POST /auth/github/exchange` trades for the app JWT. Every successful GitHub login callback re-encrypts and persists the freshly exchanged access token, refresh token and expiry; `GithubOAuthService.getValidAccessToken` refreshes tokens within one minute of expiry via GitHub's `grant_type=refresh_token` flow and persists the rotated pair, while `withGithubAccessToken` retries a 401 once after refreshing and, on persistent 401/revocation, clears only the stored token fields (keeping `githubId`/`githubUsername` so GitHub login still works) and throws `GithubReauthorizationRequiredError`. Refresh writes are coalesced per developer and conditional on the previous refresh token so concurrent requests cannot clobber a newer rotation. Link writes are conditional on the developer still being unlinked or holding the same `githubId` (`updateMany` with an `OR` guard), so two concurrent link callbacks with different GitHub accounts cannot overwrite each other; the loser redirects with `already_linked` while same-account races still map to `github_taken` via the unique index. `GET/PATCH /developer/me` expose only `githubLinked` and `githubUsername`; public developer responses omit them.

## Data model

| Model | Notes |
|---|---|
| `Developer` | UUIDv7 id, unique `email`/`username`, `passwordHash`, `role` (free text), `seniority`, `status`, `avatarStyle`, `avatarSeed`, `featured`, `systemRole`, bio/readme/social URLs; GitHub link fields (`githubId` unique, `githubUsername`, encrypted `githubAccessToken`/`githubRefreshToken`, `githubTokenExpiresAt`, `githubLinkedAt`) |
| `Skill` | Unique name + `SkillCategory` |
| `DeveloperSkill` | Many-to-many join with cascading deletes |
| `Project` | Belongs to a developer; `title`, `description`, `repoUrl`, `productionUrl` |
| `Cv` | Used by the experimental `/cv` module (testing phase: endpoints and CV tool may change drastically) |
| `GithubOAuthNonce` | Single-use OAuth nonce (`nonce` PK, `purpose`, `expiresAt`, `createdAt`); expired rows pruned on each consume |

Enums: `Seniority`, `SkillCategory`, `AvatarStyle`, `DeveloperStatus`, `UserRole`.

`role` (job title, free text) and `systemRole` (permission role) are different things. Do not conflate them.

## Testing and CI

- `pnpm test` runs 20 Jest suites: **164 passing tests and 1 `it.todo`** (verified 2026-12-31). Auth service, guards, JWT strategy, developer entities, the DTO validation specs (including `status` enum validation), the CORS origin resolver, the global exception filter (`http-exception.filter.spec.ts`), the GitHub OAuth building blocks (`token-cipher.spec.ts`, `github-oauth-state.service.spec.ts`, `github-api.client.spec.ts`, `github-oauth.service.spec.ts`, `github-link-race.spec.ts` and `github-token-lifecycle.spec.ts`, including refresh-token rotation, `bad_refresh_token` invalidation, transient failures, concurrent refresh coalescing, 401 retry/reauth, and the conditional link write with its race-loser/unique-constraint/missing-developer paths) and the developer/project/skill domain services (including the admin featured toggle, skill edit/delete transaction and developer `search` filter) run with hand-rolled Prisma mocks; no database is needed. The remaining todo tracks mixed-case skill duplicates (#59).
- `pnpm test:e2e` (8 suites / 89 tests) boots the real `AppModule` through `configureApp` and covers register (201) and login (200), the GitHub OAuth flow with a mocked provider (`test/github-oauth.e2e-spec.ts`: no-scope authorize URL, link/unlink with the browser state cookie, immutable `githubId`, encrypted tokens at rest, tokens hidden from own and public responses, login via state cookie and one-time exchange code, token persistence on login, proactive refresh of expiring tokens, revocation clearing token fields while keeping the link, 401 refresh/retry, replay rejection for the login callback nonce and the exchange code, unlinked account rejection without creating a developer, denied authorization, invalid state, link conflicts, a concurrent-link race against PostgreSQL where only one GitHub account wins and the row stays internally consistent, and provider failures), the link-race regression suite (`test/github-link-race.e2e-spec.ts`: same-developer concurrent link race, first link/idempotent relink/login/unlink parity, same-GitHub-account developer race, real unique-constraint collision, replayed callback rejection and missing developer), `GET /developer` (including `remoteOk` filtering by `true`/`false` and 400 for invalid values), developer search (`test/developer-search.e2e-spec.ts`: case-insensitive fragments over name/username/role, AND with filters, pagination over matches, empty/whitespace terms, zero results, 400 for a repeated parameter and no `email`/`passwordHash`), the featured `limit` validation (1 and 50 accepted, default 6, invalid values 400), the profile and registration validation (`bio` up to 500 characters, social URLs, optional URLs cleared with `null` and persisted, empty/null/whitespace-only profile names and empty or whitespace-only registration fields; invalid values 400), the public profile omitting `email` while `/developer/me` returns the own email, the 401/200 on `GET /developer/me`, the 401 on `PATCH /developer/me`, the 200 that persists `avatarStyle` and `avatarSeed` (plus their 400 validation), the 200 that persists `status` and exposes it in the public profile and list filter (plus 400 for invalid values), the 403 on `POST /skill` as a normal user, the transactional skill replacement (repeated names deduplicated, including casing variants; an empty array clears all skills and persists; a non-array payload stays 400; a forced database failure rolls back and keeps the previous skills), the 400 for an unknown DTO field, the project UUID validation (`GET`/`PATCH`/`DELETE /project/:id` return 400 for malformed ids while a valid UUIDv7 reaches the service and returns 404 when missing), the admin endpoints (`test/admin.e2e-spec.ts`: featured toggle 401/403/400/404, 200 reflection in `GET /developer/featured` and the public profile; skill edit 401/403/400/404/409, rename/category propagation to profiles; skill delete 401/403/400/404 and cleanup that preserves other skills and projects), CORS (`test/cors.e2e-spec.ts`: production origins stay allowed, localhost and `127.0.0.1` are allowed outside production, unknown origins get no CORS header, and `NODE_ENV=production` excludes localhost), the stable error format (`test/error-format.e2e-spec.ts`: 400/401/403/404/409 and unknown routes return `{ statusCode, message, error, code }` with the matching code, and an unexpected error returns a generic 500 without leaking details) and the rate limit (the first 20 requests per minute succeed and the 21st returns 429 with `RATE_LIMITED` and `Retry-After` on the global default; public developer reads allow 120 requests on `GET /developer` and `GET /developer/:username` and 60 on `GET /developer/featured` before returning 429; another client IP keeps its own budget). It applies migrations and seeds the disposable database before the suite.
- The e2e harness refuses to run without `TEST_DATABASE_URL`, with `NODE_ENV=production`, when `TEST_DATABASE_URL` resolves to the same database as `DATABASE_URL`, or when a spec contains a focused test (`.only`/`fit`/`fdescribe`).
- `pnpm openapi:export` writes `openapi.json` from the compiled build and fails if the document exposes `passwordHash`.
- CI (`.github/workflows/ci.yml`) runs on every pull request and on pushes to `dev`/`main`: frozen install, Prisma generate, migrate deploy on a fresh database, lint, typecheck, build, unit tests, e2e against a PostgreSQL 18 service container, and the OpenAPI artifact. The required check is `Lint, build, unit tests and e2e`.

## Deployment

Production runs on an Oracle Cloud VPS (1 GB) behind Cloudflare: nginx listens on 80/443 and proxies to the NestJS process on port 5000; PM2 serves `dist/main.js` and pnpm handles install/build. The versioned deploy and rollback procedure lives in the workspace runbook (`../RUNBOOK.md`). Health check: `GET /api/v1` returns a 200.

## Known limitations

Tracked in the roadmap and detailed in [`ARCHITECTURE.md`](./ARCHITECTURE.md):

| Area | Current behavior | Tracked as |
|---|---|---|
| CV | Experimental `/cv` CRUD (5 JWT endpoints); endpoints and CV tool may change drastically | Fase 2 / Step 50 (decide whether to integrate or keep the separate project) |

## Security notes

- Never expose `email` or `passwordHash` in public responses. Public developer routes serialize with `DeveloperPublicEntity`; `GET /developer/me` keeps the authenticated user's own `email`.
- GitHub OAuth tokens are encrypted at rest (AES-256-GCM, `TOKEN_ENCRYPTION_KEY`) and never appear in responses, Swagger or logs. The callback redirects to the frontend with a short-lived signed exchange code instead of putting the app JWT in a URL; the temporary GitHub `code` is never thrown through the global exception filter (which would log the request URL). `state` is HMAC-signed with separate `login`/`link` purposes and the login flow checks the HttpOnly cookie nonce. Linking is only available to authenticated accounts; there is no OAuth registration and no auto-link by email. Access tokens expire after 8 hours (refresh token after 6 months without use): login persists fresh tokens, refresh rotates and stores the new encrypted pair, and a revoked token clears only the stored token fields (link identity and GitHub login remain) so callers can fall back and the user can re-login with GitHub.
- Rate limit: 20 requests per minute per client IP and route handler via `@nestjs/throttler` (in-memory, single process) for auth, dashboard, mutations and private routes. Public developer reads override the limit with `@Throttle`: `GET /developer/:username` and `GET /developer` allow 120 requests per minute, and `GET /developer/featured` allows 60 (B-API-12). Exceeding any bucket returns 429 with `Retry-After`; allowed responses include `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`. `@nestjs/throttler` `ttl` is in milliseconds, so the config uses `minutes(1)`. Behind nginx, Express trusts only loopback proxies; nginx must connect over loopback and overwrite `X-Forwarded-For` with the verified client IP (`set_real_ip_from` Cloudflare ranges + `real_ip_header CF-Connecting-IP`).
- CORS resolves origins from `NODE_ENV`: `production` allows only `https://opencodex.app` and `https://cv.opencodex.app`; any other value (including unset) also allows `http://localhost:3000` and `http://127.0.0.1:3000`. Production must set `NODE_ENV=production` in its environment (the VPS `.env`), otherwise the localhost origins would be allowed there too.
- Swagger is publicly reachable in production; do not document internal-only endpoints or secrets.
- `.env` is untracked. Use `.env.example` for key names only and never commit real credentials.

## Related docs

- API architecture: [`ARCHITECTURE.md`](./ARCHITECTURE.md)
- Product: [`../OPENCODEX.md`](../OPENCODEX.md)
- System architecture: [`../architecture.md`](../architecture.md)
- Roadmap: [`../ROADMAP.md`](../ROADMAP.md)
- Deploy and rollback: [`../RUNBOOK.md`](../RUNBOOK.md)
- Agent instructions: [`AGENTS.md`](./AGENTS.md)

## License

Apache License 2.0. See [`LICENSE`](./LICENSE).
