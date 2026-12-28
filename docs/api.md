# API Reference

All application endpoints live under `/api/v1`. They are JSON over HTTPS, authenticated with the session cookie issued at login, and return a consistent envelope. The same handlers power the web UI and are exercised directly by the Vitest integration suite and Playwright API tests.

- Base URL (local): `http://localhost:3000/api/v1`
- Health probe: `GET /api/health` → `{ status, database, latencyMs, at }` (no version prefix, no auth)
- Content type: `application/json` for requests with bodies; responses are `application/json` except file downloads.

## Conventions

### Response envelope

| Kind | Shape |
| --- | --- |
| Single resource | `{ "data": { ... } }` |
| Collection | `{ "data": [ ... ], "meta": { "page": 1, "pageSize": 20, "total": 42, "totalPages": 3 } }` |
| Created | HTTP `201` with `{ "data": { ... } }` |
| Mutation with message | `{ "data": { ... } }` and optionally `"message"` (e.g. `"Lead deleted."`) |
| Error | `{ "message": "Human readable explanation", "errors"?: { "field": "message" } }` |
| Validation error | HTTP `422` with `{ "message": "Please correct the highlighted fields.", "errors": { "email": "Enter a valid email address." } }` |

### Status codes

| Code | Meaning |
| --- | --- |
| `200` | Success. |
| `201` | Resource created. |
| `204` | Deleted, no body (where applicable). |
| `400` | Malformed request (bad id, invalid date, nothing to do). |
| `401` | No valid session. |
| `403` | Missing permission, record not owned (`*.manage_all`), CSRF/origin failure, or rate limited. |
| `404` | Not found **in the caller's organization** (also returned for cross-tenant IDs, so existence is never leaked). |
| `409` | Conflict (duplicate email, unique name, stale state). |
| `422` | Validation failed; see `errors`. |
| `429` | Too many requests (auth & email endpoints). |
| `500` | Unexpected server error (details are logged server-side only). |

### Authentication & CSRF

- Sign in via `POST /auth/login`. On success the response sets `vc_session` (`HttpOnly`, `SameSite=Lax`, `Secure` on https). Send it with `Cookie: vc_session=…` or use a cookie jar (`curl -c jar -b jar`).
- Mutating requests must be same-origin: send `Origin: <APP_URL>` (browsers do this automatically). A mismatched or missing origin on cookie-authenticated writes is rejected.
- If 2FA is enabled the login response returns a `twoFactorToken` challenge instead of a session; complete it with `POST /auth/2fa/verify` (TOTP or recovery code).
- The organization context comes from the active membership attached to the session; switch with `POST /auth/switch-organization`.

### List, search, sort & pagination

`GET` collection endpoints accept:

| Param | Description |
| --- | --- |
| `q` | Full-text search across the module's searchable fields (case-insensitive `contains`). |
| `page` | 1-based page number (default `1`). |
| `pageSize` | Rows per page (default `20`, max `100`). |
| `sortBy` | Field to sort by (allow-listed per module). |
| `sortDir` | `asc` or `desc`. |
| `deleted` | `only` (soft-deleted records), `true` (include deleted), or omitted (active only) where the module supports restore. |

Module-specific filters are documented in each section below. List `meta` always includes `total` and `totalPages`.

### Permissions

Each endpoint declares its required permission in code (`permission: ['leads.update']` or `anyPermission: ['team.view', 'users.view']`). See [rbac.md](rbac.md) for the catalogue.

### File downloads

Export and PDF endpoints respond with the file bytes plus `Content-Disposition: attachment; filename="…"`. Module exports use `<module>-<timestamp>.csv|xlsx`; reports use `<type>-report-<timestamp>.csv|xlsx|pdf`; quote PDFs use `<quoteNumber>.pdf`.

---

## Authentication & account

