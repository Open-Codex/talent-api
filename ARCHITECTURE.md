# Architecture — OpenCodex Talent API

Repo-scoped architecture of the REST API behind OpenCodex Talent Hub. Verified against
the code on **2026-12-14**; it describes the system as it is today, not the target state.
Product scope, the cross-repo contract and the evolution plan live in the workspace docs
(`../OPENCODEX.md`, `../architecture.md`, `../ROADMAP.md`).

## 1. Role in the system

The frontend (`Open-Codex/opencodex`, Next.js on Vercel) consumes this API over HTTPS.
This repository owns authentication, data persistence and validation; it does not render
UI and has no shared type package with the frontend. The contract is the OpenAPI document
served at `/api/docs`, and every contract change lands here first.

## 2. Runtime topology

```text
Internet
   │
   ▼
Cloudflare (proxy + DNS, api.opencodex.app)
   │ HTTP
   ▼
Oracle Cloud VPS (1 GB) ── nginx :80/443 ── node :5000 (PM2) ── /api/v1, /api/docs
   │ Prisma 7 + @prisma/adapter-pg
   ▼
Neon PostgreSQL 18.7
```

- The API listens on `PORT` (fallback `5000`).
- PM2 keeps the process alive; the versioned deploy and rollback procedure lives in the
  workspace `../RUNBOOK.md`.
- nginx listens on 80/443 and proxies to the NestJS process on port 5000; Cloudflare is the
  public entry point for `api.opencodex.app` (proxy + DNS). There is no Docker and no health
  endpoint.

## 3. Stack

| Element | Value |
|---|---|
| Framework | NestJS 11 (Express adapter) |
| Language | TypeScript 5, strict |
| ORM | Prisma 7 with `@prisma/adapter-pg` |
| Database | PostgreSQL 17+ (Neon 18.7 in production) |
| Auth | `@nestjs/jwt` + `passport-jwt`, HS256, 7-day tokens |
| Hashing | `bcrypt`, cost 10 |
| Validation | `class-validator` + `class-transformer` |
| Documentation | `@nestjs/swagger` with the CLI plugin enabled |
| Rate limiting | `@nestjs/throttler` 6 |
| Tests | Jest 30 + Supertest; PostgreSQL 18 for e2e |
| Runtime | Node `^20.19 \|\| ^22.12 \|\| >=24`; pnpm 11.22.0 |

## 4. Bootstrap and global configuration

`src/main.ts` is intentionally thin: it creates the Nest application, calls
`configureApp(app)` and listens on `PORT`. `src/app.setup.ts` owns the shared wiring and
is reused by the e2e harness so tests exercise production behavior:

- Global prefix `api/v1`.
- Express `trust proxy` is set to `loopback` only: production sits behind nginx on the same
  host, so `req.ip` comes from `X-Forwarded-For` for loopback connections while direct
  clients cannot spoof the header.
- CORS resolves origins from `NODE_ENV` (`resolveCorsOrigins`): `production` allows
  only `https://opencodex.app` and `https://cv.opencodex.app`; any other value
  (development, test or unset) also allows `http://localhost:3000` and
  `http://127.0.0.1:3000`. `credentials: true` is unchanged (B-API-05 / Step 25).
- `helmet` with `crossOriginResourcePolicy: 'cross-origin'`.
- `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`:
  an undeclared field is a 400, not silently ignored.
- Swagger UI at `api/docs`, generated with `buildSwaggerConfig()` and
  `createOpenApiDocument()`. Bearer auth is declared. Swagger is public in production.

There is no environment validation: `src/config/configuration.ts` and
`src/config/env.validation.ts` are empty placeholders. A missing `DATABASE_URL` or
`JWT_SECRET_KEY` fails on the first request, not at boot.

## 5. Modules

