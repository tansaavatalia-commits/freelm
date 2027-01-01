#!/usr/bin/env bash
# Statistiche aggregate dal database D1 di produzione (visite e partite). Solo lettura.
# Richiede un token Cloudflare (dietro il proxy della sessione basta il segnaposto).
# Uso: bash scripts/stats.sh [giorni=30]
set -euo pipefail
DAYS="${1:-30}"
ACCOUNT=d947fd9a5c011b243fa919f3eaf28080
DB=ca67f384-ff82-44c7-82a4-cf041e7bb248
TOKEN="${CLOUDFLARE_API_TOKEN:-proxy-injected}"
q() {
  curl -sS -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    "https://api.cloudflare.com/client/v4/accounts/$ACCOUNT/d1/database/$DB/query" \
    --data "$(python3 -c 'import json,sys; print(json.dumps({"sql": sys.argv[1], "params": [sys.argv[2]]}))' "$1" "$DAYS")" |
    python3 -c 'import json,sys; d=json.load(sys.stdin); rows=d["result"][0]["results"] if d.get("success") else d.get("errors"); [print("  ", r) for r in rows] if rows else print("   (nessun dato)")'
}
SINCE="date('now', '-' || ?1 || ' days')"
echo "Visite per provenienza (ultimi $DAYS giorni):"
q "SELECT source, SUM(views) AS visite FROM pageviews_daily WHERE day >= $SINCE GROUP BY source ORDER BY visite DESC"
echo "Pagine più viste:"
q "SELECT path, SUM(views) AS visite FROM pageviews_daily WHERE day >= $SINCE GROUP BY path ORDER BY visite DESC LIMIT 10"
echo "Visite per giorno:"
q "SELECT day, SUM(views) AS visite FROM pageviews_daily WHERE day >= $SINCE GROUP BY day ORDER BY day"
echo "Partite concluse per gioco:"
q "SELECT slug, SUM(completions) AS concluse, SUM(wins) AS vinte FROM events_daily WHERE day >= $SINCE GROUP BY slug ORDER BY concluse DESC"