| Method & path | Permission | Description |
| --- | --- | --- |
| `POST /auth/register` | public | Create user + organization (first member becomes Organization Owner). Returns session + optional `verifyUrl` when SMTP is unconfigured and dev links are allowed. |
| `POST /auth/login` | public | Email + password. Returns session, the session user, organizations, or a `twoFactorToken` challenge. Rate-limited and lockout-aware. |
| `POST /auth/logout` | session | Revoke current session and clear cookie. |
| `GET /auth/me` | session | Current user, organization, membership, role, `permissions[]`, `organizations[]`, unread count, notification preferences, SMTP configured flag. Also `PATCH /auth/me` updates profile. |
| `POST /auth/forgot-password` | public | Always returns a generic success message. Returns `resetUrl` only when dev links are allowed and SMTP is unconfigured. |
| `POST /auth/reset-password` | public | Consume a reset token, set a new password, revoke other sessions. |
| `POST /auth/verify-email` | public | Consume a verification token. |
| `POST /auth/resend-verification` | public | Re-issue a verification email. |
| `POST /auth/change-password` | session | Requires current password; revokes other sessions. |
| `POST /auth/2fa/setup` | session | Generate a TOTP secret + QR data URL + recovery codes preview. |
| `POST /auth/2fa/enable` | session | Confirm the first TOTP code and turn 2FA on (returns recovery codes). |
| `POST /auth/2fa/verify` | challenge token | Complete login with a TOTP code; issues a session. |
| `POST /auth/2fa/recovery` | challenge token | Complete login with a single-use recovery code. |
| `POST /auth/2fa/recovery-codes` | session | Regenerate recovery codes (requires password). |
| `POST /auth/2fa/disable` | session | Disable 2FA (requires password + valid TOTP/recovery code). |
| `GET /auth/sessions` | session | List active sessions with device/IP/last-seen. |
| `DELETE /auth/sessions/:id` | session | Revoke one of your sessions. |
| `POST /auth/switch-organization` | session | Switch the active organization (must be a member). |
| `GET /invitations/validate?token=` | public | Preview an invitation (organization name, email, role, expiry). |
| `POST /invitations/accept` | public | Accept an invitation with a token; new users set name + password. |

## Organization & administration

| Method & path | Permission | Description |
| --- | --- | --- |
| `GET /organization` | `settings.view` | Organization profile, localization, scoring thresholds, usage counts. |
| `PATCH /organization` | `settings.update` | Update name, slug, logo, currency, timezone, locale, fiscal year, date/number formats, scoring thresholds. |
| `GET /organization/security` · `PATCH /organization/security` | `settings.view` / `settings.update` | Effective security posture (session policy, SMTP configured, storage driver, dev-link flag) and security policy settings. |
| `GET /members` | `users.view` | Members with role, title, status, last active. |
| `PATCH /members/:id` | `users.manage` | Change role/title/status. Owner & self-protection rules apply. |
| `DELETE /members/:id` | `users.manage` | Remove a member (cannot remove the last owner). |
| `GET /invitations` | `users.manage` | Pending / accepted / revoked invitations. |
| `POST /invitations` | `users.manage` | Invite by email + role (+ optional title). Sends email when SMTP is configured; otherwise returns `inviteUrl` when dev links are allowed. |
| `POST /invitations/:id/resend` | `users.manage` | Re-send / refresh the invitation token. |
| `DELETE /invitations/:id` | `users.manage` | Revoke a pending invitation. |
| `GET /permissions` | `roles.view` | Permission catalogue grouped by module with labels. |
| `GET /roles` | `roles.view` | Roles with permission ids, member counts, pending invitations, `isSystem`. |
| `POST /roles` | `roles.manage` | Create a custom role (clone from an existing role or start from scratch). |
| `PATCH /roles/:id` | `roles.manage` | Edit name/description/permissions of a custom role (system roles are locked). |
| `DELETE /roles/:id` | `roles.manage` | Delete a custom role (fails if assigned). |
| `GET /audit-logs` | `audit.view` | Paginated audit trail. Filters: `q`, `module`, `action`, `userId`, `from`, `to`. `meta` also returns `modules[]` and `actions[]` for filter options. |
| `GET /preferences` · `PATCH /preferences` | session | Read/update user preferences (`theme`, `sidebarCollapsed`, `dashboardWidgets`, `notificationPrefs`, `recentSearches`). |
| `POST /jobs/tick` | `settings.update` or `x-cron-secret` | Run one scheduler tick (jobs + scans). |

