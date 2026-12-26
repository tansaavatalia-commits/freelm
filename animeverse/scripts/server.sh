#!/usr/bin/env bash
# ANIMENITROX su un server vero (Ubuntu o Debian, 4 GB di memoria). Fa tutto: Docker, HTTPS, database, catalogo, copie di sicurezza, aggiornamenti.
#   installa                       prima installazione (si può rilanciare)
#   aggiorna                       scarica l'ultima versione; se non parte, torna alla precedente
#   admin <email>                  rende amministratore un account già registrato dal sito
#   imposta NOME valore            cambia un'impostazione di .env e riavvia (es. ADSENSE_CLIENT ca-pub-…)
#   stato | backup | ripristina <file.dump> | lavori ora|giorno
set -euo pipefail
REPO="${ANX_REPO:-https://github.com/tansaavatalia-commits/freelm.git}"; RAMO="${ANX_RAMO:-claude/bold-albattani-2gcup2}"
BASE="${ANX_BASE:-/opt/animenitrox}"; APP="$BASE/animeverse"; COPIE="${ANX_COPIE:-/var/backups/animenitrox}"
passo() { printf '\n\033[1;36m▶ %s\033[0m\n' "$1"; }
errore() { printf '\n\033[1;31m✖ %s\033[0m\n' "$1" >&2; exit 1; }
compose() { (cd "$APP" && docker compose "$@"); }
strumenti() { compose run --rm -T tools "$@" </dev/null; }
leggi() { sed -n "s/^$1=//p" "$APP/.env" | tail -1; }
scrivi() { # nome valore: il valore resta alla lettera, anche con caratteri speciali
  local tmp; tmp="$(mktemp "$APP/.env.XXXXXX")"; { grep -v "^$1=" "$APP/.env" || true; } > "$tmp"; printf '%s=%s\n' "$1" "$2" >> "$tmp"; chmod 600 "$tmp"; mv "$tmp" "$APP/.env"; }
chiedi() { # variabile domanda controllo
  local v="${!1:-}"; while ! [[ "$v" =~ $3 ]]; do [ -r /dev/tty ] || errore "Manca $1."; printf '%s ' "$2" > /dev/tty; IFS= read -r v < /dev/tty; done; printf -v "$1" '%s' "$v"; }
