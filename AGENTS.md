# talent-api — backend agent instructions

NestJS 11 + Prisma 7 REST API for OpenCodex Talent Hub. Root workspace context: `../AGENTS.md`.

## Stack

- NestJS `11.x` (`@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`), Express adapter.
- Prisma `7.x` with `@prisma/adapter-pg` (driver adapter), PostgreSQL (Neon).
- `@nestjs/jwt` + `passport-jwt` (7-day tokens), `bcrypt` cost 10.
- `class-validator` / `class-transformer`, `@nestjs/swagger`, `@nestjs/throttler`.
- Jest 30 + Supertest.
- Node `^20.19 || ^22.12 || >=24` (Prisma 7 requirement).

## Commands

```bash
pnpm start:dev      # watch mode, http://localhost:5000/api/v1
pnpm build
pnpm start:prod     # node dist/main.js; run pnpm build first
pnpm typecheck
pnpm lint           # check only; pnpm lint:fix applies fixes
pnpm test
pnpm test:e2e
pnpm test:e2e:db:up
pnpm test:e2e:db:down
pnpm prisma:generate
pnpm prisma:migrate
pnpm prisma:deploy
pnpm db:seed
pnpm openapi:export   # requires pnpm build first; writes openapi.json
```

`pnpm start:prod` runs `node dist/main.js` (ROADMAP Step 2); run `pnpm build` first.

`pnpm db:seed` (ROADMAP Step 7) is idempotent, refuses to run with `NODE_ENV=production`, and needs `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD`. Seed the test database only, never dev or production.

## Structure

| Path | Purpose |
|---|---|
| `src/main.ts` | Thin bootstrap: creates the app, calls `configureApp`, listens on `PORT` |
| `src/app.setup.ts` | Shared wiring: trust proxy, prefix, CORS, helmet, validation pipe, Swagger (reused by e2e) |
| `src/app.module.ts` | Root wiring + throttler guard + global exception filter |
| `src/modules/auth/` | Register, login, JWT strategy, GitHub OAuth link/login (`github/` subfolder) |
| `src/modules/developer/` | Public directory/profile, own-profile read and update, admin featured toggle |
| `src/modules/skill/` | Catalogue, admin create/edit/delete, self-assign |
| `src/modules/project/` | Authenticated project CRUD |
| `src/prisma/` | Global `PrismaService` |
| `src/common/` | Guards, decorators, serializer interceptor, global `HttpExceptionFilter` |
| `prisma/schema.prisma` | Data model and enums |

Empty files that are placeholders, not features: `src/config/configuration.ts`, `src/config/env.validation.ts`, `src/common/dto/pagination.dto.ts`.

## Conventions

