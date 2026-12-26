# Installazione, avvio e pubblicazione

## In locale

Servono Node 22 e PostgreSQL 16. Per i video dimostrativi anche ffmpeg e unzip.

```bash
cd animeverse
npm ci
cp .env.example .env         # DATABASE_URL e APP_SECRET (openssl rand -hex 32)
npm run db:setup             # tabelle, catalogo già pronto, 230 titoli da guardare
npm run media:demo           # facoltativo: corti Blender con licenza aperta
npm run build && npm start   # http://localhost:3000
```

`npm run db:import` riscarica il catalogo aggiornato da Wikidata, Wikipedia e TVmaze: richiede tempo e non serve per partire.

Registrati dal sito, poi diventa amministratore: `npm run user:role -- tua@email.it admin`. Il pannello è su `/admin`.

L'utente del database deve poter creare ruoli alla prima migrazione.

## Con Docker

```bash
cp .env.example .env         # APP_SECRET, APP_URL, e aggiungi POSTGRES_PASSWORD=…
docker compose up -d --build
docker compose run --rm tools npm run db:setup
```

`POSTGRES_PASSWORD` finisce dentro un indirizzo: usa solo lettere e numeri. Il sito ascolta su `127.0.0.1:3000`: davanti va un proxy con HTTPS.

## Pubblicare

Basta un piccolo server con Docker, oppure un servizio per contenitori con PostgreSQL gestito. **Nulla è stato pubblicato**: serve la tua autorizzazione.

1. Dominio puntato al server, HTTPS attivo.
2. `.env`: `APP_URL=https://…`, `APP_SECRET` nuovo, `LEGAL_OWNER`, `LEGAL_EMAIL`.
3. `TRUST_PROXY=true` solo se il proxy riscrive `X-Forwarded-For`.
4. Backup giornaliero: `./scripts/backup.sh /percorso/backup 14`. Copialo anche altrove.
5. Attività pianificate con cron:
   - ogni ora `npm run notify`: avvisa chi segue una serie quando esce la puntata
   - ogni giorno `npm run db:import -- --only=schedule`: aggiorna il calendario
   - ogni giorno `npm run db:youtube -- --verifica`: spegne i video che i titolari hanno tolto
   - ogni giorno `npm run maintenance`: pulizia
6. Controllo di salute: `GET /api/stato`.

**Ripristino:** `pg_restore --no-owner -d <database vuoto> db-….dump`, poi estrai `uploads-….tar.gz` in `DATA_DIR`. Se il server è nuovo, applica prima le migrazioni a un altro database: creano il ruolo `animeverse_app`.

**Aggiornamenti:** backup, `git pull`, `npm ci`, `npm run db:migrate`, `npm run build`, riavvio.

**Più copie del sito:** la cache breve è in memoria e i file stanno in `DATA_DIR`. Con più copie serve una cartella condivisa. Una copia basta a lungo.

## Video dai canali ufficiali

L'elenco è in `db/official-videos.json`; `npm run db:youtube` lo applica e si può ripetere. Un singolo video si aggiunge anche da Admin → episodio → Video: incolli il link, e il sito controlla che appartenga al canale ufficiale registrato in Licenze.

- **Regole di YouTube da rispettare:** niente Premium o registrazione per vederli, niente elementi sopra il player, niente blocco della pubblicità, niente download. Il database rifiuta un video YouTube su un episodio Premium.
- **Due scadenze note:** That Time I Got Reincarnated as a Slime il 14 giugno 2028, gli episodi 4–12 di Kill Blue il 9 gennaio 2027. Dopo quella data spariscono da soli.
- **Video che non partono:** Admin → Panoramica mostra quali e in quale Paese.

## Cosa manca, e chi deve darlo

| Cosa | Serve per | Senza |
|---|---|---|
| Dominio, server, autorizzazione | Andare online | Resta in locale |
| `LEGAL_OWNER`, `LEGAL_EMAIL`, revisione legale | Obblighi di legge | Non pubblicare |
| `RESEND_API_KEY`, `EMAIL_FROM` | Recupero password via email | In produzione il recupero è disattivato |
| `ADSENSE_CLIENT`, `ADSENSE_SLOT` ([come fare](GUADAGNI.md#accendere-adsense)) | Pubblicità | Nessun annuncio viene caricato |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PREMIUM` | Premium | La pagina dice che gli abbonamenti non sono aperti |
| `STRIPE_ALLOW_LIVE=true` | Incassi reali | Accetta solo chiavi di prova |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | Risposte con modello | Rispondono le regole |
| `AI_EMBEDDING_MODEL`, poi `npm run db:embed` | Ricerca per significato | Ricerca per parole e filtri |
| Chiavi Mux o Cloudflare Stream | Video su larga scala | HLS dal proprio server |
| Licenze anime | Trasmettere serie commerciali | Solo opere aperte e proprie |
| Accordo AniList, facoltativo | Dati più ricchi | Wikidata, Wikipedia, TVmaze |

Webhook Stripe: indirizzo `https://…/api/stripe`, eventi `customer.subscription.created`, `customer.subscription.updated` e `customer.subscription.deleted`.
