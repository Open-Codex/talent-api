# Clear skills and editable avatarSeed (ROADMAP Paso 34, B-WEB-06)

Objective: let a developer remove every skill and persist `avatarSeed` from the dashboard, including an editable `avatarSeed` field. The API must first accept an empty skills array on `POST /skill/me`; after the user deploys it to the VPS, the web dashboard sends `{ skills: [] }` and the editable seed in `PATCH /developer/me`. No schema or dependency changes.
Branch: `fix/clear-skills-empty-array` (API); web follow-up `fix/dashboard-clear-skills-avatar-seed` (opencodex).
Delivery: API issue #150 + PR to `dev`, promote to `main`, sync `main` into `dev`, user deploys; then WEB issue + PR to `main` (web `dev` mirror).
Tests: API `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:e2e`; WEB `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

## Specs

- S1: `POST /skill/me` accepts `{ skills: [] }` and removes all skills of the authenticated developer in the existing transaction; non-empty replacement, deduplication and 404 for missing skills stay unchanged.
- S2: Swagger/OpenAPI documents that `skills` may be an empty array (no `minItems: 1`); the OpenAPI contract test pins it.
- S3: Unit and e2e tests prove clearing all skills persists (`GET /developer/me` returns `skills: []`) and that invalid payloads still fail with 400; existing non-empty replacement coverage stays green.
- S4: API docs (`README.md`, `ARCHITECTURE.md`, `AGENTS.md`) describe the empty-array clearing behavior and updated test counts.
- S5: The API is merged to `main` and deployed to the VPS by the user before the WEB PR merges (user decision: "api primero, deploy, despues web").
- S6: WEB dashboard sends `POST /skill/me` with `{ skills: [] }` when the developer removes every skill and the empty list persists (remove the `skills.length > 0` guard); the save flow keeps reporting errors.
- S7: WEB dashboard adds an editable `avatarSeed` field (label, max length 64, preview updates) and includes `avatarSeed` in the `PATCH /developer/me` payload so it persists (user decision: "avasarSeed que ademas agreguemos un campo editable para avatarSeed en el dashboard").
- S8: WEB component tests cover saving an empty skills list and the avatarSeed field/payload; the existing dashboard test is updated to the new payload.
- S9: Docs updated (WEB `README.md`, `ARCHITECTURE.md`, `AGENTS.md`; workspace `architecture.md`, `AGENTS.md`, `ROADMAP.md` mark Step 34 done with evidence).
- S10: Existing checks stay green in both repos; no schema, migration or dependency changes.

## Tasks

- T1 — Sync API `dev`, branch `fix/clear-skills-empty-array`, create issue #150 and this ODD document. Status: done.
- T2 — RED: API unit, e2e and OpenAPI contract tests for empty skills clearing. Status: done (OpenAPI failed `minItems` 1; focused e2e got 400 expecting 201; unit test for the service empty branch passed as characterization).
- T3 — GREEN: `AssignSkillsDto` accepts empty array; Swagger update; API docs. Status: done.
- T4 — API verification, commit, PR to `dev`, promote to `main`, sync `dev`; hand off deploy to the user. Status: in progress.
- T5 — WEB follow-up after deploy: branch, issue/PR, dashboard skills clear + editable avatarSeed + tests + docs. Status: pending.

## Log

### L1 — 2026-12-16 — User request (Step 34)

> Ataquemos @ROADMAP.md la parte Fase 1 — Bugs (en orden) Paso 34 B-WEB-06
> WEB
> Se pueden vaciar skills y se guarda avatarSeed
> Ambos flujos persisten , si tienes dudas o debo hacer algo mientras estes atacando el problema, hazmelo saber. Antes de continuar, explicame si es totalmente necesario y que podria suceder si lo implemento. Una vez que me expliques, te confirmare si lo atacamos implementadolo o no

### L2 — 2026-12-16 — Authorization and scope decision

> si ataquemoslo con ese alcance (api primero, deploy, despues web) y avasarSeed que ademas agreguemos un campo editable para avatarSeed en el dashboard

### L3 — 2026-12-16 — Findings before implementation

- `app/dashboard/page.tsx`: `if (skills.length > 0)` skips `POST /skill/me` when no skills remain; `handleSave` omits `avatarSeed` from the `PATCH /developer/me` body even though the form loads it and the preview uses it; there is no editable seed input in the UI.
- `talent-api/src/modules/skill/dto/assign-skills.dto.ts`: `@ArrayNotEmpty()` and `minItems: 1` reject `{ skills: [] }` with 400.
- `talent-api/src/modules/skill/skill.service.ts`: `assignSkillsToDeveloper` already supports an empty array transactionally (`deleteMany`, skip `createMany`).
- `talent-api/src/modules/developer/dto/update-developer.dto.ts`: `avatarSeed` is already accepted (`@IsOptional`, `@IsString`, `@MaxLength(64)`) since Step 20.
- Plan: relax the DTO and update Swagger + tests + API docs first; the user deploys; then the dashboard change with tests and docs. Clearing skills requires the API change, so the web PR waits for the deploy.

### L4 — 2026-12-16 — API implementation

- `src/modules/skill/dto/assign-skills.dto.ts`: removed `@ArrayNotEmpty()` and `minItems: 1`; description now states that an empty array clears all skills. `SkillService.assignSkillsToDeveloper` already handled the empty list transactionally (`deleteMany`, no `createMany`).
- Tests: `skill.service.spec.ts` adds the empty-array clearing case; `openapi.spec.ts` asserts `POST /skill/me` `skills` is an array without `minItems`; `test/api.e2e-spec.ts` clears assigned skills with `{ skills: [] }`, verifies `GET /developer/me` returns `skills: []`, and pins that a non-array payload stays 400.
- Docs: `README.md`, `ARCHITECTURE.md`, `AGENTS.md` updated (unit 14 suites / 68 passing + 1 todo; e2e 4 suites / 49 tests).

### L5 — 2026-12-16 — API verification evidence

- RED: focused unit `openapi.spec.ts` failed (`minItems` received 1); focused e2e `clears all skills when given an empty array` got 400 expecting 201 on `POST /api/v1/skill/me`.
- GREEN: focused unit 22 passed + 1 todo; focused e2e 2 passed.
- Full: `pnpm lint` 0/0; `pnpm typecheck` clean; `pnpm build` emitted `dist/main.js`; `pnpm test --runInBand` 14 suites / 68 passed + 1 todo; fresh disposable DB `pnpm test:e2e --runInBand` 4 suites / 49 passed; `pnpm openapi:export` shows `AssignSkillsDto.skills` as an array without `minItems`.
