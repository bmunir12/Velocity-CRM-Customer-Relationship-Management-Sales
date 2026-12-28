# Velocity CRM — Development Progress

> Living document. Updated as each phase lands. Last updated: 2026-12-28.

## Overall status

| Phase | Area | Status |
| --- | --- | --- |
| 1 | Project scaffold, environment, PostgreSQL, Prisma schema + migrations | ✅ Complete |
| 2 | Core libraries (auth, RBAC, API layer, audit, storage, mailer, PDF, XLSX/CSV, automation, scoring, quotes, jobs) | ✅ Complete |
| 3 | REST API (`/api/v1/*`) — auth, orgs, all CRM modules, reports, automation, communications | ✅ Complete |
| 4 | Frontend foundation (Midnight Pulse design system, UI kit, app shell, auth pages, dashboard) | ✅ Complete |
| 5 | Module pages — leads, contacts, companies, deals, pipelines | ✅ Complete |
| 6 | Module pages — activities, tasks, calendar, communications, products, quotes | ✅ Complete |
| 7 | Module pages — reports, automation, team, notifications, settings (all 17 tabs), search, help | ✅ Complete |
| 8 | Database seed (2 tenants, realistic data across all modules, live automation runs) | ✅ Complete |
| 9 | Tests — unit (Vitest), integration, E2E (Playwright) | ✅ Complete |
| 10 | Docs, Docker, production build verification | ✅ Complete |

## Phase 1 — Scaffold & data layer (✅)

- Next.js 16 (App Router) · React 19 · TypeScript 5 · Tailwind CSS v4 · Prisma 6 · PostgreSQL 17.
- Local PostgreSQL provisioned via `embedded-postgres` (`scripts/db.mjs`) on `127.0.0.1:54329`.
- Migrations: `20261227170152_init`, `20261227171546_twofactor_recovery`.
- Full multi-tenant schema: organizations, memberships, roles/permissions (8 default roles + custom roles), sessions, 2FA challenges/recovery codes, invitations, leads, contacts, companies, deals, pipelines & stages, deal stage history, activities, tasks, task comments, events, products, deal products, quotes & items, notes, attachments, tags, custom fields, lookups, email settings/templates/signatures/emails, call logs, scoring rules, automations & runs, notifications, targets, teams, saved reports, jobs, audit logs, preferences.

## Phase 2 — Core libraries (✅)

- `auth` (Argon2id, DB sessions, TOTP, recovery codes, lockout, email verification, password reset), `rbac` (granular permissions + record-level access), `api` (typed route wrappers with auth, org scoping, permission checks, same-origin CSRF, validation envelope).
- `mailer` / `email-service` — real SMTP only; no fake delivery. Delivery status is recorded from the SMTP transport result; unconfigured SMTP is surfaced as failed/not-configured, never as sent.
- `automation` engine — triggers, conditions, actions, retries, loop & duplicate prevention, execution logs.
- `scoring` — live lead scoring from rules + engagement; `quotes` — totals, numbering, PDF; `events` — domain event bus; `jobs` — queued background work (reminders, recurring tasks, overdue tasks, close-date alerts).
- `tabular`, `excel`, `pdf`, `storage` (local + S3), `rate-limit`, `imports`, `exports`, `dashboard`, `reports`.

## Phase 3 — REST API (✅)

- All endpoints under `src/app/api/v1/*` written and type-checking: auth + 2FA + sessions, invitations, org, members, roles, permissions, teams, targets, lookups, tags, custom fields, scoring rules, saved reports, dashboard, preferences, leads (+ convert/merge/duplicates/score/restore/bulk/import/export), contacts, companies, deals (+ stage/duplicate/restore/bulk/import/export), pipelines (+ board/analytics), activities, tasks (+ comments/bulk/export), events, timeline, notes, attachments, products (+ stats), quotes (+ PDF/status/duplicate), emails/templates/signatures/settings (send/test), notifications, automations, reports (+ export), search, audit logs, jobs tick, imports meta/parse, directory, leaderboard.

## Phase 4 — Frontend foundation (✅)