| Module | Responsibility |
|---|---|
| `auth` | Register, login, JWT issuance, Passport strategy, GitHub OAuth (link + login) |
| `developer` | Public directory, public profile, own-profile read and update, admin featured toggle |
| `skill` | Public catalogue, admin create/edit/delete, self-assignment |
| `project` | Authenticated project CRUD |
| `cv` | Authenticated CV CRUD (`/cv`); **experimental**: endpoints and the CV tool may change drastically |
| `prisma` | Global `PrismaService` using `PrismaPg` |
| `app` | “Hello World” at `GET /api/v1` |

There are no `admin`, `users`, `health` or public project modules. The `cv` module exists but is experimental (testing phase). Prisma access
lives in services, never in controllers; guards are applied per route.

## 6. HTTP surface

All routes are relative to `/api/v1`.

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/` | Public | Hello World; used as a liveness probe |
| POST | `/auth/register` | Public | 201, returns `{ access_token }` |
| POST | `/auth/login` | Public | 200, returns `{ access_token }` |
| GET | `/auth/github/login` | Public | 302 to GitHub authorization; sets the HttpOnly `oct_github_oauth_state` cookie nonce |
| GET | `/auth/github/callback` | Public | OAuth callback for login and link; 302 to the frontend with a result or a one-time exchange code |
| POST | `/auth/github/exchange` | Public | 200, exchanges the short-lived redirect code for `{ access_token }`; 400 invalid body, 401 invalid/expired code |
| POST | `/auth/github/link` | JWT | Returns `{ authorizeUrl }` to link GitHub to the current account; 503 when OAuth is not configured |
| DELETE | `/auth/github/link` | JWT | Unlinks GitHub and clears all stored GitHub fields |
| GET | `/developer` | Public | `page`, `limit` 1–50, `stack` CSV, `location`, `seniority`, `status`, `role`, `remoteOk` (boolean `true`/`false`), `search` (case-insensitive substring on name/username/role) |
| GET | `/developer/featured` | Public | `limit` 1–50 (default 6); 400 on invalid values |
| GET | `/developer/:username` | Public | Skills and projects included; serialized with `DeveloperPublicEntity` (no `email`) |
| GET | `/developer/me` | JWT | Own full profile with skills, projects and own `email`; 401 without or with an invalid token |
| PATCH | `/developer/me` | JWT | Updates own profile; validates `name`, `bio` (≤ 500), social URLs, `avatarSeed` (≤ 64) and `status` (`DeveloperStatus` enum); accepts `avatarStyle` |
| PATCH | `/developer/:id/featured` | JWT + `ADMIN` | Sets `featured` (`true`/`false`) on a developer; 400 on invalid id/body, 404 when missing; returns `{ id, username, name, featured }` |
| GET | `/skill` | Public | Full catalogue |
| POST | `/skill` | JWT + `ADMIN` | Creates a skill |
| PATCH | `/skill/:id` | JWT + `ADMIN` | Edits `name` and/or `category`; name trimmed, lowercased, unique case-insensitively (409 on duplicate); 400 invalid id/payload, 404 missing |
| DELETE | `/skill/:id` | JWT + `ADMIN` | In one transaction deletes only that skill's `DeveloperSkill` rows and the skill itself; profiles keep their other skills and projects; 400 invalid id, 404 missing |
| POST | `/skill/me` | JWT | Replaces all own skills in one transaction; deduplicates repeated names (case-insensitive); an empty array clears all skills |
| POST | `/project` | JWT | Creates a project |
| GET | `/project/me` | JWT | Own projects |
| GET | `/project/:id` | JWT | Project profile |
| PATCH | `/project/:id` | JWT + owner | Two-step ownership check, then update |
| DELETE | `/project/:id` | JWT + owner | Two-step ownership check, then delete |
| GET | `/cv` | JWT | List own CVs; experimental |
| GET | `/cv/:id` | JWT | Own CV by id; experimental |
| POST | `/cv` | JWT | Create CV (`title`, `content`, `isDefault`); experimental |
| PATCH | `/cv/:id` | JWT | Update own CV; experimental |
| DELETE | `/cv/:id` | JWT | Delete own CV; experimental |

The `/cv` endpoints are experimental (testing phase): both the endpoints and the CV tool
may change drastically, so do not treat the contract as stable. Today they are covered
only by the OpenAPI contract test.

`GET /developer` accepts an optional `search` parameter (search follow-up, 2026-12-21):
the term is trimmed and matched case-insensitively with `contains` over `name`,
`username` and `role` in an `OR` inside the same `where` as the other filters (AND
combination), preserving the `{ data, meta }` shape and keeping `email` unselected;
blank terms are ignored and a non-string value returns 400.

Project `:id` parameters are validated with `ParseUUIDPipe` (B-API-07) on project routes,
and the admin moderation routes also validate `:id` with `ParseUUIDPipe`
(`PATCH /developer/:id/featured`, `PATCH /skill/:id`, `DELETE /skill/:id`); malformed ids
return 400 before Prisma. The admin routes use `@UseGuards(JwtAuthGuard, RolesGuard)` +
`@Roles(UserRole.ADMIN)` and document 400/401/403/404 (plus 409 on duplicate skill names)
in Swagger; the SPA reads the featured mark from the public endpoints and the home
reflects it within its 300 s cache window. Since Step 29 (B-API-10), `UpdateDeveloperDto` enforces
`@MaxLength(500)` on `bio`, `@IsUrl()` on the four social URLs (optional, cleared with
`null`) and `@IsNotEmpty()` + `@Matches(/\S/)` on `name`; `@ValidateIf` rejects an explicit
`name: null` while allowing the field to be omitted from a partial PATCH. Since Step 41,
`UpdateDeveloperDto` also accepts `status` (`AVAILABLE`, `BUSY` or `UNAVAILABLE`, Swagger
enum) and rejects any other value, including `null`, with 400. `RegisterDto` enforces
`@IsNotEmpty()` + `@Matches(/\S/)` on `name` and `username`. Paginated responses are
`{ data, meta: { total, page, lastPage } }`.
Delete and assign operations return `{ message }`. Every error response uses the stable
shape produced by the global exception filter (B-API-11): `{ statusCode, message, error,
code }`. `message` is a string or an array of validation messages, `error` is the HTTP
reason phrase, and `code` is one of `VALIDATION_ERROR` (400), `UNAUTHORIZED` (401),
`FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429) or
`INTERNAL_ERROR` (500), with `HTTP_ERROR` as the fallback for other 4xx statuses (other
5xx statuses map to `INTERNAL_ERROR`). Unexpected exceptions return a generic 500
`Internal server error` without leaking details; the real error is logged server-side.
Throttler headers (`Retry-After`, `X-RateLimit-*`) are preserved on 429. Swagger documents
`code` in `ErrorResponseDto`.

