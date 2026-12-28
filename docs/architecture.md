# Architecture

Velocity CRM is a single Next.js 16 application (App Router) backed by PostgreSQL through Prisma 6, plus an optional standalone background worker. The same codebase serves the React UI, the REST API and the job runner; there is no separate backend service to deploy.

```
┌────────────────────────────────────────────────────────────────────────────┐
│ Browser (React 19 client components)                                        │
│  • (auth) pages        – login, register, reset, verify, 2FA, invitation    │
│  • (app) workspace     – shell + module pages, data via /api/v1/*           │
└───────────────▲──────────────────────────────────────────────┬──────────────┘
                │ fetch (same-origin, JSON envelope)            │ SSR shell / redirects
┌───────────────┴──────────────────────────────────────────────▼──────────────┐
│ Next.js server (Node runtime)                                              │
│  app/api/v1/**/route.ts   → protectedRoute / publicRoute wrappers          │
│       auth context → org scope → permission check → Zod → domain service   │
│  lib/crm/*, automation, reports, dashboard, imports, exports, mailer …     │
│  lib/events.ts  ── domain events ──▶ automation engine (in-request)        │
│  lib/jobs.ts    ── queued jobs + scheduled scans (worker or /jobs/tick)    │
└───────────────┬───────────────────────────────────────┬────────────────────┘
                │ Prisma                                │ SMTP (nodemailer) / S3 / local FS
        ┌───────▼────────┐                     ┌────────▼─────────┐
        │  PostgreSQL 17 │                     │ External services│
        └────────────────┘                     └──────────────────┘
┌────────────────────────────────────────────────────────────────────────────┐
│ Worker process (src/worker.ts, --loop or cron)                             │
│  runTick(): run due Jobs → enqueue + run scan jobs (due-soon, overdue,     │
│  meeting approaching, deal close approaching) + time-based automations     │
└────────────────────────────────────────────────────────────────────────────┘
```

## Request lifecycle

1. **Route wrapper** — every handler is exported through `protectedRoute(handler, { permission | anyPermission })` or `publicRoute(handler)` from `src/lib/api.ts`.
   - Public routes parse the optional session so endpoints such as `/api/v1/jobs/tick` can accept either a cron secret or a signed-in administrator.
   - Protected routes resolve the session cookie (`vc_session`) → `AuthContext` (`user`, `organizationId`, `membership`, `role`, `permissions: Set<string>`). Missing/invalid session → `401`.
   - Mutating methods (`POST/PUT/PATCH/DELETE`) require a same-origin `Origin` / `Sec-Fetch-Site` header (CSRF defence); JSON content type is expected for JSON bodies.
   - Permissions are verified against the freshly resolved set (`ALL` of `permission`, or any of `anyPermission`). Failure → `403`.
2. **Validation** — `readJson(req, zodSchema)` parses and validates the body. Zod issues become HTTP 422 with `{ message: "Please correct the highlighted fields.", errors: { field: "message" } }`. Query helpers: `queryParam`, `parseListParams` (`q`, `page`, `pageSize`, `sortBy`, `sortDir`), `parseDateParam`.
3. **Domain service** — business logic lives in `src/lib/crm/*` (leads, contacts, companies, deals, pipelines, activities, tasks, events, products, quotes, productivity) and focused modules (`automation.ts`, `reports.ts`, `dashboard.ts`, `imports.ts`, `exports.ts`, `scoring.ts`). Services always take `ctx: AuthContext` and scope every Prisma query by `ctx.organizationId`.
4. **Side effects** — record writes call `writeAudit(...)` (audit log with before/after diff), `notifyUsers` / `notifyRoles` (notifications) and `emitDomainEvent(...)` (automation triggers). Automation failures are logged to `AutomationExecution` and never break the originating mutation.
5. **Response** — the wrapper serialises plain return values as `{ "data": ... }`; `listResponse` returns `{ "data": [...], "meta": { page, pageSize, total, totalPages } }`; `jsonCreated` returns `201` with `{ "data": ... }`; `fileResponse` streams CSV/XLSX/PDF with `Content-Disposition`. Errors use `ApiError` → `{ message, errors? }` with the appropriate status.