- Midnight Pulse design tokens (light + dark), Plus Jakarta Sans / Inter, semantic Tailwind utilities in `globals.css`.
- UI kit (`src/components/ui`): Button, Input, Select, Textarea, Field, Checkbox, Switch, Card, Badge, Avatar, EmptyState, Modal (portal, focus-trapped), ConfirmDialog, Tabs, Segmented, DropdownMenu, Pagination, Tooltip, Skeleton, Progress, Kbd.
- App shell: collapsible sidebar, top bar, global search (Ctrl+K), notification bell, quick create, theme toggle, user menu; every primary route is linked from the shell.
- Auth pages: login (demo accounts in non-production), register, forgot/reset password, verify email, 2FA challenge, accept invitation.
- Dashboard: 14 KPI cards, 10 charts from live `/dashboard` data, target progress, customizable widgets persisted to preferences.

## Phase 5 — CRM core pages (✅)

- **Leads** — list with status count tabs, search + rating/source/owner/score/deleted filters, bulk assign/status/tag/delete/restore, duplicate finder & merge, CSV/XLSX import/export. Detail page with full profile, live score breakdown, convert flow (contact + company + optional deal), timeline, notes, attachments, restore/delete.
- **Contacts** — list with company/owner/deleted filters, bulk actions, import/export; detail with company card, deals, quotes, timeline, notes, attachments, custom fields.
- **Companies** — list with industry/size/owner/deleted filters, bulk actions, import/export; detail with tabs for contacts, deals, quotes, timeline, notes, attachments.
- **Deals** — list with open/won/lost/all tabs, pipeline/owner/priority/sort filters, totals summary, bulk assign/delete/restore, duplicate; detail with stage ladder (move with note, lost reason, value update), stage history, product lines & totals, quotes, timeline, notes, attachments.
- **Pipelines** — Kanban board (dnd-kit pointer + keyboard drag-and-drop, persisted via `PATCH /deals/:id/stage`, optimistic update), owner/search filters, live column + board totals, pipeline create/edit modal with stage editor (name, colour, probability, won/lost, reorder), analytics tab (funnel, value by stage, won by owner, stage details, owner performance).
- Shared form infrastructure: `crm-forms.tsx` (Lead/Contact/Company/Deal modals with per-field API error mapping, tags, custom fields, product line editor), `form.tsx`, `crm-bits.tsx`, `lead-duplicates.tsx`, `pipeline-form.tsx`.

## Phase 6 — Engagement & revenue pages (✅)

- **Activities** — timeline list with type/status/assignee/date filters, quick complete, create modal with record links.
- **Tasks** — list, Kanban board (drag between status columns) and calendar views; task detail modal with comments, recurrence, complete/reopen, delete; quick add; URL deep links (`?task=`, `?new=1`).
- **Calendar** — day, week, month and agenda views with navigation, event create/edit modal, attendees (internal + external), linked records, RSVP/outcome notes.
- **Communications** — Send email (templates, signatures, record linking, real SMTP only with visible configuration status), Email history (sent/failed/queued with error details), Templates manager, Signatures manager, SMTP settings with connection test; call logging via `Email`/`Activity` records.
- **Products** — catalogue with stats, search/category/status filters, create/edit modal, product detail drawer, archive/delete, import/export.
- **Quotes** — list with status tabs and totals, line-item quote builder (product picker, discounts, tax, live totals), quote detail with status workflow, PDF download, duplicate, delete/restore, email quote, deep links (`?open=`, `?new=1`).

## Phase 7 — Insight, automation & administration pages (✅)