## 7. Authentication and authorization

- Passwords are hashed with bcrypt (cost 10) and never leave the service.
- `POST /auth/register` always creates a `USER`; it cannot set `systemRole`.
- Login returns the same error for unknown email and wrong password.
- JWT payload: `{ sub, email, systemRole }`, signed with `JWT_SECRET_KEY`, valid 7 days.
- There is no global auth guard: an endpoint is public unless it declares
  `@UseGuards(JwtAuthGuard)`. Admin routes add `@Roles('ADMIN')` and `RolesGuard`.
- Rate limiting (B-API-04, B-API-12) is a global guard: 20 requests per minute per client
  IP and route handler for auth, dashboard, mutations and private routes. Public developer
  reads override it with `@Throttle`: `GET /developer/:username` and `GET /developer`
  allow 120 requests per minute, and `GET /developer/featured` allows 60, giving Vercel's
  shared SSR egress IPs more headroom until Step 33 adds caching. Exceeding a bucket
  returns 429 with `Retry-After`; allowed responses carry `X-RateLimit-Limit`,
  `X-RateLimit-Remaining` and `X-RateLimit-Reset`. Storage is in memory (single PM2
  process, resets on restart). Per-IP buckets rely on the `loopback` trust proxy and on
  nginx overwriting `X-Forwarded-For` with the verified client IP.
- The frontend stores the token in `localStorage`; the API has no refresh, revocation or
  logout endpoint.
