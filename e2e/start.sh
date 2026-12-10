#!/usr/bin/env bash
# Starts test services, the API (port 3100) and the built web app (port 4173) for Playwright.
# Stops what it started when it is stopped.
set -euo pipefail
cd "$(dirname "$0")/.."
APP=$PWD
API=${API_DIR:-$APP/../techomato-connect-api}

(cd "$API" && docker compose -f docker-compose.test.yml up -d)
# Our own containers by service name: another project's postgres or redis may be running too.
PG=$(cd "$API" && docker compose -f docker-compose.test.yml ps -q postgres)
RD=$(cd "$API" && docker compose -f docker-compose.test.yml ps -q redis)
until docker exec "$PG" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done
docker exec "$PG" psql -U postgres -c "drop database if exists connect_e2e with (force)" -c "create database connect_e2e" >/dev/null
docker exec "$RD" redis-cli -n 14 flushdb >/dev/null
until curl -s --cacert "$API/test/certs/localhost.pem" imaps://localhost:3993/ --user ana@techomato.com:right-pass >/dev/null; do sleep 1; done
(cd "$API" && bash test/garage-init.sh)

PIDS=()
cleanup() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT INT TERM

(cd "$API" && npm run build >/dev/null)
(cd "$API" && \
  PORT=3100 DATABASE_URL=postgres://postgres:postgres@localhost:54320/connect_e2e REDIS_URL=redis://localhost:56379/14 \
  WEB_ORIGIN=http://localhost:4173 COOKIE_DOMAIN= MAIL_IMAP_HOST=localhost MAIL_IMAP_PORT=3993 \
  ALLOWED_DOMAIN=techomato.com ADMIN_EMAILS=ana@techomato.com TRUST_PROXY=0 \
  S3_ENDPOINT=http://localhost:53900 S3_BUCKET=connect-test S3_REGION=garage \
  S3_ACCESS_KEY=GK0123456789abcdef01234567 S3_SECRET_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef \
  LIVEKIT_URL=ws://localhost:7880 LIVEKIT_API_KEY=devkey LIVEKIT_API_SECRET=secret \
  NODE_EXTRA_CA_CERTS="$API/test/certs/localhost.pem" \
  exec node dist/server.js) >"$APP/e2e/api.log" 2>&1 &
PIDS+=($!)
until curl -fs http://localhost:3100/health >/dev/null; do sleep 1; done

VITE_API_URL=http://localhost:3100 npm run build >/dev/null
node node_modules/vite/bin/vite.js preview --port 4173 --strictPort >"$APP/e2e/preview.log" 2>&1 &
PIDS+=($!)
wait
