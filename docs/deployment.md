# Deployment Guide

Velocity CRM is a standard Next.js 16 Node.js application backed by PostgreSQL 17 plus an optional background worker. It runs anywhere Node 22 runs: Docker Compose, a VM, Fly.io/Render/Railway, Azure App Service, AWS ECS, or a Vercel-style platform with an external PostgreSQL and scheduled tick.

---

## 1. Production checklist

| Item | Requirement |
| --- | --- |
| Node.js | 22 LTS (24+ also works). |
| PostgreSQL | 14+ (17 recommended). Connection string in `DATABASE_URL`. |
| `APP_SECRET` | Random 64-char hex string. Encrypts stored SMTP passwords. Keep stable across deploys. |
| `APP_URL` | Exact public origin, e.g. `https://crm.example.com`. HTTPS enables `Secure` cookies and is required for reliable same-origin checks. |
| Migrations | `prisma migrate deploy` before starting a new release (`npm run db:migrate` or automatically in the Docker image). |
| Worker / scheduler | Run the worker process **or** schedule `POST /api/v1/jobs/tick` every minute with `x-cron-secret: $CRON_SECRET`. |
| SMTP | Configure per organization in **Settings → Email & SMTP** (recommended), or set `SMTP_*` environment variables as workspace fallback. Until configured, sending is disabled and clearly shown as not configured. |
| Attachments | Mount persistent storage for `STORAGE_LOCAL_DIR` **or** set `STORAGE_DRIVER=s3` + `S3_*`. |
| Dev links | Ensure `ALLOW_DEV_EMAIL_LINKS` is **unset/false** in production. |
| Backups | Automated PostgreSQL backups + object storage versioning (if S3). |
| TLS | Terminate HTTPS at your load balancer / reverse proxy; forward `X-Forwarded-Proto` and `Host`. |
| Seed | Optional — do **not** seed demo accounts on a public production instance, or change their passwords immediately. |

---

## 2. Environment variables

