#!/usr/bin/env bash
# Deploy di Tabluo su Cloudflare Workers (modalità "embedded": file statici dentro i Worker).
# Richiede: CLOUDFLARE_API_TOKEN (dietro il proxy della sessione basta un segnaposto).
# Uso: SITE_URL=https://... GAMES_ORIGIN=https://... [NOINDEX=1] bash scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${SITE_URL:?SITE_URL mancante}" "${GAMES_ORIGIN:?GAMES_ORIGIN mancante}"
export DEPLOY=1 WRANGLER_SEND_METRICS=false CLOUDFLARE_API_TOKEN="${CLOUDFLARE_API_TOKEN:-proxy-injected}"

echo "1/6 Controlli (lint, segreti, test) con la configurazione di sviluppo"
env -u DEPLOY -u SITE_URL -u GAMES_ORIGIN -u NOINDEX pnpm lint >/dev/null
env -u DEPLOY -u SITE_URL -u GAMES_ORIGIN -u NOINDEX pnpm test >/dev/null || { echo "Test falliti: deploy annullato" >&2; exit 1; }
echo "2/6 Build di produzione per $SITE_URL"; pnpm build >/dev/null
echo "3/6 Incorporo i file statici"
node scripts/embed-static.ts --dist frontend/dist --out backend/src/generated/portal-static.ts --not-found spa
node scripts/embed-static.ts --dist games/dist --out backend/src/generated/games-static.ts --not-found 404
(cd backend && npx tsc --noEmit -p tsconfig.embed.json)
echo "4/6 Migrazioni del database (remoto)"; (cd backend && npx wrangler d1 migrations apply tabluo --remote -c wrangler.embed.toml)
echo "5/6 Deploy giochi"; (cd backend && npx wrangler deploy -c wrangler.games-embed.toml)
echo "6/6 Deploy portale + API"; (cd backend && npx wrangler deploy -c wrangler.embed.toml)
if [ "${NOINDEX:-0}" != "1" ]; then
  echo "7/7 Segnalo le pagine ai motori IndexNow (Bing, Yandex, ...)"
  node scripts/indexnow.ts || echo "IndexNow non riuscito (non blocca il deploy)" >&2
fi
echo "8/8 Verifica del sito pubblico (attendo la propagazione sulla rete Cloudflare)"
sleep 20
verify() { WEB="$SITE_URL" GAMES_ORIGIN="$GAMES_ORIGIN" READONLY=1 node tests/e2e/smoke.mjs | tail -1; }
if ! verify; then echo "Riprovo tra 40 secondi..."; sleep 40; verify || { echo "VERIFICA FALLITA sul sito pubblico: valutare 'wrangler rollback'" >&2; exit 1; }; fi
echo "Fatto: $SITE_URL"