### Auth context resolution

- `src/lib/auth.ts`: opaque 256-bit session tokens, SHA-256 hash stored in `Session.tokenHash`, 30-day expiry (sliding renewal), cookie `vc_session` (`HttpOnly`, `SameSite=Lax`, `Secure` only for https `APP_URL`).
- `src/lib/auth-service.ts`: login, registration, email verification, password reset, invitation acceptance, 2FA challenge → session issuance, workspace switching.
- The `(app)/layout.tsx` client shell calls `/api/v1/auth/me`; on `401` it redirects to `/login`. `me` returns user, organization, membership, role, flattened `permissions[]`, organizations list, unread count, notification preferences and SMTP status. The `AuthProvider` exposes `can(permission)` and `canAny([...])` so the UI hides actions the API would reject — the API remains the source of truth.

## Data model (`prisma/schema.prisma`)

52 models, UUID primary keys (`cuid()`/UUID strings), `createdAt`/`updatedAt` timestamps, soft delete (`deletedAt`) on leads, contacts, companies, deals, tasks, products and quotes.

| Domain | Models |
| --- | --- |
| Identity & access | `User`, `Session`, `LoginHistory`, `PasswordResetToken`, `EmailVerificationToken`, `TwoFactorChallenge`, `TwoFactorRecoveryCode`, `UserPreference`, `Organization`, `OrganizationMember`, `Role`, `Permission`, `RolePermission`, `Invitation` |
| CRM core | `Lead`, `Contact`, `Company`, `Pipeline`, `PipelineStage`, `Deal`, `DealProduct`, `DealStageHistory`, `Activity`, `Task`, `TaskComment`, `CalendarEvent`, `EventAttendee`, `Note`, `Attachment` |
| Revenue | `Product`, `Quote`, `QuoteItem`, `Counter` |
| Engagement | `Email`, `EmailTemplate`, `EmailSignature`, `SmtpConfig`, `Notification`, `Team`, `TeamMember`, `SalesTarget` |
| Automation & insight | `Automation`, `AutomationExecution`, `LeadScoringRule`, `SavedReport` (dashboard widget layout lives in `UserPreference.dashboardWidgets`) |
| Customisation & governance | `CustomField`, `CustomFieldValue`, `Tag`, `RecordTag`, `LookupOption`, `AuditLog`, `Job` |

Conventions:

- Multi-tenancy: almost every business table has `organizationId` with a relation and an index; composite uniques such as `(organizationId, leadNumber)` keep counters per tenant.
- JSON columns are stored as strings (`String`/`Text`) and parsed through typed helpers (`parseJson`) — portable across databases and easy to inspect.
- Money is `Float` with an explicit `currency` on organizations, pipelines, deals, quotes, targets and products; formatting uses `Intl.NumberFormat` on the client.
- Display numbers (`LD-0001`, `DEAL-0001`, `QT-0001`, `TSK-0001`, …) come from the `Counter` table inside transactions, seeded so new records continue the sequence.
- Flexible relationships: `Activity`, `Task`, `CalendarEvent`, `Note`, `Attachment`, `Quote` and `Tag` links can point at any record type through typed `relatedType` / `relatedId` pairs.

### Migrations

`prisma/migrations/20261227170152_init` creates the full schema; `20261227171546_twofactor_recovery` adds `TwoFactorChallenge` and `TwoFactorRecoveryCode`. Apply with `npm run db:migrate` (`prisma migrate deploy`).

## Frontend architecture