sano() { for _ in $(seq "${1:-60}"); do curl -fsS -m 5 http://127.0.0.1:3000/api/stato >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }

installa() {
  passo "1/6 Programmi necessari"
  . /etc/os-release; [[ "${ID:-} ${ID_LIKE:-}" =~ debian|ubuntu ]] || errore "Serve un server Ubuntu o Debian."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq; apt-get install -y -qq git curl openssl ca-certificates cron ufw unattended-upgrades >/dev/null
  command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh >/dev/null
  docker compose version >/dev/null || errore "Manca Docker Compose."
  # La preparazione del sito usa più memoria del sito acceso: 2 GB di riserva su disco evitano che si interrompa.
  if [ "$(awk '/SwapTotal/{print $2}' /proc/meminfo)" -lt 1000000 ] && [ ! -e /swapfile ]; then
    if fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile; then echo '/swapfile none swap sw 0 0' >> /etc/fstab; else rm -f /swapfile; echo "Memoria di riserva non disponibile: continuo."; fi
  fi
  ufw allow OpenSSH >/dev/null 2>&1 || ufw allow 22/tcp >/dev/null || true
  { ufw allow 80/tcp && ufw allow 443 && ufw --force enable; } >/dev/null 2>&1 || echo "Firewall non attivato: controlla dal pannello del server."

  passo "2/6 Codice"
  if [ -d "$BASE/.git" ]; then git -C "$BASE" fetch -q origin "$RAMO" && git -C "$BASE" checkout -q -B sito FETCH_HEAD; else git clone -q --depth 50 --branch "$RAMO" "$REPO" "$BASE" && git -C "$BASE" checkout -q -B sito; fi

  passo "3/6 Impostazioni"
  if [ ! -f "$APP/.env" ]; then
    chiedi DOMINIO "Dominio del sito (es. animenitrox.com):" '^([a-z0-9-]+\.)+[a-z]{2,}$'
    chiedi LEGAL_OWNER "Nome del titolare, indirizzo e partita IVA se c'è (obbligatorio per legge, si vede nel sito):" '^.{5,}$'
    chiedi LEGAL_EMAIL "Email pubblica di contatto:" '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    (umask 077; printf '%s\n' "COMPOSE_PROFILES=online" "DOMINIO=$DOMINIO" "APP_URL=https://$DOMINIO" "APP_SECRET=$(openssl rand -hex 32)" "POSTGRES_PASSWORD=$(openssl rand -hex 24)" "TRUST_PROXY=true" "LEGAL_OWNER=$LEGAL_OWNER" "LEGAL_EMAIL=$LEGAL_EMAIL" > "$APP/.env")
  else echo "Impostazioni già presenti: non le cambio."; fi

  passo "4/6 Preparazione del sito (alcuni minuti)"
  compose --profile tools build -q
  passo "5/6 Catalogo ed episodi"
  compose up -d db; strumenti npm run -s db:setup
  compose up -d --remove-orphans; sano || errore "Il sito non risponde. Dettagli: cd $APP && docker compose logs web"
  passo "6/6 Lavori automatici e copie di sicurezza"
  ln -sf "$APP/scripts/server.sh" /usr/local/bin/animenitrox
  cat > /etc/cron.d/animenitrox <<C
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
17 * * * * root animenitrox lavori ora >> /var/log/animenitrox.log 2>&1
43 3 * * * root animenitrox lavori giorno >> /var/log/animenitrox.log 2>&1
C
  chmod 644 /etc/cron.d/animenitrox
  printf '/var/log/animenitrox.log {\n  weekly\n  rotate 8\n  compress\n  missingok\n}\n' > /etc/logrotate.d/animenitrox
  service cron start >/dev/null 2>&1 || true
  copia
  local d ip; d="$(leggi DOMINIO)"; ip="$(curl -4fsS -m 8 https://api.ipify.org || hostname -I | awk '{print $1}')"
  printf '\n\033[1;32m✔ Il sito è acceso.\033[0m\n'
  if [ "$(getent ahostsv4 "$d" | awk '{print $1; exit}')" = "$ip" ]; then echo "Apri https://$d"; else
    printf 'Ultimo passo, nel pannello del dominio (DNS) crea due record:\n  A   @     %s\n  A   www   %s\nPoi apri https://%s: il lucchetto si attiva da solo, di solito entro un\x27ora.\n' "$ip" "$ip" "$d"; fi
  echo "Dopo esserti registrato sul sito: animenitrox admin tua@email.it"
}

copia() {
  umask 077; mkdir -p "$COPIE"; local t; t="$(date -u +%Y%m%dT%H%M%SZ)"
  compose exec -T db pg_dump -U animeverse_owner -d animeverse --format=custom --no-owner </dev/null > "$COPIE/db-$t.parte"
  compose exec -T db pg_restore --list < "$COPIE/db-$t.parte" >/dev/null || errore "Copia di sicurezza non leggibile."
  mv "$COPIE/db-$t.parte" "$COPIE/db-$t.dump"
  compose exec -T web sh -c 'cd /data && mkdir -p uploads && tar -cz uploads' </dev/null > "$COPIE/uploads-$t.tar.gz"
  find "$COPIE" -maxdepth 1 -type f \( -name 'db-*' -o -name 'uploads-*' \) -mtime +14 -delete
  echo "Copia di sicurezza: $COPIE/db-$t.dump"
}

ripristina() {
  local f; f="$(realpath "${1:?Indica il file .dump}")"; [ -s "$f" ] || errore "File non trovato."
  compose exec -T db pg_restore --list < "$f" >/dev/null || errore "File non leggibile: non tocco nulla."
  copia   # prima di sostituire, si salva lo stato attuale
  compose stop web
  compose exec -T db psql -qU animeverse_owner -d postgres -v ON_ERROR_STOP=1 -c 'drop database if exists animeverse_nuovo' -c 'create database animeverse_nuovo' </dev/null
  compose exec -T db pg_restore -U animeverse_owner --no-owner --exit-on-error -d animeverse_nuovo < "$f" || { compose start web; errore "Ripristino non riuscito: il sito è rimasto com'era."; }
  compose exec -T db psql -qU animeverse_owner -d postgres -v ON_ERROR_STOP=1 -c 'drop database animeverse with (force)' -c 'alter database animeverse_nuovo rename to animeverse' </dev/null
  compose up -d; sano || errore "Il sito non risponde."; echo "Ripristinato da $f"
}

aggiorna() {
  local prima; prima="$(git -C "$BASE" rev-parse HEAD)"
  git -C "$BASE" fetch -q origin "$RAMO"; [ "$(git -C "$BASE" rev-parse FETCH_HEAD)" != "$prima" ] || { echo "Hai già l'ultima versione."; return; }
  copia; git -C "$BASE" checkout -q -B sito FETCH_HEAD
  if compose --profile tools build -q && strumenti npm run -s db:setup && compose up -d --remove-orphans && sano; then docker image prune -f >/dev/null; echo "Aggiornato."; else
    echo "La nuova versione non parte: torno alla precedente."; git -C "$BASE" checkout -q -B sito "$prima"; compose --profile tools build -q; compose up -d --remove-orphans; sano; errore "Aggiornamento annullato: il sito gira con la versione di prima."; fi
}

[ "$(id -u)" = 0 ] || errore "Esegui come amministratore: sudo $0 $*"
cmd="${1:-installa}"; [ $# -eq 0 ] || shift
[ "$cmd" = installa ] || [ -f "$APP/.env" ] || errore "Prima serve l'installazione."
case "$cmd" in
  installa) installa ;;
  aggiorna) aggiorna ;;
  admin) strumenti npm run -s user:role -- "${1:?Indica la tua email}" admin ;;
  imposta) [[ "${1:-}" =~ ^[A-Z][A-Z0-9_]+$ ]] || errore "Uso: animenitrox imposta NOME valore"; scrivi "$1" "${2:-}"; compose up -d; sano || errore "Il sito non risponde: controlla il valore."; echo "Fatto: $1 aggiornato." ;;
  backup) copia ;;
  ripristina) ripristina "$@" ;;
  stato) compose ps; curl -fsS http://127.0.0.1:3000/api/stato; echo; df -h / | tail -1; ls -1t "$COPIE" 2>/dev/null | head -2 ;;
  lavori) exec 9> /run/animenitrox.lock; flock -w 1800 9; date
    if [ "${1:-}" = giorno ]; then for l in "npm run -s db:youtube -- --verifica" "npm run -s db:import -- --only=schedule" "npm run -s maintenance"; do strumenti $l || echo "Non riuscito: $l"; done; copia; else strumenti npm run -s notify; fi ;;
  *) errore "Comando sconosciuto: $cmd" ;;
esac
