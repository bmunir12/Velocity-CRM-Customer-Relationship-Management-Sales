# Workflow Automation Engine

Velocity CRM's automation engine turns CRM events into actions without code. A rule pairs one **trigger** with optional **conditions** and up to ten **actions**. Every run is recorded in `AutomationExecution` with the triggering payload, a per-action log, duration, attempt count and any error — visible in the UI under **Automation → Execution log**.

- Builder UI: `/automation` → **New automation** (`src/components/app/automation-builder.tsx`).
- Engine: `src/lib/automation.ts`; event bridge: `src/lib/events.ts`; scheduled triggers: `src/lib/jobs.ts`.
- API: `/api/v1/automations*` (see [api.md](api.md#automation)).
- Permissions: `automation.view`, `automation.create`, `automation.update`, `automation.delete`.

---

## Rule shape

Stored in `Automation` (`name`, `description`, `triggerType`, `conditions` JSON, `actions` JSON, `isActive`, `runCount`, `lastRunAt`, `createdById`):

```jsonc
{
  "name": "Welcome new leads",
  "description": "Tag, assign and create a first follow-up task.",
  "triggerType": "lead.created",
  "conditions": {
    "logic": "AND",                       // "AND" | "OR"
    "rules": [                            // up to 20 rules
      { "field": "estimatedBudget", "operator": "greater_than", "value": "10000" },
      { "field": "source", "operator": "equals", "value": "Referral" }
    ]
  },
  "actions": [                            // 1–10 actions, executed in order
    { "type": "add_tag", "tag": "Hot prospect" },
    { "type": "assign_lead", "userId": "<user-id>" },
    { "type": "create_task", "title": "Call {{company}} about {{status}}", "dueInDays": 2, "priority": "HIGH" }
  ],
  "isActive": true
}
```

- Empty `rules` → the rule always matches.
- Conditions are evaluated against the trigger record's current field values merged with trigger metadata (for example `from`/`to` on `lead.status_changed`, `fromStageId`/`toStageId` on `deal.stage_changed`).
- Only **active** rules fire. Inactive rules can still be edited, retried manually from execution details, or re-activated.

---

## Triggers

| Trigger | Entity | Fired when |
| --- | --- | --- |
| `lead.created` | lead | A lead is created (UI, API, import, conversion helpers). |
| `lead.updated` | lead | A lead field changes. |
| `lead.status_changed` | lead | Lead `status` changes (meta: `from`, `to`). |
| `lead.assigned` | lead | A lead's owner changes. |
| `lead.converted` | lead | A lead is converted to contact/company/deal. |
| `contact.created` | contact | A contact is created (including via lead conversion). |
| `deal.created` | deal | A deal is created. |
| `deal.updated` | deal | A deal's fields change. |
| `deal.stage_changed` | deal | A deal moves to another stage (meta: `fromStageId`, `toStageId`). |
| `deal.won` | deal | A deal enters a stage flagged as won. |
| `deal.lost` | deal | A deal enters a stage flagged as lost. |
| `task.created` | task | A task is created. |
| `task.overdue` | task | Scheduled scan: open tasks past their due date. |
| `activity.completed` | activity | An activity is marked complete. |
| `deal.close_date_approaching` | deal | Scheduled scan: open deals with `expectedCloseDate` within the next 7 days. |

**Time-based triggers** (`task.overdue`, `deal.close_date_approaching`) are emitted by the scheduler (`runTick()` → `runTaskOverdueScan()`, `runDealCloseApproachingScan()`). They are deduplicated **once per rule, record and UTC day** via the unique `AutomationExecution.dedupeKey`, so a scan that runs every few minutes never spams actions — and multiple workers cannot double-run.

---

## Condition fields & operators

Fields exposed per entity (builder options from `AUTOMATION_FIELDS` in `src/lib/constants.ts`):

| Entity | Fields |
| --- | --- |
| Lead | `status`, `source`, `rating`, `industry`, `jobTitle`, `companyName`, `estimatedBudget`, `score`, `email`, `country`, `ownerId`, `expectedPurchaseDate`, `createdAt` |
| Contact | `jobTitle`, `department`, `country`, `city`, `ownerId`, `email` |
| Deal | `value`, `probability`, `priority`, `source`, `type`, `stageId`, `pipelineId`, `expectedCloseDate`, `ownerId`, `name` |
| Task | `status`, `priority`, `title`, `assignedToId`, `dueDate` |
| Activity | `type`, `status`, `priority`, `title`, `assignedToId` |

Operators (`CONDITION_OPERATORS`):

| Operator | Behaviour |
| --- | --- |
| `equals` / `not_equals` | Case-insensitive string comparison; empty values never `equals`. |
| `contains` | Case-insensitive substring; false for empty values. |
| `is_empty` / `not_empty` | Null/empty string checks. |
| `greater_than` / `less_than` | Numeric comparison (both sides parsed as numbers). |
| `date_before` / `date_after` | Date comparison (`new Date(value)`). |

`logic: "AND"` requires all rules; `"OR"` requires any. Rules are pure functions (`matchConditionRule`, `matchConditions`) covered by unit tests.

---

## Actions

Actions run **in order**; a failing action does not stop the remaining actions. Each produces a log entry `{ action, status: success|failed|skipped, detail }`.

| Type | Fields | Behaviour |
| --- | --- | --- |
| `assign_lead` | `userId` | Sets lead owner (must be an active member), notifies them, emits `lead.assigned`. Skipped for non-leads. |
| `assign_deal` | `userId` | Sets deal owner, notifies them. Skipped for non-deals. |
| `change_status` | `status` | Changes lead status, recomputes lead score, emits `lead.status_changed` + `lead.updated`. Skipped if unchanged. |
| `change_stage` | `stageId` | Moves a deal through the standard stage-change pipeline (history, probability, won/lost dates, side effects, events). |
| `create_task` | `title`, `description`, `dueInDays` (0–365, default 2), `priority`, `userId?` | Creates a `NOT_STARTED` task linked to the record; assignee = `userId` → record owner/assignee → actor. Notifies assignee and emits `task.created`. |
| `create_activity` | `activityType`, `title`, `description`, `dueInDays`, `userId?` | Creates a pending activity linked to the record. |
| `create_followup` | `title`, `description`, `dueInDays`, `userId?` | Creates a high-priority `FOLLOW_UP` activity. |
| `send_email` | `templateId?`, `subject?`, `body?`, `to?` | Renders templates with variables and sends through `sendTrackedEmail` (real SMTP). Fails cleanly (logged) when SMTP is unconfigured or the record has no valid email. |
| `send_notification` | `userId?`, `recipient` (`record_owner` \| `actor` \| `admins`), `title`, `message` | In-app notification to the resolved recipients, deep-linked to the record. Fails if no recipient resolves. |
| `notify_manager` | `title`, `message` | In-app notification to active Sales Managers, Administrators and Owners. |
| `add_tag` | `tag` | Finds-or-creates the tag and attaches it to the record (leads, contacts, companies, deals). |
| `update_field` | `field`, `value` | Safe allow-listed field updates: lead (`status`, `source`, `industry`, `jobTitle`, `companyName`, `country`, `city`, `estimatedBudget`, `expectedPurchaseDate`), deal (`priority`, `source`, `type`, `value`, `expectedCloseDate`), contact (`jobTitle`, `department`, `city`, `country`), task (`priority`, `status`), activity (`priority`). Type-checked; emits follow-up events so chained rules can react. |

### Template variables

Any text field (task/activity titles, descriptions, email subject/body/to, notification title/message, tag name, field value) supports `{{variable}}` placeholders:

`firstName`, `lastName`, `name`, `title`, `company`, `companyName`, `dealName`, `ownerName`, `actorName`, `orgName`, `status`, `stage`, `value`, `email`.

Unknown variables render as empty strings. HTML is escaped when plain text is converted for email bodies.

---

## Execution lifecycle

```
mutation (service)
  └─ emitDomainEvent({ organizationId, trigger, entityType, recordId, actorId, meta })
        └─ runAutomationsForEvent(event)
             1. stop if depth > MAX_DEPTH (3)
             2. load active automations for trigger, oldest first
             3. load the record (scoped to organization)
             4. for each automation:
                  • skip if already in chain (loop prevention)
                  • merge record fields + event.meta → matchConditions
                  • time-based triggers: reserve dedupeKey (unique) or skip
                  • run actions sequentially, capturing per-action log
                  • create AutomationExecution (SUCCESS / PARTIAL / FAILED)
                  • increment runCount, update lastRunAt
                  • if any action failed → in-app notification to Administrators/Owners and the rule creator
             5. exceptions are swallowed + logged — the originating mutation never fails
```

### Status semantics

| Status | Meaning |
| --- | --- |
| `SUCCESS` | No action failed (skipped actions count as non-failures, so a run with only successes and skips is `SUCCESS`). |
| `PARTIAL` | Some actions succeeded, at least one failed. |
| `FAILED` | No action succeeded and at least one failed. |

Skipped actions (e.g. `assign_lead` on a deal, status already set, non-taggable record) are logged with `status: "skipped"` and do not make a run fail.

### Loop & cascade protection

1. **Chain tracking** — every event carries `chain: string[]` (automation IDs already executed). A rule that is already in the chain is skipped. This stops A → B → A cycles.
2. **Depth limit** — cascaded events increment `depth`; events beyond `MAX_DEPTH = 3` are dropped. This bounds fan-out across distinct rules.
3. **Time-based dedupe** — unique `AutomationExecution.dedupeKey = "<automationId>:<trigger>:<recordId>:<YYYY-MM-DD>"` with a database unique index; insert conflicts mean the run already happened and is silently skipped.
4. **Optimistic job claiming** — scheduled scans run under the job queue's claim so parallel workers do not duplicate scan work.

### Retries

- Automatic: failures notify the rule creator. Time-based triggers re-attempt naturally on the next relevant event/day (subject to dedupe).
- Manual: **Retry actions** on a non-`SUCCESS` execution (`POST /api/v1/automations/executions/:id/retry`, requires `automation.update`). The engine loads the rule's current actions and the record's current state (actor from the original payload) and creates a **new** execution with `attempt = previous.attempt + 1` and the same payload. The original execution row is preserved for history; the API returns the new execution id (and the UI opens it). `SUCCESS` executions are not retried.
- Job-level retries (`email.send`, etc.) use exponential backoff in `src/lib/jobs.ts` (30s × 2ⁿ up to 1 hour, `maxAttempts` default 3).

---

## Observability & debugging

- **Automation list** shows active state, trigger, conditions count, actions summary, total runs and last run time.
- **Execution log** tab (`/automation?tab=executions`) lists runs filtered by automation and status with status counters.
- **Execution detail** modal shows triggering record (deep link), trigger, actor, payload, per-action log (`Action log`, `Create Task`, `Add Tag`, …), error summary, attempt and duration. Linkable via `/automation?execution=<id>`.
- Creation, edits, toggles, deletions and manual retries are written to the audit log (`module: "automation"`).
- Common failure reasons surface verbatim in the log: SMTP not configured, invalid recipient, inactive/removed assignee, invalid field/value, missing stage.

### Testing

- Unit: `tests/unit/automation.test.ts` — condition matching, operators, logic, template merging, attempt/status helpers.
- Integration: `tests/integration/automation.test.ts` — rule creation, event matching, actions (assign, status, stage, task, notification, tag, update field), cascade/depth/loop/dedupe, retries, permissions.
- E2E: `e2e/automation-team.spec.ts` — builder validation, create/edit, toggle pause/activate, real lead trigger → execution `SUCCESS` with task + tag side effects, execution detail modal, filter tabs, delete, plus team/target/leaderboard flows.

---

## Recipes

| Goal | Trigger | Conditions | Actions |
| --- | --- | --- | --- |
| Route hot inbound leads | `lead.created` | `estimatedBudget > 25000` AND `source = Referral` | `add_tag "Hot prospect"`, `assign_lead`, `create_task "Call {{company}}" due in 1d HIGH`, `notify_manager` |
| Welcome new leads | `lead.created` | — | `send_email` (template "Welcome") with `to = {{email}}`, `create_followup` due in 2d |
| Stage playbook | `deal.stage_changed` | `stageId = <Proposal stage id>` | `create_task "Send proposal to {{company}}" due in 2d`, `send_notification` to `record_owner` |
| Close-date nudge | `deal.close_date_approaching` | `value > 10000` | `notify_manager`, `create_task "Confirm close plan"` |
| Escalate stuck tasks | `task.overdue` | `priority = HIGH` | `send_notification` to `record_owner`, `notify_manager` |
| Win-back on lost deal | `deal.lost` | — | `create_task "Schedule win/loss review"`, `add_tag "Win-back"` |
