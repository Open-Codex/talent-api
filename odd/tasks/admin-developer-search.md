# Admin developer search, pagination and tabs (Paso 44 follow-up; partial Paso 42 API)

Objective: let `/admin` find developers quickly without listing everyone at once and reach skill moderation without scrolling past a long developer list. API adds `search` to `GET /developer`; WEB adds accessible tabs, 10-per-page pagination and submit-based search. API first, user deploy, then WEB. No migration or dependencies.
Branch: `feat/developer-search` (API); `feat/admin-search-tabs` (`opencodex`).
Delivery: API issue + PR to `dev`, promote to `main`, sync `main` into `dev`, user deploys; then WEB issue + PR to `main` (web `dev` mirror); docs repo PR.
Tests: API `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:e2e`, `pnpm openapi:export`; WEB `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm api-types:check`.

## Specs

- S1: `GET /developer?search=` filters case-insensitively by substring over `name`, `username` and `role`; it trims input, ignores empty/whitespace-only values, combines (AND) with existing filters and pagination, keeps the `{ data, meta: { total, page, lastPage } }` shape and keeps `email` out of the listing.
- S2: `search` is documented in Swagger/OpenAPI as an optional query string; tests cover name/username/role fragments, case-insensitivity, combined filters, pagination over matches, whitespace/empty, zero results and 400 for a non-string search value (repeated query param).
- S3: API docs updated (`README.md`, `ARCHITECTURE.md`, `AGENTS.md`); no schema migration or dependencies. Note: `search` is the API part of deferred Paso 42; the Explore search input remains pending and Paso 42 stays unchecked.
- S4: WEB `FilterParams` includes `search`; `DeveloperService.getAll` forwards it trimmed and omits it when empty; unit test covers the wire parameter, and OpenAPI types are regenerated.
- S5: `/admin` exposes two accessible tabs ("Featured Developers" and "Skills") with `role=tablist/tab/tabpanel`, `aria-selected`, `aria-controls`/`aria-labelledby`; it defaults to Featured Developers, and switching to Skills shows the catalogue immediately without scrolling past the developer list. Existing skill create/edit/delete confirmations and feedback remain.
- S6: Featured Developers requests 10 per page (`page`/`limit=10`), shows the total and page state, and keeps the active search across Previous/Next and Retry. A labelled search form ("Search developers") submits only on explicit submit (no request per keystroke), trims, resets to page 1, offers Clear when a query is active, and shows a query-aware empty state; loading/error states stay accessible.
- S7: WEB UI tests cover tab semantics/switching, initial limit 10, search submit + no request while typing, search retained while paginating, clear, featured toggle, skill edit/delete confirmations under the Skills tab, error alert and non-admin redirect. Docs updated (WEB `README.md`, `ARCHITECTURE.md`, `AGENTS.md`; workspace `architecture.md`, `AGENTS.md`, `ROADMAP.md` follow-up record).
- S8: API is merged and deployed by the user before the WEB PR merges; both repos' checks stay green.

## Tasks

- T1 — Sync API `dev`, branch `feat/developer-search`, issue #165 and this ODD document. Status: done.
- T2 — RED: API unit, e2e and OpenAPI contract tests for developer search. Status: done (focused unit/OpenAPI failed 2 tests before implementation: missing OR where and missing `search` parameter).
- T3 — GREEN: `QueryDeveloperDto.search`, `DeveloperService.findAll` OR filter, Swagger and API docs. Status: done.
- T4 — API checks, assess, commit, PR to `dev`, promote to `main`, sync `main` into `dev`; hand off deploy to user. Status: in progress.
- T5 — User deploys the API to the VPS. Status: pending.
- T6 — WEB: branch, issue, regenerate OpenAPI types, forward `search`, `/admin` tabs + 10/page pagination + submit search + UI tests + docs. Status: pending.
- T7 — WEB checks, assess, PR to `main`, verify production; docs repo PR (workspace docs + ROADMAP follow-up record); mirror update. Status: pending.

## Log

### L1 — 2026-12-21 — User request (admin search, pagination and skill access)

> Genial, necesito alguna forma de poder buscar rapidamente a los usuarios para darle featured y que no se vean todos de golpe, ya que si tengo muchos usuarios, como podria bajar para editar las skills

### L2 — 2026-12-21 — Authorization

> ya si, implementemoslo asi como me dices

### L3 — 2026-12-21 — Findings before implementation

- `GET /developer` (`QueryDeveloperDto`) has no search parameter; Paso 42 search was deferred earlier by user decision (per-keystroke requests would hit 120 req/min on Explore). Admin will submit search explicitly, not per keystroke.
- `/admin` currently requests `limit=50` developers and renders them all above the skill catalogue; a long list pushes Skills far down and has only Prev/Next when `lastPage > 1`.
- Existing `SkillService.update/remove` and confirmation flows remain; only the container/tabs, developer search/pagination and related tests/docs change.
- Plan: API adds `search` (trim, case-insensitive contains over name/username/role, AND with existing filters; `OR` group inside `where`), then web tabs + 10/page + submit search. API first and deployed before web merge.

### L4 — 2026-12-21 — API implementation

- `QueryDeveloperDto.search` optional string (`@IsOptional`, `@IsString`), Swagger `@ApiPropertyOptional` description/example.
- `DeveloperService.findAll` trims `search` and, when non-empty, sets `where.OR` with `contains` + `mode: 'insensitive'` over `name`, `username`, `role`; all other filters stay top-level (AND). Pagination/meta and select are unchanged.
- Tests: `developer.service.spec.ts` adds 2 cases (trimmed OR combined with `seniority`; blank terms ignored); `openapi.spec.ts` pins the `search` query parameter; `test/developer-search.e2e-spec.ts` adds 7 cases (name/username/role case-insensitive fragments, AND filter + pagination over matches, zero results, whitespace term, repeated parameter 400, no `email`/`passwordHash`).
- Docs: `README.md`, `ARCHITECTURE.md`, `AGENTS.md` updated.

### L5 — 2026-12-21 — API verification evidence

- RED before implementation: focused unit/OpenAPI 2 failed (search OR missing; OpenAPI `search` undefined). GREEN after: focused unit 35 passed, focused e2e 7 passed.
- Full: `pnpm lint` 0/0; `pnpm typecheck` clean; `pnpm build` emitted `dist/main.js`; `pnpm test --runInBand` 14 suites / 86 passed + 1 todo; `pnpm test:e2e --runInBand` 6 suites / 68 passed; `pnpm openapi:export` includes the `search` query parameter; disposable DB stopped with `pnpm test:e2e:db:down`.
