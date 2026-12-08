#!/bin/sh
# Creates .env from .env.example when it does not exist, then fills every empty
# secret with a random value. A secret that already has a value is never touched.
# Needs openssl. Usage: sh scripts/init-env.sh
set -eu

cd "$(dirname "$0")/.."

if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl is required to generate the secrets." >&2
  exit 1
fi

[ -f .env ] || cp .env.example .env

fill() {
  name="$1"
  value="$2"
  if grep -q "^${name}=$" .env; then
    tmp=".env.tmp.$$"
    awk -v name="$name" -v value="$value" 'BEGIN { prefix = name "=" } $0 == prefix { print prefix value; next } { print }' .env > "$tmp"
    mv "$tmp" .env
    echo "generated ${name}"
  fi
}

fill CHATWOOT_SECRET_KEY_BASE "$(openssl rand -hex 64)"
fill CHATWOOT_POSTGRES_PASSWORD "$(openssl rand -hex 24)"
fill CHATWOOT_REDIS_PASSWORD "$(openssl rand -hex 24)"
fill N8N_ENCRYPTION_KEY "$(openssl rand -hex 32)"
fill N8N_POSTGRES_PASSWORD "$(openssl rand -hex 24)"
fill N8N_RUNNERS_AUTH_TOKEN "$(openssl rand -hex 32)"
fill TYPEBOT_POSTGRES_PASSWORD "$(openssl rand -hex 24)"
fill TYPEBOT_ENCRYPTION_SECRET "$(openssl rand -base64 24)"

echo "Done. Edit the hostnames and TYPEBOT_ADMIN_EMAIL in .env, then run: docker compose up -d"
