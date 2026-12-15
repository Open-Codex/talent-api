# Remote OK filter — API prerequisite and web wiring (ROADMAP Paso 32, B-WEB-02)

Objective: make the explore "Remote OK" filter real end to end. The API gets an optional `remoteOk` boolean filter on `GET /developer` first; after the user deploys it to the VPS, the web sends `remoteOk=true` from the sidebar. The dead `language` filter plumbing stays untouched for a later step (user decision). No schema or dependency changes.
Branch: `fix/remote-ok-filter` (API); web follow-up `fix/remote-ok-filter-web` (opencodex).
Delivery: API issue + PR to `dev`, promote to `main`, sync `main` into `dev`, user deploys; then WEB PR.
Tests: API `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:e2e`; WEB `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

## Specs

- S1: `GET /developer` accepts an optional `remoteOk` query parameter with values `true` or `false` and filters by exact equality (`where.remoteOk`); omitting it leaves existing behavior unchanged.
- S2: Invalid `remoteOk` values return 400 with a validation message naming `remoteOk`; Swagger documents the parameter as a boolean query param and the OpenAPI contract test asserts it.
- S3: Unit tests prove the Prisma `where` contains `remoteOk: true` and `remoteOk: false` only when provided, while existing filters and pagination stay intact; e2e tests prove filtering against real rows with both values plus the 400 for an invalid value.
- S4: API docs (`README.md`, `ARCHITECTURE.md`, `AGENTS.md`) describe the new query param and updated test counts.
- S5: Existing checks stay green (lint 0/0, typecheck, build with `dist/main.js`, unit suite, e2e suite); no dependencies or Prisma schema changes.
- S6 (web follow-up, after the API is deployed): `DeveloperService.getAll` sends `remoteOk=true` when `filters.remote === "true"`; a unit test pins the wire mapping; the "Remote OK" control works end to end; `language` plumbing is left untouched per user decision.
- S7: API must be merged to `main` and deployed to the VPS before the WEB PR merges; the user performs the deploy and confirms.

## Tasks

- T1 — Sync `dev`, branch `fix/remote-ok-filter`, create issue #146 and this ODD document. Status: done.
- T2 — RED: unit, e2e and OpenAPI contract tests for the `remoteOk` filter. Status: done (unit 3 failed / 21 passed across the two focused specs; focused e2e got 400 expecting 200).
- T3 — GREEN: `QueryDeveloperDto` validation/transform, `DeveloperService.findAll` filter, Swagger, API docs. Status: done (unit 24/24 focused, e2e focused 1/1, full code checks green).
- T4 — Verification, commit, PR to `dev`, promote to `main`, sync `dev`, hand off deploy to the user. Status: in progress.
- T5 — WEB follow-up PR after the user deploys. Status: pending.

## Log

### L1 — 2026-12-15 — User request (Step 32)

> Ataquemos @ROADMAP.md la parte Fase 1 — Bugs (en orden) Paso 32 B-WEB-02
> WEB
> Filtro remoteOk real; retirar language (no existe en el modelo)
> Sin controles muertos; filtro funciona , si tienes dudas o debo hacer algo mientras estes atacando el problema, hazmelo saber. Antes de continuar, explicame si es totalmente necesario y que podria suceder si lo implemento. Una vez que me expliques, te confirmare si lo atacamos implementadolo o no

### L2 — 2026-12-15 — Authorization and scope decision

> Hagamos lo siguiente, si quiero aplicar el filtro de remote, no quites lo de language eso se vera mas adelante en los otros pasos. Necesitamos primero atacar la api, cuando me digas que tengo que deployarla, lo hago y luego continuas con Web

### L3 — 2026-12-15 — Design decisions

- The API does not expose a `remoteOk` filter today and the global `ValidationPipe` has `forbidNonWhitelisted: true`; sending `remoteOk` from the web before the API change would return 400 and `mock-actions` would render an empty list. The API lands first and is deployed before the web PR merges.
- `remoteOk` is parsed strictly from the query string: `"true"`/`"false"` become booleans, anything else stays as-is and fails `@IsBoolean()` with 400. `remoteOk=false` is honored (`!== undefined`, not truthiness).
- `language` cleanup is out of scope for this step (user decision).

### L4 — 2026-12-15 — Implementation

- `src/modules/developer/dto/query-developers.dto.ts`: added optional `remoteOk` boolean query parameter with explicit `@Transform` (`"true"`/`"false"` → boolean, anything else passes through), `@IsBoolean()` and `@ApiPropertyOptional({ type: Boolean, example: true })`.
- `src/modules/developer/developer.service.ts`: `findAll` maps `remoteOk !== undefined` to `where.remoteOk`.
- Tests: `developer.service.spec.ts` asserts `remoteOk: true` in the combined filter test and adds an explicit `remoteOk: false` test; `openapi.spec.ts` asserts the documented query parameter; `test/api.e2e-spec.ts` creates two same-role developers, sets one `remoteOk: false`, and verifies `remoteOk=true`/`false` results and the 400 for `remoteOk=maybe`.
- Docs: `README.md`, `ARCHITECTURE.md`, `AGENTS.md` updated with the parameter and counts (unit 14 suites / 66 passing + 1 todo; e2e 4 suites / 47 tests).

### L5 — 2026-12-15 — Local verification evidence

- RED: focused unit `developer.service.spec.ts` + `openapi.spec.ts` 3 failed / 21 passed (where missing `remoteOk`, OpenAPI parameter missing); focused e2e `filters the developer list by remoteOk` got 400 on `GET /developer?remoteOk=true&role=...`.
- GREEN: focused unit 24/24; focused e2e 1/1.
- Full: `pnpm lint` 0/0; `pnpm typecheck` clean; `pnpm build` emitted `dist/main.js`; `pnpm test --runInBand` 14 suites / 66 passed + 1 todo; fresh disposable DB `pnpm test:e2e --runInBand` 4 suites / 47 passed; `pnpm openapi:export` includes the `remoteOk` query parameter as boolean, no `passwordHash`.