- **Route groups** — `src/app/(auth)` for the unauthenticated shell, `src/app/(app)` for the workspace (shell layout + `AuthProvider`), `src/app/api/v1` for the API, `src/app/api/health` for probes.
- **Shell** — `src/components/app/app-shell.tsx`: 250px sidebar (72px collapsed) with permission-filtered sections, 68px top bar with global search trigger, quick-create menu, notification bell, theme toggle and user menu. Sidebar collapse and theme persist in `localStorage`.
- **Client data layer** — `src/lib/client/api.ts` (`api`, `apiList`, `apiEnvelope`, `buildQuery`, `downloadFile`, `errorMessage`) and `src/lib/client/hooks.ts` (`useApi`, `useList`, `useDebounced`). Responses are unwrapped from the `{ data }` envelope on the client; `useList` manages pagination, sorting and search for list pages and exposes `rows`, `meta`, `refresh`, `setRows`.
- **UI kit** — `src/components/ui/index.tsx` provides accessible, dependency-light primitives (Button, Input, Select, Textarea, Field, Checkbox, Switch, Card, Badge, Avatar, EmptyState, Modal, ConfirmDialog, Tabs, Segmented, DropdownMenu, Pagination, Tooltip, Skeleton, Progress, Kbd) with focus trapping, `aria-*` state and keyboard support. `src/components/app/common.tsx` adds `DataTable` (TanStack Table), `PageHeader`, `ErrorBlock`, `ServerPagination`, `useDirectory`.
- **Forms** — React Hook Form + Zod resolvers; shared CRM form components (`crm-forms.tsx`, `quote-forms.tsx`, `task-forms.tsx`, `event-forms.tsx`, `team-forms.tsx`, `automation-builder.tsx`, `pipeline-form.tsx`) map server-side `errors` back onto fields.
- **Charts** — Recharts 3 wrappers in `src/components/app/charts.tsx`, theme-aware via CSS variables.
- **Drag-and-drop** — dnd-kit pointer + keyboard sensors on the pipeline Kanban board, task board and dashboard widget ordering; drops call the API and update optimistically.
- **Styling** — Tailwind CSS v4 with semantic utilities defined in `src/app/globals.css` (`bg-surface`, `text-fg`, `text-muted`, `border-border`, `bg-primary`, `text-danger`, …) backed by CSS variables for `.dark` and `:root`. Midnight Pulse tokens: Midnight Navy `#10172A`, Electric Violet `#7657F6`, Vivid Indigo `#5145CD`, Neon Cyan `#22D3EE`, Soft Mint `#A7F3D0`; stage colors in `STAGE_COLORS`.
- **Fonts** — Plus Jakarta Sans (display) + Inter (body) loaded from Google Fonts via a `<link rel="stylesheet">` with `preconnect` hints in `src/app/layout.tsx`, falling back to the system UI font stack if the request fails, and exposed as `--font-display` / `--font-sans`.
- **Theme** — `vc-theme` (`dark` default); inline script in `src/app/layout.tsx` applies the class before paint to avoid flashing; `ThemeProvider` toggles it.
- **Toasts** — Sonner (`top-right`, close button) for mutation feedback; confirmation flows use `ConfirmDialog`.

## Cross-cutting services

