# OpenCodex Talent API

<div align="center">
  <h3>Powered by NestJS and Prisma</h3>
  <p>The type-safe REST API behind OpenCodex Talent Hub: authentication, developer profiles, skills and projects.</p>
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
| Docs | Swagger / OpenAPI |
| Rate limiting | `@nestjs/throttler` |
| Tests | Jest 30 + Supertest |

## Requirements

- **Node.js `^20.19 || ^22.12 || >=24`** (Prisma 7 requirement; NestJS 11 needs `>=20`).
- **pnpm 11** (the repository currently tracks both `pnpm-lock.yaml` and `package-lock.json`; the installed workspace uses pnpm).
- PostgreSQL 18 if you rely on the `uuidv7()` migration function.

## Getting started

```bash
git clone https://github.com/Open-Codex/talent-api.git
cd talent-api
pnpm install
```

Create `.env`:

```env
DATABASE_URL="postgresql://user:password@host:5432/opencodex_talent?schema=public"
JWT_SECRET_KEY="change-me"
PORT=5000
```

> The variable is `JWT_SECRET_KEY`, not `JWT_SECRET`. Older docs used the wrong name and authentication silently failed.

Generate the Prisma client and prepare the schema:

```bash
pnpm exec prisma generate
pnpm exec prisma migrate dev
```

Start the API:

```bash
pnpm start:dev
```

- API base: `http://localhost:5000/api/v1`
- Swagger UI: `http://localhost:5000/api/docs`

### Migration notes

`prisma migrate deploy` works from an empty database: the committed history is a baseline (`0_init`) plus `20261211130000_drop_uuidv7_defaults`.

Do **not** use `prisma db push` against shared or production data. That is how the drift appeared. For an existing database, baseline the migrations before adding new ones.

## Seed data and test database

`pnpm db:seed` is idempotent and inserts:

- an `ADMIN` developer built from `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`;
- the base skills catalogue;
- a test developer (`developer@opencodex.test`, username `seed-developer`) with skills and projects.

Both seeded accounts authenticate with the `SEED_ADMIN_PASSWORD` value. Set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in `.env` (or export them) before running the seed; without them it fails fast. The script refuses to run when `NODE_ENV=production` and never runs automatically.

`TEST_DATABASE_URL` is only a place to keep the test branch connection string: the Prisma and seed commands read `DATABASE_URL`, so pass it explicitly when targeting the test database (for example `DATABASE_URL="$TEST_DATABASE_URL" pnpm db:seed`).

Use a database that is not the `dev` branch or production. Two options:

**Docker (PostgreSQL 18):**

```bash
docker run -d --name opencodex-test-db \
  -e POSTGRES_USER=opencodex \
  -e POSTGRES_PASSWORD=opencodex \
  -e POSTGRES_DB=opencodex_test \
  -p 55432:5432 postgres:18-alpine

export DATABASE_URL="postgresql://opencodex:opencodex@localhost:55432/opencodex_test"
pnpm prisma:deploy
pnpm db:seed # requires SEED_ADMIN_EMAIL/SEED_ADMIN_PASSWORD in .env
pnpm db:seed # the second run must not duplicate data
```

**Neon branch:** create a branch that is not `dev` or production (the `testing` branch is reserved for this), run the commands with `DATABASE_URL` set to that branch (for example from `TEST_DATABASE_URL`), then `pnpm prisma:deploy && pnpm db:seed`.

## Scripts

| Script | Description |
|---|---|
| `pnpm start:dev` | Watch mode |
| `pnpm build` | `nest build` |
| `pnpm start:prod` | **Broken**: points to `dist/main`, build emits `dist/src/main.js` (R-T05) |
| `pnpm lint` | ESLint with `--fix` |
| `pnpm format` | Prettier |
| `pnpm test` | Jest unit specs (partly non-functional, see below) |
| `pnpm test:e2e` | E2E suite (only `GET /` today) |
| `pnpm db:seed` | Idempotent seed for test and development databases |