- **Reports** — sales, leads, activities and customers report families with presets/custom ranges, owner/team/pipeline filters, charts + data tables, CSV/XLSX/PDF exports, saved reports rail (save, rename, apply, delete), URL driven (`?type=`, `?saved=`).
- **Automation** — rules list with active toggle, builder modal (trigger picker, AND/OR condition rows, up to 10 actions with type-specific fields), execution log with status filters, execution detail modal (payload, per-action log, error, retry), deep link `?execution=`.
- **Sales Team** — leaderboard tab (period switcher, podium + ranked table, quota attainment, team filter), targets tab (rep & team targets per month with live achievement progress, create/edit/delete), teams tab (cards, create/edit, member & manager management).
- **Notifications** — all/unread filters, search, mark read, mark all read, delete, open linked record; bell unread count stays in sync.
- **Search** — dedicated results page grouped by module with module browse cards; Ctrl+K / `/` shortcuts.
- **Help** — getting-started guide, keyboard shortcut reference, FAQ, module guide and links to every settings area.
- **Settings (17 tabs, each permission-gated, URL `?tab=`)**:
  - *Account* — Profile (avatar, details, password change, TOTP 2FA setup/disable, recovery codes download/copy, active sessions with revoke), Notifications (per-type in-app/email preferences with bulk toggles).
  - *Workspace* — Organization (usage stats, company profile & logo, localization/currency/fiscal year, lead scoring thresholds), Members (invite with email + link fallback, resend/revoke invitations, edit role/title/status, remove), Roles (8 system roles + custom role builder with module permission matrix, duplicate, delete custom roles), Teams, Targets, Pipelines, Saved Reports (deep-link panels to their full pages).
  - *Communication* — Email & SMTP (SMTP configuration + real connection test, delivery status, templates, signatures), Custom Fields (per-module CRUD with reorder, type-specific options, required/visible), Lead Scoring (rules CRUD, active toggles, thresholds, recompute all).
  - *Governance* — Picklists (5 lookup types with coloured options, reorder, add/edit/delete with seeded markers), Tags (rename, recolour, usage counts, delete), Automation (link panel), Audit Log (filter by search/module/action/user/date, paginated table, before/after detail modal).

## Phase 8 — Database seed (✅)

- `prisma/seed.ts` (+ `prisma/seed/*` modules) run with `node --conditions=react-server --import tsx prisma/seed.ts` (the `react-server` condition lets server-only modules load outside Next.js).
- Two tenants: **Velocity Demo** (`velocity-demo`, USD) and **Lumen Labs** (`lumen-labs`, EUR) for tenant-isolation checks.
- Demo accounts (password `Demo@12345`): `owner@`, `admin@`, `manager@`, `rep@`, `rep2@`, `viewer@velocitycrm.test`; Lumen: `owner@`, `rep@lumenlabs.test`.
- Velocity Demo data (verified on a fresh `db:reset`): 2 teams, 2 pipelines (8-stage Sales + 6-stage Enterprise Deals), 8 products, 20 companies, 32 contacts, 40 leads (7 statuses, 2 fully converted into contact + company + deal), 38 deals across 12 months with complete stage history, 102 activities, 29 tasks with comments & recurrence, 10 calendar events with attendees, notes, 10 quotes across all statuses with calculated totals, 6 custom fields with values, 10 tags with record tagging, 4 automations (3 active) with 7 real executions produced by running the engine, 26 notifications, 15 targets (3 months × 5 reps), 4 saved reports, email signatures, audit entries, recomputed lead scores (COLD/WARM/HOT spread).
- Lumen Labs data: 1 pipeline, 1 team, 3 products, 4 companies, 4 contacts, 5 leads, 4 deals, 5 activities, 4 tasks, 1 calendar event, 1 quote, 1 automation, 1 notification, 1 saved report, 4 tags, 2 targets.
- Combined seed totals printed by the script: 8 users, 2 organizations, 45 leads, 36 contacts, 24 companies, 42 deals, 11 quotes, 107 activities, 33 tasks, 11 events, 5 automations, 7 executions, 27 notifications.
- Counters are seeded so the next record created in the UI continues the numbering sequence.

## Phase 9 — Tests (✅)

**Vitest — 17 files · 172 tests, all passing** (`npm run test`, real PostgreSQL, local DB on port 54329; `TEST_DATABASE_URL` for integration).

