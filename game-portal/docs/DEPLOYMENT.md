# Tabluo — Deployment

> **Nessun deploy è stato eseguito.** Tutto gira solo in locale. La pubblicazione richiede
> l'autorizzazione esplicita del titolare (gate G4, FASE 11): account Cloudflare, dominio,
> soggetto fiscale.

## Sviluppo locale (gratuito, senza account)

Requisiti: Node ≥ 22.18, pnpm 10.

```bash
pnpm install
cp backend/.dev.vars.example backend/.dev.vars    # poi metti un ADMIN_TOKEN casuale di 32+ caratteri
(cd backend && npx wrangler d1 migrations apply tabluo --local)
pnpm dev          # portale :5173 · giochi :5174 · API :8787 (D1 locale in backend/.wrangler)
pnpm e2e          # build + portale e API su :8787 (Worker) + giochi su :5174 (Worker) + test nel browser
```

| Comando | Cosa fa |
|---|---|
| `pnpm check` | lint (Biome) + segreti (secretlint) + tipi + test unitari + build |
| `LIGHTHOUSE=1 pnpm e2e` | E2E + audit Lighthouse con soglie (`CHROME_PATH` = Chromium locale) |
| `pnpm e2e` | avvia API, giochi e portale ed esegue il test nel browser (Chromium + Playwright) |
| `pnpm catalog` | rigenera il catalogo; **fallisce** se un gioco non ha una licenza valida |
| `python3 scripts/financial_model.py [--no-network]` | modello economico |

## Deploy attuale (beta pubblica, 2026-12-02)

| Componente | URL |
|---|---|
| Portale + API | https://tabluo.tansaavatalia.workers.dev |
| Giochi | https://tabluo-play.tansaavatalia.workers.dev |

Ripetere il deploy da una sessione con il token Cloudflare salvato:
```bash
SITE_URL=https://tabluo.tansaavatalia.workers.dev GAMES_ORIGIN=https://tabluo-play.tansaavatalia.workers.dev \
  GOOGLE_SITE_VERIFICATION=<codice> bash scripts/deploy.sh   # indicizzato; il codice è facoltativo
WEB=https://tabluo.tansaavatalia.workers.dev GAMES_ORIGIN=https://tabluo-play.tansaavatalia.workers.dev READONLY=1 node tests/e2e/smoke.mjs
```
L'area di amministrazione è **chiusa** in produzione (nessun `ADMIN_TOKEN` impostato): si apre solo con `wrangler secret put ADMIN_TOKEN` quando servirà.

## Topologia di produzione (Cloudflare Workers, piano gratuito) — ADR D-020

| Componente | Worker | Origin | Contenuto |
|---|---|---|---|
| Portale + API | `tabluo-api` (`backend/wrangler.toml`) | `https://<dominio>` | file statici di `frontend/dist` (gratuiti, senza invocare il Worker) + Worker solo per `/api/*`, `/admin-api/*`, `/r/*` |
| Giochi | `tabluo-play` (`games/wrangler.toml`) | `https://play.<dominio>` | solo file statici, nessuno script |

Limiti del piano gratuito (documentazione ufficiale Cloudflare, 2026-12-02): Worker 100.000
richieste/giorno e **10 ms di CPU** per richiesta; D1 5 milioni di righe lette e 100.000
scritte al giorno, 5 GB di spazio; oltre i limiti D1 risponde con errori fino alle 00:00 UTC
(nessun addebito automatico).

## Checklist del primo deploy (solo dopo l'autorizzazione)
1. API token Cloudflare (modello "Edit Cloudflare Workers" + D1 Edit), inserito nel modulo sicuro della sessione.
2. `wrangler d1 create tabluo` → sostituire `database_id` in `backend/wrangler.toml`.
3. `wrangler d1 migrations apply tabluo --remote`.
4. `wrangler secret put ADMIN_TOKEN` (≥ 32 caratteri casuali, in un password manager).
5. Build con gli indirizzi reali (la build si ferma se mancano o non sono https):
   `DEPLOY=1 SITE_URL=https://<dominio> GAMES_ORIGIN=https://play.<dominio> pnpm build`
   (beta privata: aggiungere `NOINDEX=1`).
6. `cd games && wrangler deploy` poi `cd backend && wrangler deploy`.
7. Senza dominio si possono usare gli indirizzi gratuiti `*.workers.dev` come SITE_URL/GAMES_ORIGIN.
8. Verifica: `WEB=https://<dominio> node tests/e2e/smoke.mjs` e `node scripts/lighthouse.mjs` contro il sito vero.

## Rollback
Workers conserva le versioni di ogni deploy: `wrangler rollback` (o dalla dashboard) per portale, API e giochi.
Database: export giornaliero (vedi OPERATIONS.md) e migrazioni solo additive.