## Dashboard, search & reports

| Method & path | Permission | Description |
| --- | --- | --- |
| `GET /dashboard?preset=&from=&to=` | `dashboard.view` | 14 KPIs, 10 chart datasets, target progress, recent activity, pipeline snapshot, period comparison. Presets: `this_month`, `last_month`, `this_quarter`, `last_quarter`, `this_year`, `last_12_months`, `custom`. |
| `GET /search?q=` | session | Grouped search results across leads, contacts, companies, deals, tasks, activities, events, products, quotes + module browse counts. |
| `GET /directory` | session | Lightweight member/team/stage lists used to populate pickers. |
| `GET /reports/:type?preset=&from=&to=&ownerId=&teamId=&pipelineId=` | `reports.view` | Build a report: `type` ∈ `sales`, `leads`, `activities`, `customers`. Returns KPI summary, chart series, sections/tables, currency and period metadata. |
| `GET /reports/:type/export?format=csv\|xlsx\|pdf&…` | `reports.export` | Download the same report as CSV, XLSX or PDF. |
| `GET /saved-reports` · `POST /saved-reports` | `reports.view` | List / create saved reports (name, type, filters JSON, visibility). |
| `PATCH /saved-reports/:id` | `reports.view` | Rename or update filters. |
| `DELETE /saved-reports/:id` | `reports.view` | Delete a saved report. |
| `GET /leaderboard?period=YYYY-MM&teamId=` | `team.view` | Ranked reps with attainment, won value, deals won, quota; totals; currency. |

## Leads

| Method & path | Permission | Description |
| --- | --- | --- |
| `GET /leads` | `leads.view` | Filters: `status`, `rating`, `source`, `ownerId` (`me` / `unassigned` / id), `teamId`, `minScore`, `maxScore`, `deleted`. |
| `POST /leads` | `leads.create` | Create a lead; applies scoring, fires `lead.created`. |
| `GET /leads/:id` | `leads.view` | Full lead incl. owner, tags, custom fields, score breakdown, related activities/tasks/deals, converted records (404 for other tenants). |
| `PATCH /leads/:id` | `leads.update` + ownership | Update fields. Ownership: owner or `leads.manage_all`. |
| `DELETE /leads/:id` | `leads.delete` + ownership | Soft delete. |
| `POST /leads/:id/restore` | `leads.delete` | Restore from trash. |
| `POST /leads/:id/score` | `leads.update` | Recompute score immediately. |
| `POST /leads/:id/convert` | `leads.update` | Convert to contact + company (find-or-create by email/name) and optionally create a deal in a chosen pipeline/stage with value & expected close date. |
| `GET /leads/duplicates` | `leads.view` | Group duplicate candidates by email, phone or name. |
| `POST /leads/merge` | `leads.update` | Merge duplicate leads into a primary (moves activities, notes, tags, custom values). |
| `POST /leads/bulk` | `leads.update` (or `leads.delete` for delete/restore) | Body `{ ids, action, … }` where action ∈ `delete`, `restore`, `assign` (`ownerId`), `update` (`fields`), `add_tag` (`tag`). Returns `{ affected, skipped }`. |
| `POST /leads/import` | `leads.import` | Import wizard. Body `{ module: 'leads', mode: 'validate' \| 'commit', rows, mapping, duplicateStrategy: 'skip' \| 'import' }`. Validate returns `{ summary: { total, valid, duplicates, invalid }, errors, duplicatesPreview, samples }`. Commit returns `{ module, total, imported, skippedDuplicates, skippedInvalid, failed[], leads[] }`. |
| `GET /leads/export?format=csv\|xlsx&…filters` | `leads.export` | Export the filtered list. |