| Unit (`tests/unit`) | Integration (`tests/integration`, real DB + route handlers) |
| --- | --- |
| `automation.test.ts` — `matchConditionRule` / `matchConditions` (all operators, AND/OR), `mergeTemplate`, `plainTextToHtml` | `auth.test.ts` — sessions (create/resolve/revoke/expiry), credentials + one-time tokens (register, verify email, password reset), 2FA (TOTP + single-use recovery codes) |
| `quotes.test.ts` — `roundMoney`, `computeLineTotals`, `calculateQuoteTotals` (discounts, tax, currency rounding) | `rbac.test.ts` — role permission checks, ownership (`manage_all`), report access, 403 for missing permissions, cross-tenant isolation |
| `rbac.test.ts` — permission checks, `canManageRecord` ownership, `canViewAllReports`, role templates | `tenant-isolation.test.ts` — two organizations never read, search or mutate each other's records (404 on foreign IDs) |
| `scoring.test.ts` — `evaluateScoringRule`, `ratingForScore` thresholds, `computeLeadScore` aggregation | `leads.test.ts` — lead lifecycle: create/validate, update, ownership, score recompute, convert (contact + company + deal), merge, duplicates, bulk, restore |
| `security.test.ts` — Argon2id password hashing, opaque token generation/hashing, AES-256-GCM secret encryption, password policy | `deals.test.ts` — deals and pipeline stage transitions (probability, won/lost timestamps, stage history, value updates), ownership, soft delete/restore |
| `tabular.test.ts` — `csvEscape`, `toCsv`, `parseCsv` (RFC 4180 quoting/BOM/delimiters), `csvToObjects`, `matrixToObjects` (XLSX cells), loose type parsers | `notifications.test.ts` — notifications: creation, dedupe, unread counts, mark read, preference gating |
| `utils.test.ts` — `cn`, numbers & currency formatting, text helpers, JSON/colour helpers, date helpers | `automation.test.ts` — workflow engine: trigger matching, conditions, actions (assign, status, stage, task, tag, notification, update field), cascade depth, loop + duplicate prevention, retry |
| `validation.test.ts` — Zod schemas for leads, register, deals/stage change, quotes, automations and other payloads | `import.test.ts` — CSV/XLSX import pipeline: validate/commit, required mapping, duplicate detection, skip/import strategies |
| | `smoke.test.ts` — API smoke: creates a lead through the route handlers, reads it back, updates it and checks the list envelope |

Integration tests truncate tables and re-seed permissions/role fixtures via `resetTestDatabase()` in `tests/helpers/db.ts`, then call the real route handlers with signed session cookies (`TEST_DATABASE_URL` or the local test database).

**Playwright E2E — 13 spec files · 36 tests, all passing** (`npm run test:e2e`; serial, production server on `127.0.0.1:3100`, re-seeded demo database per run).

| Spec | Tests | Covers |
| --- | --- | --- |
| `auth.spec.ts` | 7 | Sign in + sign out from account menu; invalid credentials show an error; register workspace → verify email → dashboard; forgot/reset password via emailed link; TOTP 2FA sign-in + single-use recovery code; invite teammate → accept into workspace; workspace scoping per signed-in organization |
| `dashboard.spec.ts` | 3 | Live KPIs, charts, date presets and widget customisation (persisted); dark/light theme toggle remembered; global search finds a newly created lead from the topbar and results page |
| `navigation.spec.ts` | 3 | Every module route renders real content without errors; every settings tab renders its panel; quick create and Help are reachable from the topbar |
| `leads.spec.ts` | 4 | Create a lead in the UI, find via search, edit, open detail; bulk status update + soft-delete/restore from Deleted view; convert to contact + company + deal; duplicate detection by email + merge |
| `pipelines-deals.spec.ts` | 2 | Deal create → advance stage with note → delete/restore → duplicate; Kanban drag-and-drop to next stage persisted via API + pipeline analytics |
| `tasks-calendar.spec.ts` | 2 | Task create, comment, complete/reopen, edit, delete/restore; schedule an event with attendees, find it in agenda, edit and delete |
| `communications.spec.ts` | 1 | Templates, signatures, composer preview and SMTP settings (honest unconfigured state; save/test/remove config) |
| `quotes-products.spec.ts` | 2 | Product create/edit/delete/restore with live margin + catalog stats; quote from catalog + custom lines, PDF download, status move, duplicate, edit, delete/restore |
| `reports.spec.ts` | 1 | Switch report types, filter by period/owner, save/rename/delete saved views, export CSV/Excel/PDF (filename headers) |
| `automation-team.spec.ts` | 2 | Build an automation, trigger it with a new lead, inspect the `SUCCESS` execution log, delete it; set/update/remove sales targets and create/edit/delete a team |
| `notifications-settings.spec.ts` | 3 | Notifications: mark read, mark all read, filter unread, search, delete, open linked alert; settings: org profile + notification preferences (restored); invite/revoke member, create/delete custom role, manage tag, inspect audit log |
| `import-export.spec.ts` | 2 | Export leads list as CSV and Excel from the header menu (filenames + XLSX ZIP magic verified); import wizard: download CSV template, paste rows, map columns, validate preview tiles, import with duplicate reconciliation, verify via API, cleanup |
| `rbac-tenant.spec.ts` | 4 | Viewer read-only (UI + 403s); Rep ownership + restricted roles/automation/teams/targets/import; Manager vs Admin capabilities (roles, org, members); tenant isolation Velocity Demo vs Lumen Labs (404 across modules, search scoped, UI hides foreign records) |