See the [README environment table](../README.md#environment-variables) for the full list. Minimal production set:

```dotenv
DATABASE_URL="postgresql://velocity:STRONG_PASS@db-host:5432/velocity_crm?schema=public&sslmode=require"
APP_SECRET="<64 hex chars>"
APP_URL="https://crm.example.com"
NODE_ENV="production"
CRON_SECRET="<32+ random chars>"
STORAGE_DRIVER="s3"
S3_ENDPOINT="https://s3.eu-west-1.amazonaws.com"
S3_REGION="eu-west-1"
S3_BUCKET="velocity-crm-uploads"
S3_ACCESS_KEY_ID="…"
S3_SECRET_ACCESS_KEY="…"
SMTP_HOST="smtp.your-provider.com"
SMTP_PORT="587"
SMTP_SECURE="false"
SMTP_USER="apikey"
SMTP_PASS="…"
SMTP_FROM="Velocity CRM <no-reply@crm.example.com>"
```

Notes:

- Managed PostgreSQL providers often require `?sslmode=require` (or `sslmode=verify-full` with a CA). Keep `?schema=public`.
- `APP_SECRET` rotation invalidates encrypted SMTP passwords — re-enter them in Settings after rotating.
- S3 path-style addressing is used, so MinIO, Cloudflare R2 and AWS S3 all work. For R2 set `S3_REGION=auto` and the account endpoint `https://<account>.r2.cloudflarestorage.com`. The bucket must exist; create it beforehand.
- `SMTP_SECURE=true` for implicit TLS (port 465), `false` for STARTTLS (port 587).

---

## 3. Option A — Docker Compose (single host)

```bash
cp .env.example .env
# edit APP_SECRET, APP_URL, SMTP/S3 as needed
docker compose up -d --build
docker compose exec app node --conditions=react-server --import tsx prisma/seed.ts   # optional demo data
docker compose logs -f app worker
```

- **Services:** `db` (PostgreSQL 17 + `pgdata` volume, `pg_isready` health check), `app` (runs migrations then `next start` on `:3000`, `/api/health` health check, `uploads` volume), `worker` (`src/worker.ts --loop`).
- **Reverse proxy:** put Caddy/NGINX/Traefik in front for TLS. The app reads `APP_URL` for links and cookie security; forward `Host` and `X-Forwarded-Proto`.
- **Persistence:** `pgdata` and `uploads` are named volumes; back them up (`docker run --rm -v … pg_dump` / volume snapshots).
- **Upgrades:** `git pull && docker compose build && docker compose up -d`. Migrations run on container start; the old image keeps serving until the new one is healthy.
- **Scaling:** you can scale `app` (`docker compose up -d --scale app=3`) behind a reverse proxy. Run exactly **one or more** `worker` replicas — job claiming is optimistic (`updateMany` on status), so concurrent workers are safe; time-based automation runs are protected by the unique dedupe key.

### Image details

- Multi-stage `Dockerfile` on `node:22-bookworm-slim` with OpenSSL + CA certificates.
- Builder: `npm ci` → `prisma generate` → `next build` (with placeholder `DATABASE_URL`/`APP_SECRET`; no DB/SMTP connection at build time).
- Runtime: non-root `nextjs` user, production `node_modules` (including Prisma CLI, `tsx` for the worker and seed), `.next`, `public`, `prisma`, `src`, `scripts`, config.
- Default command: `node node_modules/prisma/build/index.js migrate deploy && exec node node_modules/next/dist/bin/next start -p ${PORT:-3000} -H 0.0.0.0` (migrations run, then the Next.js server replaces the shell process).
- Health probe: `GET /api/health` → `200 { "status": "ok", "database": "up", … }` or `503` when PostgreSQL is unreachable.

---

## 4. Option B — Platform / VM without Docker

```bash
# On the server (Node 22):
npm ci --include=dev             # dev deps are needed for the build
npm run db:migrate               # apply migrations (needs DATABASE_URL)
npm run build
NODE_ENV=production npm run start                       # web on :3000

# Separate process / service:
node --conditions=react-server --import tsx src/worker.ts --loop
```

- Use a process manager (systemd, PM2, supervisord) or your platform's process model. Example systemd unit for the worker:

```ini
[Unit]
Description=Velocity CRM worker
After=network.target

[Service]
WorkingDirectory=/srv/velocity-crm
EnvironmentFile=/srv/velocity-crm/.env
ExecStart=/usr/bin/node --conditions=react-server --import tsx src/worker.ts --loop
Restart=always
RestartSec=5
User=velocity

[Install]
WantedBy=multi-user.target
```

- Ensure `.next/static` is served by Next (it is, when using `next start`) and that `storage/uploads` (local driver) is on a persistent disk.
- **Serverless platforms** (e.g. Vercel): deploy the Next.js app with an external PostgreSQL (Neon, Supabase, RDS, …), use S3 for attachments and leave `STORAGE_DRIVER=s3`. Serverless functions cannot keep the worker loop alive — schedule `POST https://<app>/api/v1/jobs/tick` every 1–5 minutes with `x-cron-secret: $CRON_SECRET` (Vercel Cron, Cloud Scheduler, GitHub Actions, EasyCron, …). Verify the platform forwards `Origin`/`Host` correctly for same-origin checks; `APP_URL` must match the canonical domain.

### Cron option (no worker)

```bash
curl -fsS -X POST https://crm.example.com/api/v1/jobs/tick \
  -H "x-cron-secret: $CRON_SECRET"
```

Returns a JSON summary: `{ at, enqueued, jobs: { processed, succeeded, failed }, scans: { … } }`. A signed-in administrator can also trigger it manually from the app (`settings.update` permission).

---

## 5. Email (SMTP) in production

- **Per-organization SMTP (recommended for multi-tenant SaaS):** each workspace configures its own server in **Settings → Email & SMTP** and runs the connection test. Passwords are encrypted with AES-256-GCM (`APP_SECRET`) and never returned by the API (`passwordSet: true` only).
- **Environment fallback:** `SMTP_*` variables configure the transport used for system emails (registration verification, password reset, invitations) and for organizations that have not saved their own SMTP config.
- **Nothing is ever faked.** If no transport resolves, `POST /emails/send` returns an error, tracked emails are stored as `FAILED` with the reason, and the compose UI disables **Send** with a visible banner. `SENT` is only recorded after the SMTP server accepts the message (provider `messageId` captured).
- Use a transactional provider with SPF/DKIM/DMARC configured for your sending domain. Rate limits exist per user/IP on send, register, login, reset and 2FA endpoints.

---

## 6. Database operations

| Task | Command |
| --- | --- |
| Apply migrations | `npm run db:migrate` (`prisma migrate deploy`). |
| Generate client after schema change | `npm run db:generate`. |
| Seed demo workspaces (destructive for `velocity-demo` and `lumen-labs` only) | `npm run db:seed`. |
| Fresh local reset | `npm run db:reset`. |

- **Backups:** use your provider's automated snapshots + PITR. For a manual logical backup: `pg_dump "$DATABASE_URL" --format=custom --file=velocity-$(date +%F).dump`; restore with `pg_restore --clean --if-exists --dbname "$DATABASE_URL" velocity-….dump`.
- **Migrations on deploy:** the Docker image applies pending migrations on start. In multi-replica setups, run `prisma migrate deploy` once as a release job before rolling the new image, or rely on Prisma's advisory locking (safe but noisier).
- **Fresh install:** generates the full schema in two migrations; the first registered user creates an organization, roles (8 system roles), permission set and default pipeline via `org-setup.ts` — seeding is **not** required to use the app.
- **Backups include:** all business data, audit logs, encrypted SMTP passwords (requires the same `APP_SECRET`), user preferences. Uploaded files live outside the DB (local volume or S3).
- **Connection pooling:** with serverless or many app replicas add PgBouncer / provider pooling (transaction mode) and append `?pgbouncer=true&connection_limit=1` if using Prisma with a pooler.

---

## 7. Observability & health

- `GET /api/health` — DB-backed liveness/readiness (no auth, no sensitive data, `Cache-Control: no-store`).
- `src/worker.ts` logs one JSON line per tick (`level`, `scope: "worker"`, `at`, `enqueued`, `processed`, `succeeded`, `failed`, `scans`).
- Automation dispatch failures log structured JSON (`scope: "automation-dispatch"`) and are persisted in `AutomationExecution.error` plus in-app notifications.
- Email delivery failures are stored on the `Email` row and visible in **Communications → Email history**.
- Recommended alerts: `/api/health` non-200, worker tick missing for > 5 minutes, growing `Job` rows with `status = 'FAILED'`, `AutomationExecution` failures spike, PostgreSQL disk/connections.
- Every privileged or record-changing operation is recorded in **Settings → Audit log** with actor, IP, user agent and before/after diff.

---

## 8. Upgrades & rollback

1. Back up the database (`pg_dump` or snapshot).
2. Deploy the new build; migrations run via `prisma migrate deploy` (Docker start command or release step). Migrations are additive/forward-only.
3. Roll back the application image if needed — if a migration was destructive you must restore the backup; keep migrations backwards-compatible for at least one release.
4. Clear stale sessions if required: `UPDATE "Session" SET "revokedAt" = NOW() WHERE "revokedAt" IS NULL;` (users sign in again).

---

## 9. Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| `Can't reach database server` in production | Wrong `DATABASE_URL`, missing `sslmode=require`, DB firewall/security group, or DB still starting. Check `GET /api/health` and container logs. |
| `APP_SECRET environment variable must be set` | Set `APP_SECRET` (≥ 16 chars) in the runtime environment (not only at build). |
| Login succeeds but every request is `401` | Cookie not sent: site served over HTTP with `APP_URL=https://…` (Secure cookie), or different hostname than `APP_URL`. Align `APP_URL` with the public origin. |
| Mutations fail with 403 "cross-origin" | Reverse proxy strips `Origin`/`Host`, or `APP_URL` differs from the browser origin. Forward `Host` and `X-Forwarded-Proto`; use the canonical domain. |
| Emails show `FAILED — SMTP is not configured` | Configure SMTP in Settings → Email & SMTP or set `SMTP_*`; run the connection test. |
| Emails stay `QUEUED` | No worker / cron is processing `email.send` jobs. Start `worker` or schedule `/api/v1/jobs/tick`. |
| Attachments upload fails on Docker | `uploads` volume missing/unwritable, or `STORAGE_DRIVER=s3` without `S3_*`. |
| Time-based automations never run | Worker/cron not running. Check `Job` and `AutomationExecution` tables. |
| Build fails with missing Prisma client | Run `prisma generate` before `next build` (the Dockerfile does). |
| Worker exits immediately | Run from the project root so `tsconfig.json` path alias `@/*` resolves and `src/` exists (the image includes both). |

### Local development database (embedded PostgreSQL)

`npm run db:start` launches PostgreSQL 17 from `embedded-postgres` on `127.0.0.1:54329` with data under your OS temp directory (`os.tmpdir()/velocity-crm-pgdata`). `scripts/db.mjs` waits until the server accepts queries before returning. If the process was killed uncleanly, the first start may take ~30–40 seconds for crash recovery. `npm run db:status` reports state; `npm run db:stop` shuts down cleanly. Production never uses this script.
