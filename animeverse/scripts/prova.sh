#!/usr/bin/env bash
# Prova ANIMENITROX con un comando: database, catalogo, video ufficiali e sito. Debian/Ubuntu o GitHub Codespaces.
#   bash scripts/prova.sh        (si può rilanciare: i dati già presenti restano)
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${PROVA_DB:-animeverse}"; export HOSTNAME=0.0.0.0 PORT="${PORT:-3000}" NEXT_TELEMETRY_DISABLED=1
passo() { printf '\n\033[1;36m▶ %s\033[0m\n' "$1"; }

# Pagina di attesa sulla stessa porta, finché il sito vero non è pronto.
export PROVA_LOG="${PROVA_LOG:-/tmp/animeverse.log}"
node scripts/attesa.mjs & attesa=$!
trap 'printf "\n✖ Preparazione interrotta (riga %s)\n" "$LINENO"' ERR

# A ogni accensione del codespace prende l'ultima versione, se nessuno ha modificato i file. Senza rete si va avanti con quella che c'è.
if [ -n "${CODESPACE_NAME:-}" ] && [ -z "$(git status --porcelain -- . 2>/dev/null)" ] && [ -z "${PROVA_AGGIORNATA:-}" ] && timeout 60 git pull -q --ff-only 2>/dev/null; then kill "$attesa" 2>/dev/null || true; wait "$attesa" 2>/dev/null || true; PROVA_AGGIORNATA=1 exec bash scripts/prova.sh; fi

passo "1/5 Database"
if ! command -v pg_ctlcluster >/dev/null; then sudo apt-get update -qq && sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql >/dev/null; fi
sudo service postgresql start >/dev/null || true
cd /tmp; pronto=; for _ in $(seq 30); do sudo runuser -u postgres -- pg_isready -q && pronto=1 && break; sleep 1; done; cd - >/dev/null; [ -n "$pronto" ]
if [ ! -f .env ]; then
  pass="$(openssl rand -hex 16)"
  sudo runuser -u postgres -- psql -qAt -c "select 1 from pg_roles where rolname='animeverse_owner'" </dev/null | grep -q 1 || sudo runuser -u postgres -- psql -q -c "create role animeverse_owner login createrole" </dev/null
  sudo runuser -u postgres -- psql -q -c "alter role animeverse_owner password '$pass'" </dev/null
  sudo runuser -u postgres -- psql -qAt -c "select 1 from pg_database where datname='$DB'" </dev/null | grep -q 1 || sudo runuser -u postgres -- createdb -O animeverse_owner "$DB"
  umask 077
  printf 'DATABASE_URL=postgres://animeverse_owner:%s@localhost:5432/%s\nAPP_URL=http://localhost:%s\nAPP_SECRET=%s\n' "$pass" "$DB" "$PORT" "$(openssl rand -hex 32)" > .env
fi
# In Codespaces il sito ha un indirizzo privato https, visibile solo a chi ha aperto il codespace.
if [ -n "${CODESPACE_NAME:-}" ]; then export APP_URL="https://$CODESPACE_NAME-$PORT.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"; fi

passo "2/5 Programmi necessari"
[ -d node_modules ] && [ node_modules -nt package-lock.json ] || { npm ci --no-audit --no-fund --loglevel=error; touch node_modules; }
passo "3/5 Catalogo e video ufficiali"
npm run -s db:setup
passo "4/5 Preparazione del sito (la prima volta richiede qualche minuto)"
rev="$(git rev-parse HEAD 2>/dev/null || echo x)$({ git status --porcelain -- . 2>/dev/null || true; } | sha1sum | cut -c1-8)"
[ "$(cat .next/prova-rev 2>/dev/null || true)" = "$rev" ] || { npm run -s build; echo "$rev" > .next/prova-rev; }
passo "5/5 Pronto. Apri ${APP_URL:-http://localhost:$PORT}"
kill "$attesa" 2>/dev/null || true; wait "$attesa" 2>/dev/null || true
exec node scripts/start.mjs
