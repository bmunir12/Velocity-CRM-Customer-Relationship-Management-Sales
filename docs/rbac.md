# RBAC, Record Ownership & Multi-Tenancy

Velocity CRM enforces access at three independent layers on **every** request:

1. **Tenant isolation** — the record must belong to the caller's active organization (`organizationId`). Anything else is `404`.
2. **Role permissions** — the caller's role must grant the required permission (78 granular permissions across 22 modules).
3. **Record ownership** — for leads, contacts, companies and deals, users without `<module>.manage_all` may only update/delete records they own or that are unassigned.

The UI mirrors these rules (`useAuth().can(...)`) to hide unavailable actions, but the API is the source of truth and never trusts the client.

---

## Permission catalogue

Defined in `PERMISSION_DEFS` in `src/lib/constants.ts` (seeded into the `Permission` table by `ensurePermissions()`).

| Module | Permissions |
| --- | --- |
| Dashboard | `dashboard.view` |
| Leads | `leads.view`, `leads.create`, `leads.update`, `leads.delete`, `leads.import`, `leads.export`, `leads.manage_all` |
| Contacts | `contacts.view`, `contacts.create`, `contacts.update`, `contacts.delete`, `contacts.import`, `contacts.export`, `contacts.manage_all` |
| Companies | `companies.view`, `companies.create`, `companies.update`, `companies.delete`, `companies.import`, `companies.export`, `companies.manage_all` |
| Deals | `deals.view`, `deals.create`, `deals.update`, `deals.delete`, `deals.import`, `deals.export`, `deals.manage_all` |
| Sales Pipelines | `pipelines.view`, `pipelines.create`, `pipelines.update`, `pipelines.delete` |
| Activities | `activities.view`, `activities.create`, `activities.update`, `activities.delete` |
| Tasks | `tasks.view`, `tasks.create`, `tasks.update`, `tasks.delete` |
| Calendar | `calendar.view`, `calendar.create`, `calendar.update`, `calendar.delete` |
| Communications | `communications.view`, `communications.send`, `communications.manage` |
| Products & Services | `products.view`, `products.create`, `products.update`, `products.delete`, `products.import`, `products.export` |
| Quotations | `quotes.view`, `quotes.create`, `quotes.update`, `quotes.delete` |
| Reports & Analytics | `reports.view`, `reports.export` |
| Automation | `automation.view`, `automation.create`, `automation.update`, `automation.delete` |
| Sales Team | `team.view`, `team.manage` |
| Notifications | `notifications.view` |
| Organization Settings | `settings.view`, `settings.update` |
| Members & Invitations | `users.view`, `users.manage` |
| Roles & Permissions | `roles.view`, `roles.manage` |
| Custom Fields | `custom_fields.view`, `custom_fields.manage` |
| Lead Scoring | `scoring.view`, `scoring.manage` |
| Audit Logs | `audit.view` |

Notes:

- `*.import` / `*.export` gate the import wizard and CSV/XLSX exports separately from everyday create/update.
- `communications.manage` covers email templates, signatures and SMTP settings (SMTP also requires `settings.update`).
- `settings.update` is required to manage tags and picklists (`GET /tags` is open to signed-in members so tag pickers work).
- `audit.view` is granted to Sales Manager and above.

---

## Built-in roles

`ROLE_TEMPLATES` in `src/lib/constants.ts` seeds eight system roles for every organization. System roles cannot be edited or deleted (`isSystem`), preventing accidental lock-out.

| Role | Summary | Highlights / deliberate limits |
| --- | --- | --- |
| **Super Administrator** | All 78 permissions | Platform operator. |
| **Organization Owner** | All 78 permissions | Workspace owner. The last owner cannot be removed or demoted. |
| **Administrator** | All 78 permissions | Manages members, roles, settings, automation and all data. |
| **Sales Manager** | Full CRM data + `manage_all` on leads/contacts/companies/deals, pipelines, automation, team/targets, scoring, audit | **Not** `roles.*`, `users.*`, or `settings.*` — cannot change roles, invite/remove members, or edit organization settings. Sees the audit log. |
| **Sales Representative** | Own records across leads, contacts, companies, deals, activities, tasks, calendar; quotes; export; send communications | **No** `*.import`, **no** `manage_all` (ownership enforced), read-only products, no automation, no team management, no reports export, settings only Profile/Notifications. |
| **Marketing Manager** | Leads `manage_all` + import/export, contacts/companies import/export, automation, communications manage, custom fields, scoring | Read-only deals/pipelines; no team/targets; no settings/roles/audit. |
| **Support Agent** | Contacts/companies updates, activities, tasks, calendar, communications, view-only leads/deals/pipelines/products/quotes/reports/team | No delete on contacts/companies, no deals changes, no automation. |
| **Viewer** | Read-only on all primary CRM modules, reports, team and notifications | No create/update/delete/import/export/automation; leaderboard is visible, management controls hidden. |

### Quick capability matrix

