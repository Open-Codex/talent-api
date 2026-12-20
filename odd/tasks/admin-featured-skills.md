# Admin mínimo: featured y moderación de skills (ROADMAP Paso 44)

Objective: add ADMIN endpoints (`RolesGuard`) to toggle `featured` on a developer and edit/delete catalogue skills, then expose both from `/admin` in `opencodex` with confirmations for edit/delete. API first, user deploys, then WEB. No schema migration and no new dependencies.
Branch: `feat/admin-featured-skills` (API); WEB `feat/admin-featured-skills` (`opencodex`).
Delivery: API issue #161 + PR to `dev`, promote to `main`, sync `main` into `dev`, user deploys; then WEB issue + PR to `main` (web `dev` mirror) and docs repo PR for workspace docs.
Tests: API `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:e2e`, `pnpm openapi:export`; WEB `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm api-types:check`.

## Specs

- S1: `PATCH /developer/:id/featured` is ADMIN-only (`JwtAuthGuard` + `RolesGuard` + `@Roles(UserRole.ADMIN)`) with body `{ featured: boolean }`; it persists `Developer.featured` and returns the minimal admin summary `{ id, username, name, featured }` (no `email`/`passwordHash`; intentional projection, not the full public profile). 401 without token, 403 for non-admin, 400 for malformed id or invalid body (missing field, non-boolean, unknown field), 404 for unknown id. `GET /developer/featured` reflects the mark; the home reflects it within its 300 s cache.
- S2: `PATCH /skill/:id` is ADMIN-only and edits `name` and/or `category` (at least one field required); name is trimmed and lowercased, non-empty and unique case-insensitively (409 on duplicate); 400 malformed id, invalid/empty payload or unknown field, 404 missing skill; returns `SkillResponseDto`, and profiles that reference the skill see the updated name/category.
- S3: `DELETE /skill/:id` is ADMIN-only; in one transaction it deletes only the `DeveloperSkill` rows for that skill and the skill itself, leaving other skills, projects and developer accounts intact; 400 malformed id, 401, 403, 404 missing; returns `MessageResponseDto`.
- S4: Swagger/OpenAPI documents all new operations, bodies, params, 401/403/400/404/409 responses and bearer security; `openapi.spec.ts` pins them; unit tests (`skill.service.spec.ts`, `developer.service.spec.ts`) and e2e (`test/admin.e2e-spec.ts`) cover success and error paths, including profile update after edit and association cleanup after delete.
- S5: API docs updated (`README.md`, `ARCHITECTURE.md`, `AGENTS.md`); no schema migration or dependency changes. API merges before WEB (contract order).
- S6: WEB `/admin` lists developers and toggles `featured` with feedback and accessible states (accessible labels, `aria-pressed`/status announcements), and allows editing and deleting catalogue skills; both edit and delete require an explicit confirmation step before sending the request (no request until confirm; cancel leaves data untouched), and delete warns that the skill is removed from every profile. Success/error feedback uses accessible roles.
- S7: WEB API layer updates: `SkillService.update/delete`, featured toggle client method; regenerate `lib/api/openapi.gen.ts` from the new API `openapi.json`; UI tests in `app/admin/__tests__/page.test.tsx` cover featured toggle, edit confirmation/cancel/confirm, delete confirmation/cancel/confirm, error feedback and non-admin redirect.
- S8: WEB docs updated (`README.md`, `ARCHITECTURE.md`, `AGENTS.md`) and workspace docs (`architecture.md`, `AGENTS.md`, `ROADMAP.md` Paso 44 checked + execution record); all checks green in both repos.

## Tasks

- T1 — Sync API `dev`, branch `feat/admin-featured-skills`, issue #161 and this ODD document. Status: done.
- T2 — RED: API unit, e2e and OpenAPI contract tests for featured toggle, skill edit and skill delete. Status: done (unit + OpenAPI failed before implementation: `setFeatured`/`updateSkill`/`deleteSkill` missing, OpenAPI expectations mismatched; e2e spec written before code).
- T3 — GREEN: DTOs, service methods, controller endpoints, Swagger and API docs. Status: done.
- T4 — API verification, independent verification + native review, PR to `dev`, promote to `main`, sync `main` into `dev`; hand off deploy to the user. Status: in progress.
- T5 — User deploys the API to the VPS. Status: pending.
- T6 — WEB: branch, issue, regenerate OpenAPI types, `/admin` featured management + skill edit/delete with confirmations, UI tests and docs. Status: pending.
- T7 — WEB verification, PR to `main`, docs repo PR (workspace docs + ROADMAP), mirror update. Status: pending.

## Log

### L1 — 2026-12-20 — User request (Paso 44)

> Ataquemos @ROADMAP.md la parte Fase 2 — Features (en orden de viabilidad) Paso 44
> Admin mínimo: featured, moderación de skills
> API + WEB
> Endpoints ADMIN protegidos con RolesGuard (401/403 no-admin, 400 inválido, Swagger/OpenAPI): alternar featured de un developer y editar/eliminar skills del catálogo. /admin permite ambas acciones con feedback y estados accesibles; el featured de la home refleja la marca según su caché de 300 s; tests unit/e2e y de UI; docs actualizadas. , si tienes dudas o debo hacer algo mientras estes atacando el problema, hazmelo saber. Antes de continuar, explicame si es totalmente necesario y que podria suceder si lo implemento. Una vez que me expliques, te confirmare si lo atacamos implementandolo o no

