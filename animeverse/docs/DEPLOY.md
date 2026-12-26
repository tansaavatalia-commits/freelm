# Installazione, avvio e pubblicazione

## In locale

Servono Node 22 e PostgreSQL 16. Per i video dimostrativi anche ffmpeg e unzip.

```bash
cd animeverse
npm ci
cp .env.example .env         # DATABASE_URL e APP_SECRET (openssl rand -hex 32)
npm run db:setup             # tabelle, catalogo già pronto, 273 titoli da guardare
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

Serve un server Ubuntu o Debian con 4 GB di memoria (Hostinger KVM 1 basta) e il dominio. **Nulla è stato pubblicato.**

1. Apri il terminale del server dal pannello Hostinger e incolla:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/tansaavatalia-commits/freelm/claude/bold-albattani-2gcup2/animeverse/scripts/server.sh -o server.sh && sudo bash server.sh
   ```

2. Rispondi a tre domande: dominio, titolare, email di contatto.
3. Nel pannello del dominio crea i due record DNS che lo script ti mostra alla fine.
4. Registrati sul sito, poi sul server: `animenitrox admin tua@email.it`.

Lo script installa Docker, firewall, HTTPS, database, catalogo e video. Ogni notte controlla i video tolti dai titolari, aggiorna il calendario e fa una copia di sicurezza (14 giorni). Ogni ora manda gli avvisi.

| Comando sul server | Cosa fa |
|---|---|
| `animenitrox stato` | Dice se è tutto acceso |
| `animenitrox aggiorna` | Installa l'ultima versione; se non parte, torna da solo a quella di prima |
| `animenitrox imposta ADSENSE_CLIENT ca-pub-…` | Cambia un'impostazione e riavvia |
| `animenitrox backup` | Copia di sicurezza subito, in `/var/backups/animenitrox` |
| `animenitrox ripristina <file.dump>` | Torna a una copia. Prima salva lo stato attuale. Riguarda il database, non le immagini caricate |

Le copie stanno sullo stesso server: ogni tanto scaricane una. Controllo di salute: `GET /api/stato`.

**Senza lo script:** `docker compose up -d --build`, un proxy con HTTPS davanti a `127.0.0.1:3000`, `TRUST_PROXY=true` solo se il proxy riscrive `X-Forwarded-For`, e i lavori pianificati elencati in `scripts/server.sh`.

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
