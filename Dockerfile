# syntax=docker/dockerfile:1.7
# Velocity CRM — production image (Next.js 16 + Prisma 6 + PostgreSQL)
#
# The same image runs both processes:
#   - web:    node node_modules/next/dist/bin/next start -p 3000 -H 0.0.0.0   (default CMD)
#   - worker: node --conditions=react-server --import tsx src/worker.ts --loop (compose "worker" service)

FROM node:22-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1
# OpenSSL is required by Prisma's query engine; ca-certificates for SMTP/S3 over TLS.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# ---------------------------------------------------------------------------
# 1. Dependencies (cached unless the lockfile changes)
# ---------------------------------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# ---------------------------------------------------------------------------
# 2. Build: generate Prisma client + compile the Next.js production bundle
# ---------------------------------------------------------------------------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Build-time placeholders — no database or SMTP connection is made during `next build`.
ENV DATABASE_URL="postgresql://postgres:postgres@localhost:5432/velocity_crm?schema=public" \
    APP_SECRET="build-time-placeholder-secret-not-used-at-runtime" \
    APP_URL="http://localhost:3000"
RUN node node_modules/prisma/build/index.js generate \
  && node node_modules/next/dist/bin/next build

# ---------------------------------------------------------------------------
# 3. Runtime image
# ---------------------------------------------------------------------------
FROM base AS runner
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    STORAGE_DRIVER=local \
    STORAGE_LOCAL_DIR=/app/storage/uploads

RUN groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs nextjs

# Application + generated Prisma client (lives inside node_modules/.prisma).
COPY --from=builder --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/.next ./.next
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/prisma ./prisma
COPY --from=builder --chown=nextjs:nodejs /app/src ./src
COPY --from=builder --chown=nextjs:nodejs /app/scripts ./scripts
COPY --from=builder --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nextjs:nodejs /app/tsconfig.json ./tsconfig.json
COPY --from=builder --chown=nextjs:nodejs /app/next.config.ts ./next.config.ts

RUN mkdir -p /app/storage/uploads && chown -R nextjs:nodejs /app/storage
USER nextjs
EXPOSE 3000
VOLUME ["/app/storage/uploads"]

# Apply pending migrations, then start the web server.
CMD ["sh", "-c", "node node_modules/prisma/build/index.js migrate deploy && exec node node_modules/next/dist/bin/next start -p ${PORT:-3000} -H 0.0.0.0"]