- Tabs, single quotes, trailing commas (Prettier config).
- One module per domain: controller + service + DTOs + optional entity.
- Every input goes through a DTO with `class-validator`. The global pipe uses `whitelist` + `forbidNonWhitelisted`: an undeclared field is a 400, not ignored. Constraints live on the DTOs: `UpdateDeveloperDto` validates `bio` ≤ 500, `@IsUrl()` on social URLs, a non-empty/non-whitespace `name`, the `status` enum (`AVAILABLE`, `BUSY`, `UNAVAILABLE`; explicit `null` rejected via `@ValidateIf`), and rejects explicit `name: null` via `@ValidateIf`; `RegisterDto` rejects empty or whitespace-only `name`/`username` (B-API-10, Step 41).
- Guards are per route: `@UseGuards(JwtAuthGuard)` and `@Roles('ADMIN')` for admin-only. There is no global auth guard; a new endpoint is public unless guarded. Admin moderation: `PATCH /developer/:id/featured`, `PATCH /skill/:id` and `DELETE /skill/:id` use `@UseGuards(JwtAuthGuard, RolesGuard)` + `@Roles(UserRole.ADMIN)`. `DELETE /skill/:id` removes only that skill's `DeveloperSkill` rows and the skill itself in one `prisma.$transaction` (profiles keep other skills and projects); `PATCH /skill/:id` normalizes the name and checks duplicates case-insensitively (409).
- Password hashes never leave the service. Public serializers must not expose `email`: public developer routes use `DeveloperPublicEntity`; `DeveloperEntity` keeps `email` for the authenticated own-profile routes (`/developer/me`, `PATCH /developer/me`).
- Prisma access lives in services, never in controllers.
- Use `prisma.$transaction` when a write spans more than one statement (e.g. replacing skills).
- Swagger: add `@ApiProperty` / `@ApiOperation` to new or changed DTOs and routes. The CLI plugin is enabled in `nest-cli.json` (`classValidatorShim` + `classTransformerShim`), so it fills the schema from decorators and types; keep decorators explicit for enums, examples and optional fields.
- Return the existing shapes: paginated lists are `{ data, meta: { total, page, lastPage } }`; delete/assign operations return `{ message }`.
- Every error response goes through the global `HttpExceptionFilter` (`APP_FILTER` in `AppModule`) and returns `{ statusCode, message, error, code }`. `message` is a string or a validation message array; `code` is the stable machine-readable code: `VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500), with `HTTP_ERROR` as the fallback for other 4xx statuses. Do not bypass the filter with ad-hoc error payloads. Unexpected exceptions return a generic 500 `Internal server error` without leaking details and are logged server-side; throttler headers (`Retry-After`, `X-RateLimit-*`) must be preserved on 429. Swagger documents the shape in `ErrorResponseDto`.
- Path parameters that map to `@db.Uuid` columns use `ParseUUIDPipe` so malformed ids return 400 before Prisma (applied to all `/project/:id` routes and the admin moderation routes `PATCH /developer/:id/featured`, `PATCH /skill/:id`, `DELETE /skill/:id`).
- GitHub OAuth (Step 46) only links an existing email+password account from the dashboard (`POST/DELETE /auth/github/link`, JWT) and logs linked accounts in (`GET /auth/github/login`, `GET /auth/github/callback`, `POST /auth/github/exchange`). There is no OAuth registration and no auto-link by email/username. Identity is the immutable GitHub numeric id stored as a unique string (`githubId`), never the username; authorize requests ask for no OAuth scopes. `state` is HMAC-signed (keys derived from `JWT_SECRET_KEY` with separate `login`/`link`/`exchange` contexts), expires in 10 minutes, and both login and link flows bind it to the HttpOnly `oct_github_oauth_state` cookie nonce set at start; the callback requires the matching cookie nonce. State and exchange nonces are single-use via `GithubOAuthNonce` (expired rows pruned on consume). Tokens are AES-256-GCM encrypted at rest with `TOKEN_ENCRYPTION_KEY` and must never appear in responses, Swagger or logs; the callback must not throw through the global filter (it logs `request.url`, which carries the temporary `code`). Token lifecycle (pre-47/48): every successful login callback re-encrypts and stores the fresh access/refresh/expiry; `GithubOAuthService.getValidAccessToken` refreshes tokens within 60 s of expiry via `grant_type=refresh_token` and persists the rotated pair; `withGithubAccessToken` retries a 401 once after refreshing, then on persistent 401/revocation clears only the token fields (keeping `githubId`/`githubUsername`/`githubLinkedAt` so GitHub login still works) and throws `GithubReauthorizationRequiredError`. Only GitHub's `bad_refresh_token` (or an expired token without refresh token) clears tokens; transient/config failures propagate without clearing. Refreshes are coalesced per developer and writes are conditional on the previous encrypted refresh token. `linkAccount` writes atomically with a conditional `updateMany` (`githubId` null or the same target) so two concurrent callbacks with different GitHub accounts cannot overwrite each other (the loser gets a 409 that maps to `already_linked`; the unique `githubId` index still maps same-account races to `github_taken`). `GithubApiClient` throws `GithubUnauthorizedError` on 401 and `GithubTokenRefreshError` with `githubError` when refresh is rejected. `GET/PATCH /developer/me` expose only `githubLinked`/`githubUsername`; `DeveloperPublicEntity` excludes them.
- GitHub OAuth env vars: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL`, `TOKEN_ENCRYPTION_KEY` (32 bytes hex/base64), optional `FRONTEND_URL`. Leaving the client values empty disables OAuth without breaking the rest of the API; e2e tests set test values in `test/setup-env.ts` and mock GitHub with `global.fetch`.