| Library | Responsibility |
| --- | --- |
| `api.ts`, `route.ts` | Route wrappers, auth context, permission checks, CSRF, envelope + error helpers, file responses, list/date parsing. |
| `auth.ts`, `auth-service.ts`, `security.ts` | Sessions, Argon2id hashing, TOTP, recovery codes, hashed tokens, AES-256-GCM secret encryption, login history, lockout. |
| `rate-limit.ts` | In-memory sliding-window limiter (per IP + key) for auth and outbound email endpoints. |
| `rbac.ts` | Pure permission helpers: `hasPermission`, `hasAllPermissions`, `hasAnyPermission`, `canManageRecord` (owner/unassigned vs `*.manage_all`). |
| `constants.ts` | Permission catalogue (`PERMISSION_DEFS`), role templates, `STAGE_COLORS`, notification types, automation catalog, field metadata, scoring defaults, report catalog. |
| `audit.ts` | `writeAudit(actor, …)` with module/action/record label/before/after/IP/UA, truncated payloads. |
| `notifications.ts` | `notifyUsers` / `notifyRoles` (deduped by role), real-time preference gating. |
| `scoring.ts` | Rule-driven lead score (0–100) from field rules plus engagement signals (activities, emails, tasks, deal progress), rating thresholds COLD/WARM/HOT. |
| `automation.ts`, `events.ts` | Trigger matching, condition evaluation, action execution, loop & duplicate prevention, execution log, retry. |
| `jobs.ts` | Job queue (`enqueueJob`), optimistic claim, retries with exponential backoff, scheduled scans, `runTick()`. |
| `mailer.ts`, `email-service.ts` | Org-level SMTP config (decrypted at send time) with env fallback; `deliverMail` never reports success unless SMTP accepted the message; `sendTrackedEmail` records `QUEUED → SENT / FAILED` with provider message id or error. |
| `storage.ts` | Attachment storage: local filesystem or S3-compatible (SigV4 via `node:crypto`, path-style), MIME/extension allow-list, 10 MB cap. |
| `imports.ts`, `exports.ts`, `tabular.ts`, `excel.ts` | CSV parsing/writing (RFC 4180, BOM, delimiter detection), XLSX via ExcelJS, per-module schemas with aliases + auto-mapping, preview validation, duplicate detection, commit strategies (`skip` / `import`). |
| `pdf.ts` | Quote PDF (branded header, line items, totals, terms) and report PDF (KPI cards, section tables) via PDFKit. |
| `dashboard.ts`, `reports.ts`, `records.ts` | Live aggregations (14 KPIs, 10 chart datasets, target progress, recent activity) and the four report families (sales, leads, activities, customers) with reusable table/CSV/XLSX/PDF models. |
| `org-setup.ts` | Ensures the permission catalogue, role templates and default pipeline exist for new organizations. |

## Background processing

- `Job` rows (`type`, `payload`, `runAt`, `status`, `attempts`, `maxAttempts`, `lastError`, `lockedAt`) are processed by `runDueJobs()` with an optimistic `updateMany` claim so multiple workers never run the same job twice. Failures retry with exponential backoff (30s × 2ⁿ, capped at 1h) until `maxAttempts`.
- Job types: `email.send`, `scan.task_due_soon`, `scan.task_overdue`, `scan.meeting_approaching`, `scan.deal_close_approaching`.
- `runTick()` processes due jobs, enqueues & runs the scans, and fires time-based automation triggers (`task.overdue`, `deal.close_date_approaching`) with per-day dedupe keys.
- Trigger it via `npm run worker` (one tick), the long-running worker (`src/worker.ts --loop`), Docker `worker` service, or `POST /api/v1/jobs/tick` with `x-cron-secret`.
- Email can be sent inline (when an SMTP transport is configured) or queued through `email.send` jobs for retry on transient failures.

## Design decisions & trade-offs

- **REST + server actions avoided in favour of a typed REST layer** — the `api/v1` surface is exercised by the Playwright `APIRequestContext` and the Vitest integration suite, and stays usable by external clients. Next.js server actions are not used for data mutations.
- **Row-level flexibility via `relatedType`/`relatedId`** — keeps the schema compact (one timeline, notes and attachments table each) at the cost of application-level referential checks; services validate targets on write.
- **JSON stored as text** — simple, database-agnostic, and avoids provider-specific JSON querying.
- **Custom UI primitives instead of Radix** — full control over the Midnight Pulse look with zero extra runtime dependencies; accessibility states are tested end-to-end.
- **Local embedded PostgreSQL** — the development/test database is fully self-contained; production uses a standard `DATABASE_URL`.
