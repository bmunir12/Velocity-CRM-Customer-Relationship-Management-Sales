# Velocity CRM — Customer Relationship Management & Sales

A complete, production-grade, multi-tenant CRM and sales platform: leads, contacts, companies, visual deal pipelines, activities, tasks, calendar, real-SMTP communications, products, quotations with PDF, workflow automation, sales targets & leaderboards, reports, notifications and a deeply configurable admin workspace — all on a bespoke **Midnight Pulse** design system with full light and dark themes.

- **Stack:** Next.js 16 (App Router) · React 19 · TypeScript 5 · Tailwind CSS v4 · Prisma 6 · PostgreSQL 17 · Zod 4 · TanStack Table · Recharts 3 · dnd-kit · Nodemailer · ExcelJS · PDFKit
- **Tests:** Vitest (unit + API integration) · Playwright (end-to-end journeys against a production build) · `npm run audit:ui` (static design-system audit)
- **Deploy:** Vercel-style Node hosting or the included `Dockerfile` / `docker-compose.yml` (web + worker + PostgreSQL)

---

## Table of contents

1. [Feature overview](#feature-overview)
2. [Quick start (local)](#quick-start-local)
3. [Demo accounts](#demo-accounts)
4. [Environment variables](#environment-variables)
5. [NPM scripts](#npm-scripts)
6. [Testing](#testing)
7. [Docker deployment](#docker-deployment)
8. [Project structure](#project-structure)
9. [Documentation](#documentation)
10. [Security highlights](#security-highlights)

---

## Feature overview

| Area | What ships |
| --- | --- |
| **Authentication** | Email + password (Argon2id), registration, email verification, forgot / reset password, TOTP two-factor with QR setup + one-time recovery codes, active-session management, login history, brute-force lockout, rate limiting, invitation acceptance. |
| **Multi-tenancy** | Every record is scoped to an organization. Users can belong to multiple organizations and switch workspace from the sidebar; cross-tenant reads and writes return `404`. |
| **RBAC** | 8 built-in roles (Super Administrator, Organization Owner, Administrator, Sales Manager, Sales Representative, Marketing Manager, Support Agent, Viewer) + custom roles built from a 22-module permission matrix. Record-level ownership (`*.manage_all` vs owner/unassigned) enforced in the API and reflected in the UI. |
| **Dashboard** | 14 live KPI cards, 10 charts, pipeline & target progress, activity feed, date presets and custom ranges, customizable & reorderable widgets persisted per user. |
| **Leads** | Full lead profile, custom statuses, live lead scoring with rule breakdown, duplicate detection & merge, convert to contact + company + optional deal, CSV/XLSX import & export, bulk assign/status/tag/delete/restore, soft delete with restore. |
| **Contacts & Companies** | 360° records with linked deals, quotes, activities, notes, attachments, tags and custom fields; company hierarchy, industry/size filters, bulk actions, import/export and merge/duplicate tooling. |
| **Deals & Pipelines** | List and Kanban views; drag-and-drop between stages (persisted, optimistic, keyboard accessible), stage history with notes, lost reasons, product lines, pipeline CRUD with stage editor (colour, probability, won/lost, order), pipeline analytics (funnel, value by stage, win/loss, owner performance). |
| **Activities & Tasks** | Activity timeline with quick complete; tasks in list, Kanban board and calendar views with priorities, recurrence, comments and restore. |
| **Calendar** | Day / week / month / agenda views, events with internal + external attendees, RSVP/outcome notes and linked records. |
| **Communications** | Real SMTP only — never fakes delivery. Per-organization SMTP settings (encrypted password) with connection test, org-level or environment transport, templates, signatures, tracked email history (queued / sent / failed with error detail), compose with preview, call logging. When SMTP is not configured the UI shows it clearly and disables sending. |
| **Products & Quotes** | Product catalogue with stats, archive/restore, import/export; quote builder with catalogue + custom line items, discounts, tax, live totals, status workflow, PDF download, duplicate, email quote. |
| **Automation** | Rule builder: 15 triggers, AND/OR conditions with 10 operators, 12 action types. Engine with cascade depth limit, loop prevention, time-based duplicate suppression, per-action execution log, retry and full payload capture. |
| **Sales Team** | Leaderboard (month navigation, podium, quota attainment, team filter), targets (individual & team per month, live achievement), teams with manager and members. |
| **Reports** | Sales, leads, activities and customers report families with presets and custom ranges, owner/team/pipeline filters, charts + tables, CSV / XLSX / PDF exports and saved reports. |
| **Notifications** | In-app notification centre with filters/search, mark read / read-all / delete, linked record navigation, unread badge, per-type in-app/email preferences, and 14 notification types fired by real domain events. |
| **Global search** | `Ctrl/⌘ + K` command palette plus a full `/search` results page grouped by module. |
| **Customization** | Custom fields per module (9 field types, required/visible, reorder), picklists, tags with colour + usage counts, lead scoring rules and thresholds, saved reports. |
| **Administration** | 17 permission-gated settings tabs, member management, invitations with email + copyable link fallback, role builder, full audit log with before/after diffs, jobs scheduler. |
| **Background jobs** | Standalone worker (`npm run worker`) or `POST /api/v1/jobs/tick` with `CRON_SECRET`: email delivery with retries/backoff, due-soon / overdue task scans, meeting reminders, close-date alerts, automation time-based triggers. |
| **Attachments** | Local disk or any S3-compatible object store (AWS S3, R2, MinIO) with SigV4 signing; allow-listed MIME types, 10 MB limit. |

### Midnight Pulse design system

| Token | Hex | Use |
| --- | --- | --- |
| Midnight Navy | `#10172A` | Dark surface / brand chrome |
| Electric Violet | `#7657F6` | Primary actions, focus, highlights |
| Vivid Indigo | `#5145CD` | Primary hover / depth |
| Neon Cyan | `#22D3EE` | Accent, charts, links |
| Soft Mint | `#A7F3D0` | Positive accents, gradients |

- Full light + dark palettes as CSS variables in `src/app/globals.css`; dark is the default. Toggle in the top bar persists to `localStorage` (`vc-theme`).
- Plus Jakarta Sans (display/UI) + Inter (body/numerals), loaded via `next/font` and self-hosted.
- Sidebar 250px (72px collapsed), top bar 68px, inputs 44px, buttons 42px, table rows 54px, radii 16 / 10 / 18px.
- WCAG 2.2 AA target in both themes: visible focus rings, semantic landmarks, keyboard-operable dialogs/menus/tabs/comboboxes, `aria-*` state on every custom control, status never conveyed by colour alone.
- **No text below 12px** — enforced by `npm run audit:ui`.
- Pipeline stage colours come from `STAGE_COLORS` in `src/lib/constants.ts`.

---

## Quick start (local)

**Prerequisites:** Node.js 22+, npm 10+. Nothing else — a local PostgreSQL 17 server is bundled through `embedded-postgres` for development and tests.

```bash
# 1. Install dependencies
npm install

# 2. Create your environment file
cp .env.example .env
# Generate 64 hex chars for APP_SECRET:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# …and paste it into APP_SECRET in .env
```

Local PostgreSQL is provisioned automatically (data + binaries under your OS temp directory, listening on `127.0.0.1:54329`):

```bash
npm run db:start        # start embedded PostgreSQL 17
npm run setup           # generate Prisma client, apply migrations, seed demo data
npm run dev             # http://localhost:3000
```

Or step by step:

```bash
npm run db:start
npm run db:generate
npm run db:migrate      # prisma migrate deploy
npm run db:seed         # deterministic 2-tenant demo workspace
npm run dev
```

Other useful database commands:

```bash
npm run db:status       # is the embedded server running?
npm run db:stop
npm run db:reset        # drop, re-migrate and re-seed (destroys local data)
```

> **Using your own PostgreSQL?** Point `DATABASE_URL` (and `TEST_DATABASE_URL` for integration tests) at any PostgreSQL 14+ instance and skip `db:start`. Migrations and seed commands are unchanged.

### Background worker

Email queued by the app, reminder scans and time-based automation triggers are processed by the worker. During development either run:

```bash
npm run worker          # one tick and exit
# or run continuously every WORKER_INTERVAL_MS (default 60s):
node --conditions=react-server --import tsx src/worker.ts --loop
```

or hit the scheduler endpoint with your `CRON_SECRET`:

```bash
curl -X POST http://localhost:3000/api/v1/jobs/tick -H "x-cron-secret: $CRON_SECRET"
```

---

## Demo accounts

After seeding, sign in at `/login` with any account below (password for all: **`Demo@12345`**).

| Workspace | Email | Role | Why use it |
| --- | --- | --- | --- |
| Velocity Demo (USD) | `owner@velocitycrm.test` | Organization Owner | Full access, seeded notifications, targets and reports |
| Velocity Demo | `admin@velocitycrm.test` | Administrator | Roles, members, settings, automation |
| Velocity Demo | `manager@velocitycrm.test` | Sales Manager | Team & pipeline management, audit log, automation — no org/role admin |
| Velocity Demo | `rep@velocitycrm.test` | Sales Representative | Own records only, no import / automation / team management |
| Velocity Demo | `rep2@velocitycrm.test` | Sales Representative | Second rep for ownership & leaderboard comparisons |
| Velocity Demo | `viewer@velocitycrm.test` | Viewer | Strictly read-only |
| Lumen Labs (EUR) | `owner@lumenlabs.test` | Organization Owner | Separate tenant — verify isolation |
| Lumen Labs | `rep@lumenlabs.test` | Sales Representative | Lumen rep |

> Demo-account hints are only shown on the login page outside production (`NODE_ENV !== 'production'`). Change or remove seeded users before exposing an internet-facing instance.

Seeded demo workspace at a glance: 2 teams, 2 pipelines (8-stage Sales Pipeline + 6-stage Enterprise Deals), 8 products, 20 companies, 32 contacts, 40 leads (2 fully converted), 38 deals across 12 months with stage history, 102 activities, 29 tasks, 10 calendar events, 10 quotes, 6 custom fields, 10 tags, 4 automations (3 active) with 7 real execution logs, 26 notifications, 15 targets across 3 months, 4 saved reports, signatures and audit entries. A second, smaller tenant (**Lumen Labs**, EUR) adds 1 pipeline, 1 team, 3 products, 4 companies, 4 contacts, 5 leads, 4 deals, 5 activities, 4 tasks, 1 event, 1 quote, 1 automation, 1 notification, 1 saved report and 2 targets for tenant-isolation tests.

---

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | ✅ | PostgreSQL connection string, e.g. `postgresql://postgres:postgres@127.0.0.1:54329/velocity_crm?schema=public`. |
| `APP_SECRET` | ✅ | ≥ 16 chars. Keys AES-256-GCM encryption for stored SMTP passwords. Rotating it invalidates saved SMTP passwords. |
| `APP_URL` | ✅ | Public base URL (`http://localhost:3000`). Used for links in emails, cookie `Secure` flag (https only) and same-origin checks. |
| `NODE_ENV` | – | `development` / `production` / `test`. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | – | System-level SMTP fallback (registration verification, password reset, invitations) and transport for organizations that have not configured their own. Leave blank to disable outbound email. |
| `ALLOW_DEV_EMAIL_LINKS` | – | `true` exposes one-time verification/reset/invite links in API responses when SMTP is unconfigured. Intended for automated tests and local QA only — **never enable in production**. |
| `STORAGE_DRIVER` | – | `local` (default) or `s3`. |
| `STORAGE_LOCAL_DIR` | – | Local upload directory, default `./storage/uploads`. |
| `S3_ENDPOINT` / `S3_REGION` / `S3_BUCKET` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | – | S3-compatible object storage (SigV4, path-style). Required when `STORAGE_DRIVER=s3`. |
| `CRON_SECRET` (or `JOBS_TICK_SECRET`) | – | Shared secret for `POST /api/v1/jobs/tick`. |
| `WORKER_INTERVAL_MS` / `WORKER_POLL_MS` | – | Worker loop interval (default 60s / 5s in Docker). |
| `TEST_DATABASE_URL` | tests | Separate database used by Vitest (`velocity_crm_test`). |
| `E2E_REBUILD` | – | `1` forces Playwright global setup to rebuild `.next`. |
| `E2E_CHROMIUM_EXECUTABLE` | – | Optional path to a system Chromium when Playwright's bundled browser cannot be installed. |

---

## NPM scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Next.js dev server on port 3000. |
| `npm run build` / `npm run start` | Production build / serve. |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run lint` | ESLint (Next.js flat config). |
| `npm run audit:ui` | Static design-system audit (font sizes, colour discipline, placeholders, route/E2E coverage, API wrappers, unsafe SQL). |
| `npm run test` | Vitest unit + integration suite (needs the local DB running). |
| `npm run test:e2e` | Playwright journey suite against a production build on port 3100. |
| `npm run worker` | Run one background-worker tick. |
| `npm run db:start` / `db:stop` / `db:status` | Local embedded PostgreSQL lifecycle. |
| `npm run db:generate` / `db:migrate` / `db:seed` / `db:reset` | Prisma client, migrations, seed. |
| `npm run setup` | `db:start` + generate + migrate + seed. |

---

## Testing

Current status (verified locally on 2026-12-28 against PostgreSQL 17 and a production build):

| Suite | Files | Tests | Result |
| --- | --- | --- | --- |
| Vitest — unit (`tests/unit`) | 8 | — | ✅ |
| Vitest — integration (`tests/integration`) | 9 | — | ✅ |
| **Vitest total** | **17** | **172** | ✅ all passed |
| Playwright E2E (`e2e/*.spec.ts`) | 13 | 36 | ✅ all passed |
| `npm run audit:ui` | — | — | ✅ 0 errors |

### Unit & integration tests (Vitest)

```bash
npm run db:start
npm run test                  # or: npx vitest run tests/unit/rbac.test.ts
```

- `tests/unit/*` — pure logic: RBAC, validation schemas, lead scoring, automation conditions/actions, quote totals, security helpers, CSV/XLSX tabular helpers, date utilities.
- `tests/integration/*` — real PostgreSQL through the actual route handlers: auth (sessions, 2FA, reset, register), RBAC matrix, tenant isolation, leads, deals, notifications, automation engine, import/validation. Each test truncates and re-seeds permissions via `resetTestDatabase()` against `TEST_DATABASE_URL`.

### End-to-end tests (Playwright)

```bash
npm run db:start
npx playwright install chromium     # once
npm run build                       # global setup also builds if .next is missing
npm run test:e2e                    # serial, production server on http://127.0.0.1:3100
npx playwright test e2e/leads.spec.ts
npx playwright test --headed
```

Playwright global setup re-seeds the demo database for a deterministic start, wipes cached auth state and launches `next start` via `scripts/e2e-server.mjs` with SMTP disabled and `ALLOW_DEV_EMAIL_LINKS=true`. Specs live in `e2e/` and cover: auth flows, dashboard & search, navigation smoke across every page and settings tab, leads, pipelines & deals, tasks & calendar, communications, products & quotes, reports, automation & sales team, notifications & settings, import/export, and RBAC + tenant isolation.

### UI / design-system audit

```bash
npm run audit:ui
```

Scans the whole `src/` tree and fails on text below 12px, arbitrary Tailwind hex colours outside approved brand-chrome files, placeholder copy, native browser dialogs, dead links, unlinked routes, routes with no E2E coverage, API routes missing a wrapper, and unsafe raw SQL.

---

## Docker deployment

```bash
cp .env.example .env    # set APP_SECRET at minimum, plus APP_URL and SMTP if available
docker compose up -d --build
# optional demo data:
docker compose exec app node --conditions=react-server --import tsx prisma/seed.ts
```

Services:

| Service | Role |
| --- | --- |
| `db` | PostgreSQL 17 with a persistent `pgdata` volume and `pg_isready` health check. |
| `app` | Production image; runs `prisma migrate deploy` then `next start` on port 3000. Health check: `GET /api/health`. Uploads live on the `uploads` volume. |
| `worker` | Same image with `command: … src/worker.ts --loop` for jobs, reminders and scheduled scans. |

Set `APP_SECRET` (required), `APP_URL`, `CRON_SECRET`, `SMTP_*`, and optionally `STORAGE_DRIVER=s3` + `S3_*` in `.env` or your orchestrator's secret store. See [docs/deployment.md](docs/deployment.md) for scaling, managed databases, backups, S3 and reverse-proxy notes.

---

## Project structure

```
prisma/
  schema.prisma            # 52 models — single source of truth for the data layer
  migrations/              # SQL migrations (init + two-factor recovery)
  seed.ts, seed/           # deterministic demo seed (Velocity Demo + Lumen Labs)
src/
  app/
    (auth)/                # login, register, forgot/reset, verify, 2FA challenge, accept invitation
    (app)/                 # authenticated workspace: dashboard, leads, contacts, companies, deals,
                           # pipelines, activities, tasks, calendar, communications, products, quotes,
                           # reports, automation, team, notifications, search, settings, help
    api/v1/                # REST API (146 route files, 214 handlers) + /api/health
    globals.css            # Midnight Pulse tokens & component utilities
  components/
    ui/                    # accessible UI kit (Modal, Tabs, DropdownMenu, DataTable primitives…)
    app/                   # app shell, DataTable, charts, forms, import wizard, automation builder…
    auth/                  # auth shell
  lib/
    auth*.ts, rbac.ts      # sessions, Argon2id, TOTP, RBAC helpers
    api.ts, route.ts       # route wrappers, auth context, CSRF, validation envelope
    crm/                   # domain services per module (leads, deals, tasks, quotes…)
    automation.ts, events.ts, jobs.ts, scoring.ts, dashboard.ts, reports.ts
    imports.ts, exports.ts, tabular.ts, excel.ts, pdf.ts, mailer.ts, email-service.ts, storage.ts
    constants.ts           # permissions, role templates, stage colours, triggers, report catalog
  worker.ts                # standalone background worker entry
tests/                     # Vitest unit + integration suites
e2e/                       # Playwright journeys + helpers
scripts/                   # db.mjs (embedded Postgres), e2e-server.mjs, ui-audit.mjs
docs/                      # architecture, API, RBAC, automation, deployment
```

---

## Documentation

- [docs/architecture.md](docs/architecture.md) — system shape, request lifecycle, data model, module services, jobs, storage, design-system implementation.
- [docs/api.md](docs/api.md) — REST conventions, authentication, error envelope, endpoint catalogue, exports and webhook-style scheduler endpoint.
- [docs/rbac.md](docs/rbac.md) — permission catalogue, the 8 built-in roles, record-level ownership, tenant scoping and how to add a role/permission.
- [docs/automation.md](docs/automation.md) — triggers, conditions, actions, execution lifecycle, loop/duplicate protection, retries and debugging.
- [docs/deployment.md](docs/deployment.md) — production checklist, Docker, managed PostgreSQL, SMTP, S3, worker/cron, backups, observability and troubleshooting.
- [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md) — phase-by-phase build log and verification results.

---

## Security highlights

- **Passwords:** Argon2id (`@node-rs/argon2`); breach-resistant minimum length and account lockout after repeated failures.
- **Sessions:** opaque 256-bit tokens, only SHA-256 hashes stored in `Session`; `HttpOnly`, `SameSite=Lax`, `Secure` when `APP_URL` is https; revocable per session; re-authentication required for sensitive changes.
- **2FA:** RFC 6238 TOTP (`otpauth`), ±1 window, replay-protected challenges, 10 hashed single-use recovery codes, dedicated short-lived challenge tokens.
- **Other tokens:** email verification, password reset and invitations are stored hashed and expire (24h / 1h / 7d).
- **CSRF / origin:** mutating API requests require a same-origin `Origin`/`Sec-Fetch-Site`; JSON-only bodies; no CORS wildcard.
- **Authorization:** every API handler is wrapped in `protectedRoute`/`publicRoute`; permissions are re-resolved from the database on every request (role changes take effect immediately); records are always filtered by `organizationId`.
- **Input validation:** every handler validates with Zod and returns a consistent `422 { message, errors }` envelope.
- **Secrets:** SMTP passwords encrypted at rest with AES-256-GCM keyed from `APP_SECRET`; API responses never return the stored password.
- **Uploads:** MIME/extension allow-list, size limit, randomized storage keys, per-tenant prefixes.
- **Headers:** `poweredByHeader: false`, `reactStrictMode`; no secrets in client bundles.
- **Audit:** security-relevant and record-changing operations write an `AuditLog` entry with actor, IP, user agent and before/after diffs.
- **Rate limiting:** in-memory sliding-window limiter on login, registration, password reset, 2FA verification and email sending.