| Capability | Owner / Admin | Sales Manager | Sales Rep | Viewer |
| --- | :---: | :---: | :---: | :---: |
| View dashboard, leads, deals, reports | ✅ | ✅ | ✅ | ✅ |
| Create / edit own leads & deals | ✅ | ✅ | ✅ | — |
| Edit anyone's leads & deals (`manage_all`) | ✅ | ✅ | — | — |
| Delete / restore records | ✅ | ✅ | own only | — |
| Import records | ✅ | ✅ | — | — |
| Export records / reports | ✅ | ✅ | records only | — |
| Manage pipelines | ✅ | ✅ | — | — |
| Build & run automations | ✅ | ✅ | — | — |
| Manage teams & targets | ✅ | ✅ | — | — |
| View audit log | ✅ | ✅ | — | — |
| Invite / edit members | ✅ | — | — | — |
| Create / edit custom roles | ✅ | — | — | — |
| Edit organization settings / SMTP | ✅ | — | — | — |
| View the workspace | ✅ | ✅ | ✅ | ✅ |

---

## Record ownership (`manage_all`)

Implemented by `canManageRecord(permissions, module, ownerId, userId)` in `src/lib/rbac.ts` and applied in `assertRecordAccess` (`src/lib/crm/common.ts`).

- If the role has `<module>.manage_all` → any record in the organization may be modified.
- Otherwise the caller may modify/delete a record only when `ownerId === userId` **or** `ownerId` is `null` (unassigned).
- Read access is not restricted by ownership — any member with `<module>.view` can view all records in their organization.
- On failure: `403 { "message": "You can only modify records that you own or that are unassigned." }`.
- Reps can still **create** records (they become the owner by default) and use bulk actions only on records they own; the bulk endpoints return `{ affected, skipped }`.

Endpoints using ownership checks: `PATCH/DELETE /leads/:id`, `/contacts/:id`, `/companies/:id`, `/deals/:id`, stage moves, bulk actions, import overrides and merge targets.

---

## Multi-tenancy

- Every tenant-owned table carries `organizationId`. Services build `where` clauses starting from `ctx.organizationId`; IDs are always looked up together with the organization (`findFirst({ where: { id, organizationId } })`), so a valid ID from another tenant returns **`404`**, never `403`, and never leaks existence.
- Users ↔ organizations is many-to-many through `OrganizationMember` (`roleId`, `title`, `status`). The session stores the user id; the active organization is resolved per request (and can be switched via `POST /auth/switch-organization`). Every membership change re-resolves the role's permissions from the database on the next request.
- "Recent" records, global search, dashboard aggregates, reports, exports, notifications, audit logs, counters (`Counter`), tags, custom fields, lookups, scoring rules, saved reports, teams and targets are all scoped per organization.
- The seed ships two tenants (Velocity Demo and Lumen Labs) and `e2e/rbac-tenant.spec.ts` plus `tests/integration/tenant-isolation.test.ts` assert there is no ID overlap, cross-tenant reads/mutations return 404, cross-tenant search returns zero rows and newly created records land in the creator's tenant.

---

## Custom roles

- Administrators (`roles.manage`) create custom roles in **Settings → Roles & permissions** or via `POST /api/v1/roles` with `{ name, description, permissions: string[] }`, optionally copying from an existing role or a template (`__full__` = all permissions).
- A custom role's permissions are stored in `RolePermission` and take effect immediately for assigned members.
- Deleting a custom role fails while members or pending invitations still reference it (`409`). System roles are locked.
- The last active Organization Owner cannot be demoted or removed, and an admin cannot remove themselves.

### Adding or changing permissions (developers)

1. Add the permission id to `PERMISSION_DEFS` in `src/lib/constants.ts`.
2. Assign it to the relevant `ROLE_TEMPLATES`.
3. Run `ensurePermissions()` (invoked by seed, registration and organization creation) to upsert the new `Permission` rows — existing organizations pick up added permissions for system roles on next seed/registration or via a small backfill.
4. Guard the API handler with `protectedRoute(handler, { permission: ['your.permission'] })` (or `anyPermission` for OR semantics).
5. Mirror it in the UI with `can('your.permission')`; the settings page filters its tabs by permission automatically from `SETTINGS_TABS`.
6. Add a case to `tests/integration/rbac.test.ts` and, where user-visible, `e2e/rbac-tenant.spec.ts`.

### Route- and UI-level enforcement points

| Layer | Mechanism |
| --- | --- |
| API route | `protectedRoute(handler, { permission \| anyPermission })` in `src/lib/api.ts`; ownership inside services via `assertRecordAccess`. |
| Settings tabs | `src/app/(app)/settings/settings-client.tsx` only renders tabs the user can access and falls back to `?tab=profile` when a forbidden tab is requested. |
| Navigation & actions | `useAuth().can(...)`; e.g. `New lead`, `Import`, `Export`, `Edit`, `Delete`, `New automation`, `New team`, `New target`, `Set target`, `New role`, `Invite member`. |
| Data scoping | Every Prisma query filtered by `ctx.organizationId`; see `src/lib/crm/*`. |
| Audit | Role, member, invitation, permission and settings changes write `AuditLog` entries. |
