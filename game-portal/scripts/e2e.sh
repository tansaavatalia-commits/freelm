#!/usr/bin/env bash
# Avvia API (D1 locale), giochi e portale; esegue il test E2E nel browser; ferma tutto.
# Uso: pnpm e2e   (richiede Chromium + Playwright installati sulla macchina)
set -uo pipefail
cd "$(dirname "$0")/.."
LOG="$(mktemp -d)"
groups=()

cleanup() {
  for g in "${groups[@]}"; do kill -TERM -- "-$g" 2>/dev/null || true; done
  sleep 1
  for g in "${groups[@]}"; do kill -KILL -- "-$g" 2>/dev/null || true; done
}
trap cleanup EXIT

# Ogni server in un proprio gruppo di processi (setsid), così la chiusura è completa.
start() { local dir="$1" name="$2"; shift 2; setsid bash -c "cd '$dir' && exec $*" > "$LOG/$name.log" 2>&1 & groups+=($!); }

for port in 8787 5174; do
  if curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$port/"; then echo "Porta $port già occupata: chiudi il processo che la usa." >&2; exit 1; fi
done

TOKEN="$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")"
printf 'ADMIN_TOKEN=%s\n' "$TOKEN" > backend/.dev.vars
export WRANGLER_SEND_METRICS=false
pnpm build > "$LOG/build.log" 2>&1 || { echo "Build fallita: $LOG/build.log" >&2; exit 1; }
(cd backend && npx wrangler d1 migrations apply tabluo --local > "$LOG/migrate.log" 2>&1) || { echo "Migrazione fallita: $LOG/migrate.log" >&2; exit 1; }
# Stessa topologia della produzione: un Worker per portale + API, un Worker statico per i giochi.
# Wrangler applica i _headers generati in build (CSP comprese).
if [ "${EMBED:-0}" = "1" ]; then
  # Modalità "embedded" (file statici dentro i Worker), come nel deploy da questo ambiente.
  node scripts/embed-static.ts --dist frontend/dist --out backend/src/generated/portal-static.ts --not-found spa >> "$LOG/build.log" 2>&1
  node scripts/embed-static.ts --dist games/dist --out backend/src/generated/games-static.ts --not-found 404 >> "$LOG/build.log" 2>&1
  (cd backend && npx wrangler d1 migrations apply tabluo --local -c wrangler.embed.toml >> "$LOG/migrate.log" 2>&1)
  start backend api npx wrangler dev --local --port 8787 --ip 127.0.0.1 --inspector-port 9230 -c wrangler.embed.toml
  start backend games npx wrangler dev --local --port 5174 --ip 127.0.0.1 --inspector-port 9231 -c wrangler.games-embed.toml
else
  start backend api npx wrangler dev --local --port 8787 --ip 127.0.0.1 --inspector-port 9230
  start games games npx wrangler dev --local --port 5174 --ip 127.0.0.1 --inspector-port 9231
fi

for _ in $(seq 1 90); do
  if curl -fs --max-time 2 http://127.0.0.1:8787/api/v1/health >/dev/null && curl -fs --max-time 2 http://127.0.0.1:5174/mines/index.html >/dev/null && curl -fs --max-time 2 http://127.0.0.1:8787/ >/dev/null; then
    ADMIN_TOKEN="$TOKEN" WEB=http://127.0.0.1:8787 node tests/e2e/smoke.mjs
    status=$?
    # Audit Lighthouse opzionale: LIGHTHOUSE=1 pnpm e2e
    if [ $status -eq 0 ] && [ "${LIGHTHOUSE:-0}" = "1" ]; then
      WEB=http://127.0.0.1:8787 node scripts/lighthouse.mjs
      status=$?
    fi
    [ $status -ne 0 ] && echo "Log dei server: $LOG" >&2
    exit $status
  fi
  sleep 0.5
done
echo "Server non pronti entro 45 s; log in $LOG" >&2
exit 1