## Prisma workflow (read before touching the schema)

1. Edit `prisma/schema.prisma`.
2. `pnpm prisma:generate`.
3. Create a migration with `pnpm prisma:migrate --name <name>` **only** on a local/dev database you can reset.
4. Never use `prisma db push` against shared or production data. The committed baseline (`0_init` + `drop_uuidv7_defaults`) is the source of truth.

Migrations (ROADMAP Step 6): the history is baselined with `0_init` and
`20261211130000_drop_uuidv7_defaults`; `20261221173000_add_github_oauth` adds the GitHub
link columns, the unique `githubId` index and the `GithubOAuthNonce` table. `migrate deploy` from an empty database
was verified on PostgreSQL 17 and 18. Prisma generates UUIDv7 IDs with
`uuid(7)`, so the schema has no database-side `uuidv7()` default.

Known schema problems:

- `Project.developerId` and `Cv.developerId` have no indexes.
- `Cv` is served by the experimental `cv` module (5 JWT endpoints under `/cv`) in a testing phase: both the endpoints and the CV tool may change drastically, and it only has OpenAPI contract coverage (no dedicated unit or e2e specs).

## Security rules

- `JWT_SECRET_KEY` is the env var; `JWT_SECRET` is wrong (old README). Never log the secret or the token.
- Login must return the same error for unknown email and wrong password (it currently does).
- Public profile responses must exclude `email` and `passwordHash`.
- Rate limiting is global via `@nestjs/throttler`: 20 requests per minute per client IP and route handler, stored in memory; the 21st returns 429 with `Retry-After`. Public developer reads override it with `@Throttle`: `GET /developer/:username` and `GET /developer` 120/min, `GET /developer/featured` 60/min (B-API-12). Auth, dashboard, mutations and private routes keep the 20/min default. `ttl` is in milliseconds, so keep using `minutes()`/`seconds()` helpers. Per-IP buckets depend on `trust proxy: 'loopback'` and on nginx overwriting `X-Forwarded-For` with the verified client IP (`set_real_ip_from` Cloudflare ranges + `real_ip_header CF-Connecting-IP`); keep both in sync.
- CORS resolves origins from `NODE_ENV` (`resolveCorsOrigins` in `src/app.setup.ts`): `production` allows only `https://opencodex.app` and `https://cv.opencodex.app`; any other value (development, test or unset) also allows `http://localhost:3000` and `http://127.0.0.1:3000`. Production must set `NODE_ENV=production` in the VPS `.env` (B-API-05 / Step 25).
- Swagger is publicly reachable in production. Do not add secrets or internal-only routes to it without deciding exposure.
- GitHub OAuth secrets (`GITHUB_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY`) are server-only. GitHub tokens are encrypted at rest; never log tokens, authorization codes, state nonces or exchange codes. The OAuth callback handles every error by redirecting to the frontend so the global exception filter never logs the callback URL with its temporary `code` query parameter. Public responses must not expose `githubId`, tokens or GitHub link fields.

## Testing reality

