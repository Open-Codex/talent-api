# Swagger completo (ROADMAP Paso 12)

Objective: document every API endpoint with accurate request and response schemas, generate the OpenAPI document from a Nest CLI plugin configuration, and add a test that fails when a route is undocumented or a DTO schema is empty. No runtime behavior changes.
Branch: `docs/swagger`
Delivery: work-unit commits on the feature branch; push and PR are a separate user decision.
Tests: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:e2e`.

## Specs

- S1: Enable the `@nestjs/swagger` CLI plugin with `classValidatorShim: true` in `nest-cli.json`. The plugin must be declared under `compilerOptions` (the ROADMAP snippet shows it at the root, which Nest ignores).
- S2: Every controller operation has a non-empty `summary` and a unique `operationId`, plus `@ApiResponse` decorators for the success status and every error status the implementation can return (400, 401, 403, 404, 409 as applicable).
- S3: `@ApiParam` documents route params, `@ApiQuery` documents inline query params, and `@ApiBearerAuth` marks every operation behind `JwtAuthGuard`.
- S4: Every DTO property has an explicit `@ApiProperty`/`@ApiPropertyOptional` with type, enum, example, length or format information. Explicit decorators keep the document correct under `ts-jest`, where the CLI plugin does not run.
- S5: `ErrorResponseDto` documents the standard Nest error shape (`statusCode`, `message` string or string array, `error`) and is referenced by error responses.
- S6: Response schemas match the actual serialized payloads: list/featured developers expose the selected fields only, public profile and own profile expose their own field sets, and Skill/Project/CV responses expose the Prisma record shape.
- S7: A Jest test generates the OpenAPI document without a database and fails when an operation lacks `summary`/`operationId`, when an expected path+method is missing, when a `requestBody` or 2xx response schema resolves to an empty object, when a `$ref` is dangling, or when any component schema is empty.
- S8: `pnpm build` keeps emitting `dist/main.js`, `GET /api/docs` keeps serving the UI, and `GET /api/docs-json` serves the generated document.
- S9: No controller, service, guard, interceptor or DTO runtime behavior changes. Decorators are metadata only.
- S10: Document the current contract faithfully, including known Phase 1 changes (login still returns 201 until Step 31; the response documents 201).

## Tasks

- T1 — Sync check, branch `docs/swagger`, ODD document. Status: done.
- T2 — Common error/message DTOs, Swagger config factory, plugin in `nest-cli.json`. Status: done.
- T3 — Annotate the 11 input DTOs. Status: done.
- T4 — Add response schemas for Developer, Skill, Project, CV and Auth token; annotate `DeveloperEntity` and `CvEntity`. Status: done.
- T5 — Annotate the 6 controllers. Status: done.
- T6 — OpenAPI Jest test. Status: done (`src/openapi.spec.ts`, 8 assertions).
- T7 — Verify lint, typecheck, build, unit tests, e2e, docs JSON; review. Status: done (review approved, authority burned).

## Log

### L1 — 2026-12-12 — User request

> Ataquemos @ROADMAP.md la parte Paso 12 — API: Swagger completo, si tienes dudas o debo hacer algo mientras estes atacando el problema, hazmelo saber. Antes de continuar, explicame si es totalmente necesario y que podria suceder si lo implemento. Una vez que me expliques, te confirmare si lo atacamos implementadolo o no

### L2 — 2026-12-12 — User authorization

> si demosle, atacalo

### L3 — 2026-12-12 — Scope decisions

- The CLI plugin only runs under `nest build`/`nest start`, not under `ts-jest`. Explicit `@ApiProperty` decorators keep the OpenAPI test deterministic; the plugin stays enabled as a safety net for future DTOs.
- Response shapes come from a serialized or Prisma payload, not from the request DTOs: `findAll`/`findFeatured` select a subset without `email`, while `findByUsername` returns the full record with skills and projects. Three Developer response schemas model these sets.
- `POST /auth/login` currently returns 201 because it relies on the Nest default for `@Post`; the document records 201 and Step 31 will change both code and document to 200.
- `/api/docs` is already public in production through `configureApp`; this step does not gate it by environment.

### L4 — 2026-12-12 — Verification evidence

- `pnpm lint` 0 errors / 0 warnings; `pnpm typecheck` clean; `pnpm build` emits `dist/main.js`.
- `pnpm test`: 9 suites, 33 passed + 2 todo, including the 8 OpenAPI contract assertions.
- `pnpm test:e2e`: 5/5 against the disposable PostgreSQL container (migrations + seed).
- Built app smoke: `GET /api/docs` 200, `GET /api/docs-json` 200 with 20 operations, 14 paths, 22 component schemas and no empty schema.
- Response schemas are the serialized shapes: `DeveloperListResponseDto` for listings, `DeveloperProfileDto` for the public profile, `DeveloperOwnDto` for `PATCH /developer/me`.
- Known contract, intentional: `POST /auth/login` documents 201 until Step 31 changes it to 200.

### L5 — 2026-12-12 — Native review outcome

- Lineage `review-46f992045a29b3c9`, lenses `review-risk` + `review-readability`, refuter and targeted validator; final state `approved`, authority burned.
- Blocking finding (corroborated): the Swagger CLI plugin added `passwordHash` to the built document because `classTransformerShim` was off. Fixed with `classTransformerShim: true`; verified the generated JSON no longer contains it.
- Non-blocking advisories resolved in a follow-up commit: `POST /skill/me` documented 200 while the handler returns 201; the security test now states it checks bearer metadata, and a new assertion pins the documented success status per operation; Developer entity types now match the documented enums and `ProjectResponseDto[]`; dead `Expose();` removed from `CvEntity`.
- Deferred: `GET /developer/:username` still exposes `email` at runtime and in the contract; Step 23 removes both. The ts-jest contract test cannot observe CLI-plugin metadata, so Step 13 CI should assert the generated `openapi.json` has no `passwordHash` and that documented statuses match the handlers.

### L6 — 2026-12-12 — Follow-up assessment

- Commit `5c25a09` assessed against the acknowledged boundary `aa1dd91`: medium risk, `under_budget`, review not required.
- Final branch verification: `pnpm lint` 0/0, `pnpm typecheck` clean, `pnpm build` emits `dist/main.js`, `pnpm test` 9 suites / 34 passed + 2 todo, `pnpm test:e2e` 5/5 against the disposable database.
- Step 13 follow-up: validate the built `openapi.json` in CI (no `passwordHash`; documented success statuses match the handlers).