## Contacts & companies

| Method & path | Permission | Description |
| --- | --- | --- |
| `GET/POST /contacts` | `contacts.view` / `contacts.create` | Filters: `companyId`, `ownerId`, `status`, `source`, `deleted`. |
| `GET/PATCH/DELETE /contacts/:id`, `POST /contacts/:id/restore` | `contacts.*` | Full contact record with company, deals, quotes, timeline; ownership rules apply. |
| `GET /contacts/duplicates`, `POST /contacts/merge`, `POST /contacts/bulk`, `POST /contacts/import`, `GET /contacts/export` | as leads | Same duplicate/bulk/import/export contract as leads. |
| `GET/POST /companies` | `companies.view` / `companies.create` | Filters: `industry`, `size`, `ownerId`, `deleted`. |
| `GET/PATCH/DELETE /companies/:id`, `POST /companies/:id/restore` | `companies.*` | Company 360° with contacts, deals, quotes, timeline, notes, custom fields. |
| `GET /companies/duplicates`, `POST /companies/merge`, `POST /companies/bulk`, `POST /companies/import`, `GET /companies/export` | as leads | Duplicate detection by domain/name. |

## Deals & pipelines

| Method & path | Permission | Description |
| --- | --- | --- |
| `GET /deals` | `deals.view` | Filters: `status` (`open` \| `won` \| `lost` \| `all`), `pipelineId`, `stageId`, `ownerId`, `priority`, `deleted`, plus `q`, pagination and sorting. |
| `POST /deals` | `deals.create` | Create a deal (stage defaults to the pipeline's first open stage; stage history recorded). |
| `GET/PATCH/DELETE /deals/:id`, `POST /deals/:id/restore` | `deals.*` | Detail includes stage history, products/lines, contact, company, owner, tags, custom fields. |
| `PATCH /deals/:id/stage` | `deals.update` | Move a deal. Body `{ stageId, note?, lostReason?, value? }`. Handles won/lost stages, probability, closed date and `DealStageHistory`; emits `deal.stage_changed`, `deal.won` or `deal.lost`. `POST` is an alias. |
| `POST /deals/:id/duplicate` | `deals.create` | Clone a deal (not its stage history). |
| `POST /deals/bulk` | `deals.update` | `delete`, `restore`, `assign`, `update`, `add_tag`. |
| `POST /deals/import`, `GET /deals/export` | `deals.import` / `deals.export` | Same import/export contract (company/contact resolved or created by name/email). |
| `GET/POST /pipelines` | `pipelines.view` / `pipelines.create` | List with stage + deal aggregates; create with stages. |
| `GET/PATCH/DELETE /pipelines/:id` | `pipelines.*` | Pipeline & stage editor (name, color, probability, won/lost, order). Deleting is blocked while deals reference it unless a default remains. |
| `GET /pipelines/:id/board` | `pipelines.view` | Kanban board columns with deals (filters `ownerId`, `q`, value totals per column). |
| `GET /pipelines/:id/analytics` | `pipelines.view` | Funnel, value by stage, won/lost by owner, stage ageing, conversion and owner performance. |

## Activities, tasks & calendar

| Method & path | Permission | Description |
| --- | --- | --- |
| `GET/POST /activities` | `activities.view` / `activities.create` | Filters: `type`, `status`, `assignedToId`, `relatedType`, `relatedId`, `from`, `to`. |
| `PATCH/DELETE /activities/:id`, `POST /activities/:id/complete`, `POST /activities/:id/reopen` | `activities.*` | Complete stamps `completedAt`, emits `activity.completed`. |
| `GET/POST /tasks` | `tasks.view` / `tasks.create` | Filters: `status`, `priority`, `assignedToId`, `relatedType`, `relatedId`, `dueBefore`, `dueAfter`, `deleted`, `view`. |
| `GET/PATCH/DELETE /tasks/:id`, `POST /tasks/:id/restore` | `tasks.*` | Detail includes comments, recurrence, related record. |
| `POST /tasks/:id/complete`, `POST /tasks/:id/reopen` | `tasks.update` | Completing a recurring task spawns its next occurrence. |
| `GET/POST /tasks/:id/comments`, `DELETE /tasks/:id/comments/:commentId` | `tasks.view` / comment author | Task discussion. |
| `POST /tasks/bulk`, `GET /tasks/export` | `tasks.update` / `tasks.view` | Bulk status/priority/assignee/delete/restore; CSV/XLSX export. |
| `GET/POST /events` | `calendar.view` / `calendar.create` | Filters: `from`, `to`, `type`, `relatedType`, `relatedId`. Includes attendees. |
| `PATCH/DELETE /events/:id` | `calendar.*` | Update/delete; attendees synced (internal users + external guests). |
| `GET /timeline?entityType=&entityId=` | module `.view` | Unified chronological feed (activities, tasks, events, notes, emails, stage changes, audit) for a record. |

## Communications

| Method & path | Permission | Description |
| --- | --- | --- |
| `GET /emails` | `communications.view` | Email history (filters `status`, `relatedType`, `relatedId`, `q`). Never fabricates `SENT`. |
| `POST /emails/send` | `communications.send` | Body: `to`, `cc?`, `bcc?`, `subject`, `body` (HTML), `templateId?`, `signatureId?`, `relatedType?`, `relatedId?`, `track?`. Returns the tracked `Email` record with `status` (`SENT`, `FAILED`, `QUEUED`) and `error` when not delivered. Fails with a clear message when SMTP is not configured. |
| `GET /emails/:id` | `communications.view` | Email detail incl. body, status, provider message id, error. |
| `GET/POST /email-templates`, `PATCH/DELETE /email-templates/:id` | `communications.view` / `communications.manage` | Template CRUD (`name`, `subject`, `body`, `category`, `isActive`). |
| `GET/POST /email-signatures`, `PATCH/DELETE /email-signatures/:id` | `communications.view` / `communications.manage` | Signature CRUD (`name`, `body`, `isDefault`). Setting default unsets others. |
| `GET/PUT/DELETE /email-settings` | `settings.view` + `communications.manage` (GET); `settings.update` + `communications.manage` (PUT/DELETE) | SMTP configuration for the organization. `GET` returns host/port/secure/user/from/enabled + `passwordSet` (never the password). `PUT` encrypts and stores the password. Returns `configured` status. `DELETE` clears it (this is how the UI "removes" saved settings). |
| `POST /email-settings/test` | `settings.update` + `communications.manage` | Verify SMTP credentials with `transporter.verify()` and a test message. Returns real transport result/error. |

## Products & quotations

| Method & path | Permission | Description |
| --- | --- | --- |
| `GET/POST /products` | `products.view` / `products.create` | Filters: `category`, `status`, `q`, `deleted`; `GET /products/stats` returns totals. |
| `GET/PATCH/DELETE /products/:id`, `POST /products/:id/restore` | `products.*` | Product CRUD; `active` toggle via `PATCH`. |
| `POST /products/import`, `GET /products/export` | `products.import` / `products.export` | Import/export contract; SKU uniqueness. |
| `GET/POST /quotes` | `quotes.view` / `quotes.create` | Filters: `status`, `contactId`, `companyId`, `dealId`, `deleted`; list returns totals. |
| `GET/PATCH/DELETE /quotes/:id`, `POST /quotes/:id/restore` | `quotes.*` | Quote with line items, computed totals, customer, deal. |
| `POST /quotes/:id/status` | `quotes.update` | Body `{ status }` following the quote lifecycle (draft → sent → accepted / declined / expired). |
| `POST /quotes/:id/duplicate` | `quotes.create` | Clone with a new quote number and items. |
| `GET /quotes/:id/pdf` | `quotes.view` | Download branded PDF (`<quoteNumber>.pdf`). |

## Automation

| Method & path | Permission | Description |
| --- | --- | --- |
| `GET /automations` | `automation.view` | Rules with trigger, conditions, actions, `isActive`, `runCount`, `lastRunAt`, recent execution stats. |
| `POST /automations` | `automation.create` | Create a rule (`name`, `description`, `triggerType`, `conditions`, `actions[]`, `isActive`). |
| `PATCH /automations/:id` | `automation.update` | Update rule or toggle `isActive`. |
| `DELETE /automations/:id` | `automation.delete` | Delete rule (its executions are removed). |
| `GET /automations/meta` | `automation.view` | Triggers, fields, operators, action types and option lists for the builder. |
| `GET /automations/executions?automationId=&status=&page=` | `automation.view` | Execution log with `meta.statusCounts`. |
| `GET /automations/executions/:id` | `automation.view` | Full execution: payload, per-action log, error, attempt, duration. |
| `POST /automations/executions/:id/retry` | `automation.update` | Re-run the rule's actions for the recorded payload (increments `attempt`); `SUCCESS` executions cannot be retried. |

See [automation.md](automation.md) for trigger/condition/action semantics.

## Notifications, tags, custom fields, lookups & scoring

| Method & path | Permission | Description |
| --- | --- | --- |
| `GET /notifications?filter=all\|unread&q=` | `notifications.view` | Paginated notifications; `meta` includes `unread` count. |
| `PATCH /notifications/:id` | `notifications.view` | Mark read/unread (`{ read: true }`). |
| `DELETE /notifications/:id` | `notifications.view` | Delete a notification. |
| `POST /notifications/read-all` | `notifications.view` | Mark all as read. |
| `GET/POST /tags`, `PATCH/DELETE /tags/:id` | `settings.update` | Tag CRUD with colour + usage counts (GET is available to any signed-in member so tag pickers work). Record tagging happens via record `PATCH` (`tagIds`) or bulk `add_tag` with the module's update permission. |
| `GET/POST /custom-fields`, `PATCH/DELETE /custom-fields/:id`, `POST /custom-fields/reorder` | `custom_fields.view` / `custom_fields.manage` | Per-module field definitions (text, textarea, number, decimal, date, datetime, select, multiselect, checkbox, url, email, phone) with options, required, visible, order. Values are stored per record. |
| `GET/POST /lookups`, `PATCH/DELETE /lookups/:id` | `settings.view` / `settings.update` | Configurable picklists (`lead_status`, `lead_source`, `industry`, `company_size`, `deal_lost_reason`) with colours, order and system markers. |
| `GET/POST /scoring-rules`, `PATCH/DELETE /scoring-rules/:id` | `scoring.view` / `scoring.manage` | Lead scoring rules (field/event, operator, value, points, active). |
| `POST /scoring-rules/recompute` | `scoring.manage` | Recompute scores and ratings for all active leads; returns counts + distribution. |

## Teams & targets

| Method & path | Permission | Description |
| --- | --- | --- |
| `GET/POST /teams` | `team.view` / `team.manage` | Teams with manager, members, target summary. |
| `PATCH/DELETE /teams/:id` | `team.manage` | Update name/description/manager/members or delete. |
| `GET /targets?period=YYYY-MM` | `team.view` | Individual & team targets for a period plus available `periods[]`; includes achieved amounts computed from won deals. |
| `POST /targets` | `team.manage` | Create a target for a user or team in a period. Creating a target for an existing user+period **updates it in place** (`{ updated: true }`). |
| `PATCH/DELETE /targets/:id` | `team.manage` | Edit amount/period or delete. |

## Notes & attachments

| Method & path | Permission | Description |
| --- | --- | --- |
| `POST /notes` | any of `leads/contacts/companies/deals/tasks.update` | Add a note to a record (`entityType`, `entityId`, `body`). Notes are returned inline with record detail and via `/timeline`. |
| `PATCH/DELETE /notes/:id` | note author or module `.manage_all` | Edit/delete. |
| `POST /attachments` (multipart `file`, `entityType`, `entityId`) | module `.update` | Upload an attachment (allow-listed types, ≤ 10 MB); stored locally or in S3. |
| `GET /attachments/:id/download` | module `.view` | Stream the file with `Content-Disposition`. |
| `DELETE /attachments/:id` | module `.delete` or uploader | Delete record + object. |

## Imports (shared contract)

`POST /{module}/import` for `module` ∈ `leads`, `contacts`, `companies`, `deals`, `products`.

```jsonc
// 1) Validate / preview
{ "module": "leads", "mode": "validate", "rows": [{ "First Name": "Avery", "Last Name": "Ng", "Email": "avery@example.test" }], "mapping": { "firstName": "First Name", "lastName": "Last Name", "email": "Email" } }
// → { "data": { "module": "leads", "missingRequired": [], "summary": { "total": 1, "valid": 1, "duplicates": 0, "invalid": 0 }, "errors": [], "duplicatesPreview": [], "samples": [...] } }

// 2) Commit
{ "module": "leads", "mode": "commit", "rows": [...], "mapping": {...}, "duplicateStrategy": "skip" }  // or "import"
// → { "data": { "module": "leads", "total": 1, "imported": 1, "skippedDuplicates": 0, "skippedInvalid": 0, "failed": [], "leads": [...] } }
```

- Field keys, labels, required flags and auto-map aliases are declared in `IMPORT_FIELDS` in `src/lib/imports.ts`; `GET /imports/meta?module=` returns them, and `POST /imports/parse` parses an uploaded CSV/XLSX body into `{ columns, rows }`.
- `summary.valid` already excludes duplicates. `duplicateStrategy: 'skip'` imports `valid` rows; `'import'` imports `valid + duplicates`.
- Duplicate detection: leads by email/phone, contacts by email/phone, companies by domain/name, deals by name+company, products by SKU.

---

## Examples

**Sign in and list open deals**

```bash
BASE=http://localhost:3000/api/v1
curl -s -c jar.txt -H "Origin: http://localhost:3000" -H "Content-Type: application/json" \
  -d '{"email":"owner@velocitycrm.test","password":"Demo@12345"}' "$BASE/auth/login"

curl -s -b jar.txt "$BASE/deals?status=open&pageSize=5&sortBy=value&sortDir=desc"
```

**Create a lead**

```bash
curl -s -b jar.txt -H "Origin: http://localhost:3000" -H "Content-Type: application/json" \
  -d '{"firstName":"Avery","lastName":"Ng","email":"avery.ng@example.test","companyName":"Northwind","status":"New"}' \
  "$BASE/leads"
```

**Move a deal stage**

```bash
curl -s -b jar.txt -X PATCH -H "Origin: http://localhost:3000" -H "Content-Type: application/json" \
  -d '{"stageId":"<stage-id>","note":"Verbal yes on the call"}' \
  "$BASE/deals/<deal-id>/stage"
```

**Run the scheduler from cron**

```bash
curl -s -X POST -H "x-cron-secret: $CRON_SECRET" "$BASE/jobs/tick"
```

**Download a quote PDF**

```bash
curl -s -b jar.txt -o QT-0001.pdf "$BASE/quotes/<quote-id>/pdf"
```

---

## Error handling in the UI

- `api()` in `src/lib/client/api.ts` throws an `ApiError` carrying `status`, `message` and `errors`. Forms catch it and apply field errors via React Hook Form `setError`; toasts show `message` for non-field failures.
- The app shell redirects to `/login?next=…` on `401`. Permission changes take effect on the next request (no stale permission cache).