Test infrastructure: `tests/helpers/db.ts` (truncate + re-seed permissions/role fixtures, session cookies, direct route-handler invocation), `e2e/helpers.ts` (storage-state login, API client, toast/dialog helpers), `e2e/global-setup.ts` (re-seed + cached auth wipe + build-if-needed), `scripts/e2e-server.mjs` (production server with isolated env).

## Phase 10 — Docs, Docker & build (✅)

- **`README.md`** — overview, feature matrix, Midnight Pulse tokens, quick start, demo accounts, environment variables, npm scripts, testing status, Docker, project structure, docs links, security highlights.
- **`docs/`**
  - `architecture.md` — system diagram, request lifecycle, auth context, 52-model data model, frontend architecture, cross-cutting services, background processing, design decisions.
  - `api.md` — conventions (envelopes, status codes, auth/CSRF, list params, permissions, downloads), complete endpoint catalogue for every `/api/v1` module, import contract, examples.
  - `rbac.md` — 78 permissions across 22 modules, 8 built-in roles + capability matrix, record ownership (`manage_all`), multi-tenancy, custom roles, how to add a permission.
  - `automation.md` — rule shape, 15 triggers, condition fields/operators, 12 action types, template variables, execution lifecycle, loop/dedupe/retry semantics, observability, recipes.
  - `deployment.md` — production checklist, env vars, Docker Compose, VM/systemd, serverless + cron tick, SMTP, database ops/backups, observability, upgrades, troubleshooting, embedded dev DB.
