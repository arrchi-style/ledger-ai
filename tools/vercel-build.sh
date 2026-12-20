#!/usr/bin/env bash
# Vercel's build step: database migrations first, then the web app and the API function.
set -euo pipefail

# Migrations need a direct connection, not Neon's pooler (DATABASE_URL), so the unpooled URL
# the Neon integration adds. A local `vercel build` has no database: it only builds.
if [[ -n "${DATABASE_URL_UNPOOLED:-}" ]]; then
  DATABASE_URL="$DATABASE_URL_UNPOOLED" npx prisma migrate deploy
  # Idempotent: creates the read-only demo user and its sample data, touches no one else.
  DATABASE_URL="$DATABASE_URL_UNPOOLED" npx prisma db seed
elif [[ "${VERCEL_ENV:-}" == "production" ]]; then
  echo "DATABASE_URL_UNPOOLED is not set: connect the Neon database to Production." >&2
  exit 1
fi

# The build runs on its own here: no Nx Cloud token on Vercel.
NX_NO_CLOUD=true npx nx run-many -t build -p web api