- GitHub OAuth (Step 46): OAuth only links an existing email+password account from the
  dashboard and logs it in; there is no OAuth registration and no auto-link by email or
  username. The authorize request asks for no OAuth scopes (GitHub public profile only).
  Identity is the immutable numeric GitHub user id stored as a unique string (`githubId`),
  never the username. `state` is HMAC-SHA256-signed with domain-separated keys derived from
  `JWT_SECRET_KEY` and separate `login`/`link` purposes, expires in 10 minutes, and both
  flows bind it to the HttpOnly `oct_github_oauth_state` cookie nonce set at start
  (`/auth/github/login` or `/auth/github/link`); the callback requires the matching cookie
  nonce and binds `link` to the authenticated user id. State and exchange nonces are single-use:
  consumed nonces are stored in `GithubOAuthNonce` (expired rows pruned on each consume),
  so a replayed login callback or exchange code is rejected. The callback exchanges the code server-side
  with `GITHUB_CLIENT_SECRET` (`GITHUB_CALLBACK_URL`), fetches `GET /user` with a 10 s
  timeout and User-Agent, stores the access token (and refresh token/expiry when GitHub
  returns them) encrypted with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`), and redirects to
  `FRONTEND_URL`. Login success redirects to `/auth/github/callback#code=<signed 60 s
  exchange code>`; `POST /auth/github/exchange` trades it for the app JWT. Link conflicts
  (GitHub id already linked to another developer, or a different GitHub account already
  linked to this developer) are rejected; relinking the same account is idempotent. The
  link write is conditional on the developer still being unlinked or holding the same
  `githubId`, so two concurrent callbacks with different GitHub accounts cannot overwrite
  each other: the loser is rejected with `already_linked`.
  Errors redirect to the frontend (`not_linked`, `access_denied`, `invalid_state`,
  `oauth_failed`, `github_taken`, `already_linked`); tokens, `githubId` and the temporary
  GitHub `code` are never exposed in responses, Swagger or logs. `GET/PATCH /developer/me`
  expose only `githubLinked` and `githubUsername`; public responses omit them. Token
  lifecycle: every successful GitHub login callback persists the freshly exchanged access
  token, refresh token and expiry encrypted; `GithubOAuthService.getValidAccessToken`
  refreshes tokens within one minute of expiry (`grant_type=refresh_token`) and stores the
  rotated encrypted pair; `withGithubAccessToken` retries a 401 once after refreshing and,
  on persistent 401/revocation, clears only the stored token fields (keeping `githubId`,
  `githubUsername` and `githubLinkedAt`, so GitHub login still works) and throws
  `GithubReauthorizationRequiredError`. Refresh errors distinguish GitHub's
  `bad_refresh_token` (revoked/expired) from transient/config failures (which keep the
  stored tokens); refreshes are coalesced per developer and DB writes are conditional on
  the previous refresh token to protect newer rotations. `GithubApiClient` throws
  `GithubUnauthorizedError` on 401 and `GithubTokenRefreshError` (with `githubError`) when
  refresh is rejected. No OAuth scopes are requested (public data only).

## 8. Data model

| Model | Key fields | Relations |
|---|---|---|
| `Developer` | UUIDv7 `id`, unique `email`/`username`, `passwordHash`, `role` (free text), `seniority`, `experienceYears`, `avatarStyle`, `avatarSeed`, `status`, `featured`, `systemRole`, `bio` (500), `readme`, social URLs; GitHub link fields: unique `githubId`, `githubUsername`, encrypted `githubAccessToken`/`githubRefreshToken`, `githubTokenExpiresAt`, `githubLinkedAt` | 1-N `Project`, 1-N `Cv`, N-M `Skill` through `DeveloperSkill` |
| `Skill` | UUIDv7 `id`, unique `name`, `category` | N-M `Developer` |
| `DeveloperSkill` | Composite PK `(developerId, skillId)` | Cascades on both FKs |
| `Project` | UUIDv7 `id`, `developerId`, `title`, `description`, `repoUrl`, `productionUrl` | Cascades from `Developer` |
| `Cv` | UUIDv7 `id`, `developerId`, `title`, `content`, `isDefault` | Used by the experimental `cv` module (`/cv`); endpoints and CV tool may change drastically |
| `GithubOAuthNonce` | `nonce` PK, `purpose` (`state`/`exchange`), `expiresAt`, `createdAt` | Single-use OAuth nonces; expired rows pruned on consume |

Enums: `Seniority`, `SkillCategory`, `AvatarStyle`, `DeveloperStatus`, `UserRole`.
`role` (job title) and `systemRole` (permissions) are different fields.

### Migrations

The history is baselined: `0_init`, `20261211130000_drop_uuidv7_defaults` and
`20261221173000_add_github_oauth` (adds the GitHub link columns, the unique `githubId`
index and the `GithubOAuthNonce` table). Prisma generates UUIDv7 ids with `uuid(7)`; the schema has no database-side
`uuidv7()` default.
`prisma migrate deploy` was verified from an empty database on PostgreSQL 17 and 18.
Existing databases were baselined with `prisma migrate resolve --applied 0_init` after
removing the four legacy `_prisma_migrations` rows. Never use `prisma db push` against
shared or production data.

### Seed

`prisma/seed.ts` is idempotent (`upsert`), refuses to run with `NODE_ENV=production`, and
needs `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD`. It seeds an admin, the base skill
catalogue and a test developer. The e2e global setup supplies its own fixture credentials
and runs the seed against the disposable test database.

## 9. Testing and CI

- **Unit tests (`pnpm test`):** 20 suites, 164 passing tests and 1 `it.todo`, database-free.
  `auth.service.spec.ts` covers register/login with hand-rolled Prisma and JWT mocks and
  real bcrypt; `github-oauth-state.service.spec.ts`, `token-cipher.spec.ts`,
  `github-api.client.spec.ts`, `github-oauth.service.spec.ts`,
  `github-link-race.spec.ts` and `github-token-lifecycle.spec.ts` cover the GitHub OAuth
  building blocks (signed
  state/exchange separation, AES-256-GCM token encryption, mocked GitHub HTTP calls,
  refresh-token rotation, `bad_refresh_token` invalidation, transient refresh failures,
  concurrent refresh coalescing, 401 retry/reauth, 60 s boundary, newer-token reuse,
  missing link/tokens, log redaction, link/unlink, conflicts, conditional link writes
  (concurrent race loser, unique-constraint mapping, missing developer), callback redirects,
  login token persistence and exchange);
  `register.dto.spec.ts` and `update-developer.dto.spec.ts` cover the
  validation rules (empty and whitespace-only names/usernames, null profile name, bio 500
  boundary, URL validation and null clearing, `status` enum and null rejection); `roles.guard.spec.ts` and `jwt.strategy.spec.ts` cover the auth building
  blocks; `developer.entity.spec.ts` covers the public/own serializer split (including the
  GitHub link fields);
  `app.setup.spec.ts` covers CORS origin resolution by `NODE_ENV`;
  `http-exception.filter.spec.ts` covers the global error filter (status/message mapping,
  validation message arrays, stable codes, 429 normalization, fallback code, generic 500
  without leaking details and server-side logging);
  `developer.service.spec.ts`, `project.service.spec.ts` and `skill.service.spec.ts`
  cover filters (including `remoteOk` true/false and the trimmed `search` OR over
  name/username/role, ignoring blank terms), pagination, ownership, duplicates,
  missing records, own-profile updates (including `status`), the admin featured toggle and
  the skill edit/delete transaction (case-insensitive duplicate check, 400 on empty
  payload, single transaction deleting only the skill's assignments and the skill), and
  clearing all skills with an empty array.
  `app.controller.spec.ts` covers the hello response; `prisma.service.spec.ts` is a
  smoke test; `openapi.spec.ts` validates the contract (paths, unique `operationId`s,
  non-empty schemas, login success status 200, bearer metadata, public profile without `email`, featured `limit`
  bounds, the `remoteOk` and `search` query parameters, the `status` enum on the profile update payload, empty-array clearing on `POST /skill/me`, project `:id` 400 responses, the admin featured/skill contracts and their 400/401/403/404/409 responses, and the stable error shape with its `code`
  enum on every documented error response).
- **The remaining todo is debt:** mixed-case skill duplicates (issue #59).
- **E2E (`pnpm test:e2e`):** 8 suites / 89 tests; boots the real `AppModule` through
  `configureApp` and covers register (201) and login (200), GitHub OAuth with a mocked
  provider (`test/github-oauth.e2e-spec.ts`: no-scope authorize URL, link/unlink with the
  browser state cookie, immutable `githubId`, encrypted tokens at rest, tokens hidden
  from responses, login via state cookie and one-time exchange code, token persistence on
  login, proactive refresh and revocation clearing token fields while keeping the link,
  401 refresh/retry, replay rejection for the login nonce and the exchange code, unlinked
  account rejection without creating a developer, denied authorization, invalid state,
  conflicts, a real PostgreSQL concurrent-link race where only one account wins, and
  provider failures), the link-race regression suite (`test/github-link-race.e2e-spec.ts`:
  same-developer race, link/login/unlink parity, two-developer same-account race, real
  unique-constraint collision, replayed callback and missing developer), `GET /developer` (including
  `remoteOk=true`/`false` filtering and 400 for invalid values), developer search
  (`test/developer-search.e2e-spec.ts`: case-insensitive fragments over name, username and
  role, AND with existing filters, pagination over matches, empty/whitespace terms, zero
  results, 400 for a repeated parameter, and no `email`/`passwordHash`), the featured `limit` validation
  (1 and 50 accepted, default 6, invalid values 400), the profile DTO validation (`bio`
  ≤ 500 with the 500 boundary accepted, social URLs with invalid values returning 400 and
  cleared with `null` persisted), empty/null/whitespace-only profile names and empty or
  whitespace-only registration fields rejected with 400, the public profile
  omitting `email` while `/developer/me` returns the own email, the 401/200 on
  `GET /developer/me`, the 401 on `PATCH /developer/me`, the 200 that persists
  `avatarStyle` and `avatarSeed` (plus their 400 validation), the 200 that persists
  `status` and exposes it in the public profile and list filter (plus 400 for invalid values), the 403 on `POST /skill` as
  a normal user, the transactional skill replacement (repeated names deduplicated; an
  empty array clears all skills and persists; a non-array payload stays 400; a forced
  database failure rolls back and keeps the previous skills), the admin endpoints
  (`test/admin.e2e-spec.ts`: featured toggle 401/403/400/404 and reflection in
  `GET /developer/featured` and the public profile; skill edit 401/403/400/404/409 and
  profile propagation; skill delete 401/403/400/404 and cleanup preserving other skills
  and projects), the 400 for an
  unknown DTO field, the project UUID validation (`GET`/`PATCH`/`DELETE /project/:id`
  return 400 for malformed ids; a valid UUIDv7 reaches the service and returns 404 when
  missing), the stable error format (`test/error-format.e2e-spec.ts`: 400/401/403/404/409
  and unknown routes carry `{ statusCode, message, error, code }`, and an unexpected error
  returns a generic 500 without leaking details), CORS (`test/cors.e2e-spec.ts`:
  localhost/`127.0.0.1` and production origins allowed outside production with
  credentials, unknown origins rejected, `NODE_ENV=production` excludes localhost while
  keeping the production origins) and the rate limits (20 allowed requests on the global
  default, 21st 429 with `RATE_LIMITED`; public developer reads allow 120 on
  `GET /developer/:username` and `GET /developer` and 60 on `GET /developer/featured`
  before 429; auth, own-profile and mutation routes stay at 20; independent client IPs
  via `X-Forwarded-For` through the trusted loopback proxy). `test/global-setup.ts`
  applies migrations and seeds the database; the harness fails closed without
  `TEST_DATABASE_URL`, with `NODE_ENV=production`, when it resolves to the same database as
  `DATABASE_URL`, or when a spec contains a focused test.
- **Disposable database:** `docker-compose.test.yml` runs PostgreSQL 18 on
  `127.0.0.1:55432` with tmpfs data; `pnpm test:e2e:db:up|down` manage it.
- **OpenAPI artifact:** `scripts/export-openapi.js` loads the compiled `dist/`, fails if
  the document exposes `passwordHash`, and writes `openapi.json`.
- **CI:** `.github/workflows/ci.yml` runs on `pull_request` and push to `dev`/`main` with
  Node 24 and pnpm cached, against a PostgreSQL 18 service container. Steps: frozen
  install → Prisma generate → create the second database → migrate deploy → lint →
  typecheck → build → OpenAPI export → unit tests → e2e. The required check is
  `Lint, build, unit tests and e2e`.

## 10. Operations

- **Build:** `pnpm build` (`nest build`) emits `dist/main.js`. `tsconfig.build.json`
  excludes `prisma.config.ts` and `prisma/seed.ts` on purpose.
- **Run:** `pnpm start:prod` runs `node dist/main`; PM2 wraps it on the VPS.
- **Migrations:** `pnpm prisma:deploy` in the deploy sequence; `prisma migrate dev` only
  on local databases you can reset.
- **Environment:** `DATABASE_URL`, `JWT_SECRET_KEY`, `PORT`, `NODE_ENV` (must be
  `production` on production servers; gates the CORS allowlist and the seed guard);
  `SEED_ADMIN_*` only for development/test seeding; `TEST_DATABASE_URL` for e2e;
  `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL`,
  `TOKEN_ENCRYPTION_KEY` (32 bytes) and optional `FRONTEND_URL` for GitHub OAuth.
  `.env` is untracked.
- **Deploy and rollback:** see the workspace `../RUNBOOK.md`. Current limitation: no
  health endpoint and no versioned PM2 ecosystem file. Rate limiting requires nginx to
  connect over loopback and overwrite `X-Forwarded-For` with the verified client IP
  (`set_real_ip_from` for Cloudflare ranges, `real_ip_header CF-Connecting-IP` and
  `proxy_set_header X-Forwarded-For $remote_addr`).

## 11. Conventions and invariants

- One module per domain: controller + service + DTOs, optional entity.
- Every input goes through a DTO with `class-validator`; the global pipe rejects unknown
  fields with 400.
- Public serializers must not expose `email`, `passwordHash` or GitHub token/link secrets.
  Public developer routes use `DeveloperPublicEntity`; `DeveloperEntity` keeps `email` and
  exposes only `githubLinked`/`githubUsername` for the authenticated own-profile routes
  (`/developer/me`). GitHub tokens and `githubId` are never exposed by any serializer.
- Multi-statement writes belong in `prisma.$transaction`.
- Add `@ApiProperty`/`@ApiOperation` to new or changed DTOs and routes; the CLI plugin
  fills the rest of the schema.
- Keep pnpm as the only package manager and `pnpm-lock.yaml` as the single lockfile.
- Before branching, sync `dev` with `main`; `dev` must contain `main` (standing rule so
  repository-wide files such as `AGENTS.md` are not lost).

## 12. Known debt

See the limitation table in [`README.md`](./README.md#known-limitations) for the full
list with roadmap IDs. Structural debt worth calling out:

- `Project.developerId` and `Cv.developerId` have no indexes.
- No environment validation.
- Swagger is publicly exposed in production.
- `GET /developer/:username` uses a wide `include` and filters `passwordHash` only at
  serialization time.

## 13. References

- Repo workflow: [`CONTRIBUTING.md`](./CONTRIBUTING.md)
- Repo README: [`README.md`](./README.md)
- Agent instructions: [`AGENTS.md`](./AGENTS.md)
- System architecture: [`../architecture.md`](../architecture.md)
- Roadmap: [`../ROADMAP.md`](../ROADMAP.md)