- **Docker**: multi-stage `Dockerfile` (node:22-bookworm-slim, non-root `nextjs`, runs `prisma migrate deploy` then `next start`), `docker-compose.yml` (`db` postgres:17-alpine + `app` + `worker` with health checks and persistent volumes), `.dockerignore`.
- **Health endpoint**: `GET /api/health` → DB `SELECT 1` probe returning `{ status, database, latencyMs, at }` (200/503, `no-store`), used by the compose health check.
- **Design-system audit**: `scripts/ui-audit.mjs` (`npm run audit:ui`) — static checks for min 12px text, arbitrary hex colour utilities (allow-listed brand chrome only), placeholder copy / TODOs, native dialogs, `href="#"`, required Midnight Pulse tokens, every primary route linked in the shell and visited by E2E, every API route wrapped in `protectedRoute`/`publicRoute`, no unsafe raw SQL.
- **Font/text normalization**: all sub-12px UI utility sizes converted to 12px (44 files), chart tick labels ≥ 12px; print-only PDF font sizes (points) intentionally untouched.
- **Lint hygiene**: ESLint 0 errors, 1 warning remaining (`react-hooks/incompatible-library` on TanStack Table's `useReactTable`, a known false positive of the React Compiler rule).
- **Docs truthfulness**: `docs/architecture.md` / `README.md` describe the shipped implementation (e.g. Google Fonts `<link>` with preconnect rather than `next/font`).

## Verification log (final — 2026-12-28)

| Check | Command | Result |
| --- | --- | --- |
| Types | `node node_modules/typescript/bin/tsc --noEmit` | ✅ exit 0 |
| Lint | `node node_modules/eslint/bin/eslint.js "prisma" "src" "tests" "e2e"` | ✅ exit 0 — 0 errors, 1 warning (`react-hooks/incompatible-library` on `useReactTable`) |
| Design audit | `node scripts/ui-audit.mjs` | ✅ 0 errors — 296 source files · 19 app routes · 146 API route files / 214 handlers · 23 routes visited by E2E |
| Production build | `node node_modules/next/dist/bin/next build` | ✅ exit 0 |
| Unit + integration | `node node_modules/vitest/vitest.mjs run` | ✅ 17 files, 172 tests passed |
| E2E | `node node_modules/@playwright/test/cli.js test` | ✅ 13 spec files, 36 tests passed (~5.9 min, serial, no retries needed) |
| Seed | `node --conditions=react-server --import tsx prisma/seed.ts` | ✅ 7 automation executions all `SUCCESS`; lead scores span COLD/WARM/HOT |
| Fresh install path | `npm run db:reset` (drop schema → apply both migrations → seed) and `npm run setup` (`db:start` → `db:generate` → `db:migrate` → `db:seed`) | ✅ both exit 0 (15 s reset, 17 s setup); 2 migrations recorded; tenant counts match the seed report |
| npm scripts | `npm.cmd run <script>` from this folder | ✅ all scripts now call package entrypoints via `node node_modules/...` — the `node_modules/.bin/*.cmd` shims break in directories containing `&` (this folder's name), so direct `node` invocations keep `setup`, `build`, `test`, `test:e2e`, `lint`, `typecheck` working everywhere |

Not verifiable in this environment:

- **Docker**: no `docker` binary is installed on this machine, so `Dockerfile` / `docker-compose.yml` were written and reviewed against the Node/Prisma commands that are verified locally (`prisma migrate deploy`, `next build`, `next start`, `src/worker.ts --loop`) but **have not been build-tested or run with `docker compose up`**. Run `docker compose up -d --build` once on a Docker host before relying on them.
- **Real SMTP delivery**: no SMTP credentials are configured here. All email flows were tested against the unconfigured state (honest failure statuses, disabled send UI, dev-link fallbacks). Configure a real provider in Settings → Email & SMTP (or `SMTP_*`) to exercise live delivery.

## Known limitations & intentional behaviours

- Email sending requires real SMTP configuration; the app never reports a message as `SENT` unless the SMTP server accepted it. `ALLOW_DEV_EMAIL_LINKS=true` (dev/test only) returns verification/reset/invite links in API responses when SMTP is absent — never enable it in production.
- Attachments use local disk by default (`STORAGE_DRIVER=local`); use `STORAGE_DRIVER=s3` + `S3_*` for multi-instance/serverless deployments. 10 MB per file, allow-listed MIME types.
- Background work (email retries, task due/overdue scans, meeting reminders, deal close-date alerts, time-based automations) requires either the worker process or a per-minute cron call to `POST /api/v1/jobs/tick`.
- Rate limiting is in-memory per process (adequate for a single instance; use a shared store such as Redis in front of multiple replicas for strict global limits).
- The local embedded PostgreSQL (`scripts/db.mjs`) is a development convenience only; production uses `DATABASE_URL`.
- The demo seed (`npm run db:seed`) is destructive for the two demo workspaces and must not be run against production data.

## Next up (optional enhancements beyond the brief)

- Docker image smoke test on a Docker host (`docker compose up -d --build`, health checks, worker logs).
- Redis-backed distributed rate limiter for multi-replica deployments.
- Rich-text email composer and inbound email threading (IMAP/webhook ingestion).
- Saved-view sharing across teams and scheduled report delivery emails.
- Replace the static Google Fonts `<link>` with self-hosted woff2 files (or `next/font/local`) for fully offline/CSP-strict deployments.