Updated 2026-12-31: `pnpm test` is green with **20 suites, 164 passing tests and 1 todo**. `auth.service.spec.ts` covers register/login with hand-rolled Prisma and Jwt mocks (real bcrypt); `github-oauth-state.service.spec.ts`, `token-cipher.spec.ts`, `github-api.client.spec.ts`, `github-oauth.service.spec.ts`, `github-link-race.spec.ts` and `github-token-lifecycle.spec.ts` cover the GitHub OAuth building blocks (state/exchange signing separation, AES-256-GCM token encryption, mocked GitHub HTTP calls, refresh-token rotation, `bad_refresh_token` invalidation, transient failures, concurrent refresh coalescing, 401 retry/reauth, 60 s boundary, newer-token reuse, missing link/tokens, log redaction, link/unlink, conflicts, conditional link writes with race-loser/unique-constraint/missing-developer paths, callback redirects, login token persistence and exchange); `register.dto.spec.ts` and `update-developer.dto.spec.ts` cover the validation rules (empty and whitespace-only names/usernames, null profile name, bio 500 boundary, URL validation and null clearing, `status` enum and null rejection); `roles.guard.spec.ts` covers the role gate; `jwt.strategy.spec.ts` covers the payload mapping; `developer.entity.spec.ts` covers the public/own serializer split (including GitHub link fields); `app.setup.spec.ts` covers CORS origin resolution by `NODE_ENV`; `http-exception.filter.spec.ts` covers the global error filter (status/message mapping, validation arrays, stable codes, 429 normalization, fallback code, generic 500 without leaks and server-side logging); `developer.service.spec.ts`, `project.service.spec.ts` and `skill.service.spec.ts` cover the domain services (filters including `remoteOk` true/false and the trimmed case-insensitive `search` OR over name/username/role with blank terms ignored, pagination, ownership, duplicate and missing records, own-profile reads and updates, featured default limit, admin featured toggle, skill edit/delete transaction with case-insensitive duplicate check and single-transaction association cleanup, transactional skill replacement with deduplication and clearing with an empty array) with mocked Prisma; `openapi.spec.ts` validates the generated contract (paths, unique operationIds, non-empty schemas, login success status 200, bearer metadata, public profile without `email` or GitHub link fields, the GitHub OAuth routes and exchange body, featured `limit` bounds 1–50 and 400 response, the `remoteOk` and `search` query parameters, the `status` enum on the profile update payload, empty-array clearing on `POST /skill/me`, project `:id` 400 responses, admin featured/skill contracts and their 400/401/403/404/409 responses, and the stable error shape with its `code` enum on every documented error response). The remaining todo documents mixed-case duplicate skills (issue #59). Unit tests stay database-free: mock `PrismaService`; only the e2e suite uses the test database.

- `pnpm test:e2e` (8 suites / 89 tests) boots the real `AppModule` through `configureApp` (the same prefix, `ValidationPipe`, CORS, helmet and Swagger wiring as `main.ts`) and covers register (201) and login (200), the GitHub OAuth flow with a mocked provider (`test/github-oauth.e2e-spec.ts`: no-scope authorize URL, link/unlink with the browser state cookie, immutable `githubId`, encrypted tokens at rest, tokens hidden from own and public responses, login via state cookie and one-time exchange code, token persistence on login, proactive refresh and revocation clearing token fields while keeping the link, 401 refresh/retry, replay rejection for the login nonce and the exchange code, unlinked account rejection without creating a developer, denied authorization, invalid state, conflicts, a real PostgreSQL concurrent-link race where only one account wins and the stored row stays consistent, and provider failures), the link-race regression suite (`test/github-link-race.e2e-spec.ts`: same-developer concurrent race, first link/idempotent relink/login/unlink parity, two-developer same-account race, real unique-constraint collision, replayed callback and missing developer), `GET /developer` (including `remoteOk=true`/`false` filtering and 400 for invalid values), developer search (`test/developer-search.e2e-spec.ts`: case-insensitive fragments over name/username/role, AND with filters, pagination over matches, empty/whitespace terms, zero results, 400 for a repeated parameter, no `email`/`passwordHash`), the featured `limit` validation (1 and 50 accepted, default 6, invalid values 400), the profile DTO validation (`bio` ≤ 500 with the 500 boundary accepted, social URLs invalid → 400 and cleared with `null` persisted), empty/null/whitespace-only profile names and empty or whitespace-only registration fields rejected with 400, the public profile omitting `email` while `/developer/me` returns the own email, the 401/200 on `GET /developer/me`, the 401 on `PATCH /developer/me`, the 200 that persists `avatarStyle` and `avatarSeed` (plus their 400 validation), the 200 that persists `status` and exposes it in the public profile and list filter (plus 400 for invalid values), the 403 on `POST /skill` as a normal user, the transactional skill replacement (repeated names deduplicated, including casing variants; an empty array clears all skills and persists; a non-array payload stays 400; a forced database failure rolls back and keeps the previous skills), the admin endpoints (`test/admin.e2e-spec.ts`: featured toggle 401/403/400/404 and reflection in `GET /developer/featured` and the public profile; skill edit 401/403/400/404/409 and profile propagation; skill delete 401/403/400/404 and cleanup preserving other skills and projects), the 400 for an unknown DTO field, the project UUID validation (`GET`/`PATCH`/`DELETE /project/:id` return 400 for malformed ids; a valid UUIDv7 reaches the service and returns 404 when missing), the stable error format (`test/error-format.e2e-spec.ts`: 400/401/403/404/409 and unknown routes carry `{ statusCode, message, error, code }`, and an unexpected error returns a generic 500 without leaking details), CORS (`test/cors.e2e-spec.ts`: production origins and localhost/`127.0.0.1` allowed outside production with credentials, unknown origins rejected, `NODE_ENV=production` excludes localhost) and the rate limits (`test/rate-limit.e2e-spec.ts`: global default 20 allowed and 21st 429 with `RATE_LIMITED`; public developer reads 120/60/120 allowed and 121st/61st/121st 429; auth, own-profile and mutation routes stay at 20; independent client IPs through the trusted loopback proxy).
- The e2e harness refuses to run unless `TEST_DATABASE_URL` is set, differs from `DATABASE_URL`, `NODE_ENV` is not `production`, and no e2e spec contains a focused test (`.only`/`fit`/`fdescribe`). `test/global-setup.ts` applies migrations and runs the idempotent seed before the suite; `test/setup-env.ts` re-applies the URL inside every worker.
- `pnpm test:e2e:db:up` starts the disposable PostgreSQL container from `docker-compose.test.yml` (loopback `127.0.0.1:55432`, data on tmpfs); `pnpm test:e2e:db:down` removes it and discards the data. Never point `TEST_DATABASE_URL` at dev or production.
- `src/app.controller.spec.ts` covers the hello response; `src/prisma/prisma.service.spec.ts` is a smoke test.
- Do not report “all tests pass” as proof of behavior. When you change a critical path, add or fix a real test and run it explicitly.
- CI (`.github/workflows/ci.yml`, ROADMAP Step 13) runs on every pull request and on pushes to `dev`/`main`: frozen install, Prisma generate, a migrate deploy on a fresh database, lint, typecheck, build, unit tests, e2e against a PostgreSQL 18 service container, and an OpenAPI export uploaded as an artifact.

## Change discipline

- Keep the module boundary: a change to developer data belongs in `developer`, not in `skill` or `project`.
- pnpm is the only package manager (single `pnpm-lock.yaml`; ROADMAP R-T01 / Step 2). Do not add dependencies outside an authorized task.
- Before branching, sync `dev` with `main` (`git fetch origin && git checkout dev && git merge origin/main`); `dev` must include `main` (standing rule, so files like this one do not disappear).
- Verification for this repo: `pnpm typecheck`, `pnpm build`, the focused test(s) you added or touched, and a manual request against the endpoint when behavior is user-visible. Report exact commands and observed results.