Database scripts: `pnpm prisma:generate`, `pnpm prisma:migrate`, `pnpm prisma:deploy` and `pnpm db:seed`.

## API surface

Global prefix: `/api/v1`. All routes below are relative to it.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/` | Public | Health-ish “Hello World” |
| POST | `/auth/register` | Public | Create developer, returns `{ access_token }` |
| POST | `/auth/login` | Public | Returns `{ access_token }` |
| GET | `/developer` | Public | Paginated directory (`page`, `limit` ≤ 50, `stack`, `location`, `seniority`, `status`, `role`) |
| GET | `/developer/featured` | Public | Featured profiles (`limit` unvalidated) |
| GET | `/developer/:username` | Public | Profile with skills and projects |
| PATCH | `/developer/me` | JWT | Update own profile |
| GET | `/skill` | Public | Full skill catalogue |
| POST | `/skill` | JWT + `ADMIN` | Create a skill |
| POST | `/skill/me` | JWT | Replace own skills |
| POST | `/project` | JWT | Create project |
| GET | `/project/me` | JWT | Own projects |
| PATCH | `/project/:id` | JWT + owner | Update project |
| DELETE | `/project/:id` | JWT + owner | Delete project |

Paginated responses use `{ data, meta: { total, page, lastPage } }`.

## Authentication and authorization

- JWT payload: `{ sub, email, systemRole }`, signed with `JWT_SECRET_KEY`, valid for 7 days.
- `systemRole` is `USER` by default; the register endpoint cannot set it. `ADMIN` is assigned out of band.
- `JwtAuthGuard` protects private routes; `RolesGuard` checks `@Roles(...)` metadata.
- There is no global auth guard: new endpoints are public unless you add `@UseGuards(JwtAuthGuard)`.
- Login failures return the same message for unknown email and wrong password.

## Data model

| Model | Notes |
|---|---|
| `Developer` | UUIDv7 id, unique `email`/`username`, `passwordHash`, `role` (free text), `seniority`, `status`, `avatarStyle`, `avatarSeed`, `featured`, `systemRole`, bio/readme/social URLs |
| `Skill` | Unique name + `SkillCategory` |
| `DeveloperSkill` | Many-to-many join with cascading deletes |
| `Project` | Belongs to a developer; `title`, `description`, `repoUrl`, `productionUrl` |
| `Cv` | Model exists but has no module, service or endpoint |

Enums: `Seniority`, `SkillCategory`, `AvatarStyle`, `DeveloperStatus`, `UserRole`.

`role` (job title, free text) and `systemRole` (permission role) are different things. Do not conflate them.

## Testing reality

Observed on 2026-12-10 with `npx jest --runInBand`: **8 of 10 suites fail, 2 pass (2 tests)**. The failures are module resolution (services import `src/prisma/prisma.service` while Jest uses `rootDir: src`), not assertion failures.

- The e2e suite only checks `GET /` returns `"Hello World!"`, without the global prefix or a test database.
- There is no CI workflow.

Do not assume the suite proves behavior. Critical paths (register, login, guards, DTO validation) need real tests.

## Security notes

- Never expose `email` or `passwordHash` in public responses. The current `GET /developer/:username` still exposes `email` (see `../architecture.md` §7.2).
- `@nestjs/throttler` `ttl` is in **milliseconds**: the current `ttl: 60` means 20 requests per 60 ms, effectively no limit.
- CORS only allows `https://opencodex.app`; local development needs an explicit `localhost` origin.
- Swagger is publicly reachable in production; do not document internal-only endpoints or secrets.

## Related docs

- Product: [`../OPENCODEX.md`](../OPENCODEX.md)
- Architecture: [`../architecture.md`](../architecture.md)
- Roadmap: [`../ROADMAP.md`](../ROADMAP.md)
- Agent instructions: [`AGENTS.md`](./AGENTS.md)

## License

Apache License 2.0. See [`LICENSE`](./LICENSE).

> Note: `package.json` still declares `"license": "UNLICENSED"`. The `LICENSE` file is authoritative; aligning the metadata is tracked in the roadmap (R-X04).
