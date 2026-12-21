#!/usr/bin/env bash
# Accettazione della Fase 1 con curl: crea una carta con 2 foto e la ritrova.
# Uso: API_URL=http://localhost:8787 API_TOKEN=... scripts/acceptance.sh foto1.jpg foto2.jpg
# Attenzione: crea una carta vera nell'inventario a cui punta API_URL.
set -euo pipefail

: "${API_URL:?manca API_URL}" "${API_TOKEN:?manca API_TOKEN}"
[ $# -eq 2 ] || { echo "Servono 2 foto JPEG" >&2; exit 2; }

call() { curl -sS --fail-with-body -H "Authorization: Bearer $API_TOKEN" "$@"; }
# Legge un valore dal JSON in ingresso, es. json 'd.photos.length'
json() { node -e 'const d = JSON.parse(require("fs").readFileSync(0)); console.log(eval(process.argv[1]))' "$1"; }

id=$(call -H 'Content-Type: application/json' "$API_URL/cards" \
  -d '{"name_fr":"Carte de test","language":"fr","condition":"near_mint"}' | json d.id)
echo "Creata $id"

call "$API_URL/cards/$id/photos" -F "photo=@$1" -F "photo=@$2" >/dev/null
card=$(call "$API_URL/cards/$id")
[ "$(json d.photos.length <<<"$card")" = 2 ] || { echo "ERRORE: le foto non sono 2" >&2; exit 1; }

n=0
for file in "$1" "$2"; do
  # Senza token: deve bastare l'URL firmato.
  curl -sS --fail-with-body "$(json "d.photos[$n].url" <<<"$card")" | cmp - "$file"
  n=$((n + 1))
done
echo "OK: $id ha 2 foto, identiche agli originali"
