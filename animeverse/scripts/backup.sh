#!/usr/bin/env bash
# Copia di sicurezza di database e file caricati: DATABASE_URL=… ./scripts/backup.sh /percorso/backup [giorni da tenere]
set -euo pipefail
dir="${1:?Indica la cartella di destinazione}"; keep="${2:-14}"; ts="$(date -u +%Y%m%dT%H%M%SZ)"; data="${DATA_DIR:-.data}"
umask 077; mkdir -p "$dir"
pg_dump --format=custom --no-owner --file="$dir/db-$ts.dump.part" "$DATABASE_URL"
pg_restore --list "$dir/db-$ts.dump.part" >/dev/null   # il file è leggibile, non solo presente
mv "$dir/db-$ts.dump.part" "$dir/db-$ts.dump"
[ -d "$data/uploads" ] && tar -C "$data" -czf "$dir/uploads-$ts.tar.gz" uploads
find "$dir" -maxdepth 1 \( -name 'db-*.dump' -o -name 'uploads-*.tar.gz' \) -mtime "+$keep" -delete
echo "Backup completato: $dir/db-$ts.dump"