### L2 — 2026-12-20 — Authorization and delete/edit safety decision

> implementemoslo, el borrado de skills tiene que borrarse tambien de los perfiles que los tengan, de manera segura sin que borre nada mas ni con accidentes, ademas en el front cuando vaya a borrar tiene que haber una confirmacion para no hacerlo de manera accidental, lo mismo al editar la skill

### L3 — 2026-12-20 — Findings before implementation

- Prisma schema already has `Developer.featured Boolean @default(false)`; no migration needed. `DeveloperSkill` has `onDelete: Cascade` on both relations.
- `DeveloperController` exposes `GET /developer/featured` (60/min) and `PATCH /developer/me` only; `featured` is not editable by users (architecture.md C6).
- `SkillController` has `POST /skill` (JWT + RolesGuard + ADMIN), `GET /skill` and `POST /skill/me`; no edit or delete.
- `opencodex/app/admin/page.tsx` only creates and lists skills; no admin UI tests exist. `SkillService` front only has `getAll/create/assignToMe`.
- Home featured uses `getFeatured` with `next: { revalidate: 300 }`; public profile/OG use `revalidate: 60`, so a featured toggle shows on home within 300 s and on profile/OG within 60 s.
- Known debt #59: `createSkill` duplicate detection is exact-name; the new update path will check case-insensitive uniqueness, `createSkill` stays unchanged.
- Plan: API endpoints `PATCH /developer/:id/featured`, `PATCH /skill/:id`, `DELETE /skill/:id`; explicit transaction for delete (`developerSkill.deleteMany` + `skill.delete`), guards consistent with `POST /skill`.

### L4 — 2026-12-20 — API implementation

- `developer`: `UpdateFeaturedDto` (`@IsBoolean`), `DeveloperFeaturedResponseDto`, `DeveloperController.setFeatured` (`PATCH /developer/:id/featured`, `JwtAuthGuard` + `RolesGuard`, `ParseUUIDPipe`, Swagger 200/400/401/403/404); `DeveloperService.setFeatured` checks existence (404) and updates `featured` returning `{ id, username, name, featured }`.
- `skill`: `UpdateSkillDto` (optional `name`/`category`, rejects `null`, blank names; at least one required in service with 400), `SkillController.update` (`PATCH /skill/:id`) and `remove` (`DELETE /skill/:id`) with ADMIN guards, `ParseUUIDPipe`, Swagger 200/400/401/403/404/409; `SkillService.updateSkill` normalizes name (`trim().toLocaleLowerCase()`), checks case-insensitive duplicate excluding itself (409) and returns updated `SkillResponseDto`; `SkillService.deleteSkill` runs one `prisma.$transaction` that verifies existence (404), deletes `developerSkill` rows with `{ skillId: id }`, then deletes the skill; returns `{ message: 'Skill deleted' }`.
- Tests: `skill.service.spec.ts` (update/delete unit cases), `developer.service.spec.ts` (`setFeatured` unit cases), `openapi.spec.ts` (new operations, bodies, bearer security, admin contract assertions), `test/admin.e2e-spec.ts` (10 e2e tests: 401/403/400/404/409, featured list/public-profile reflection, profile propagation after edit, delete cleanup preserving other skills and projects).
- Docs: `README.md`, `ARCHITECTURE.md`, `AGENTS.md` updated (endpoints, admin semantics, test counts 14 suites / 83 tests + 1 todo and 5 suites / 61 e2e).

### L5 — 2026-12-20 — API verification evidence

- RED before implementation: focused unit run failed 15 tests (`setFeatured`, `updateSkill`, `deleteSkill` are not functions; OpenAPI contract mismatches). GREEN after implementation: focused unit 46 passed + 1 todo, focused e2e `admin.e2e-spec.ts` 10 passed.
- Full: `pnpm lint` 0/0; `pnpm typecheck` clean; `pnpm build` emitted `dist/main.js`; `pnpm test --runInBand` 14 suites / 83 passed + 1 todo; `pnpm test:e2e --runInBand` 5 suites / 61 passed; `pnpm openapi:export` shows the 3 new operations and the new DTOs; disposable DB started with `pnpm test:e2e:db:up`.

### L6 — 2026-12-20 — Independent verifier blocker resolution (one correction batch)

- Verifier returned S2–S5 met, S6–S8 out of API scope; S1 blocker: the spec phrase "updated public developer shape" could mean the full `DeveloperPublicEntity` profile, while the endpoint intentionally returns `{ id, username, name, featured }`. Decision: keep the minimal 4-field admin summary (enough for the admin UI, no email/passwordHash); S1 was amended to state it explicitly, matching the existing DTO, Swagger, web types, and docs. No runtime behavior change.
- Advisory addressed: `openapi.spec.ts` now also pins the `id` path parameter (`in: path`, `required: true`) for `PATCH /developer/{id}/featured`, `PATCH /skill/{id}` and `DELETE /skill/{id}`.
- Verifier durable probes (rejected calls preserve data, DB-level delete cleanup, seeded mixed-case conflict, stack filter propagation) were reviewed; the targeted assertions already covered by `test/admin.e2e-spec.ts` plus the path-param contract assertion keep the regression surface without duplicating a second concurrent DB-hash suite. Independent recheck limited to the S1 blocker.
