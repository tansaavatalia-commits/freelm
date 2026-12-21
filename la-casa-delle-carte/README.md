# La Casa delle Carte

Inventario delle carte e annunci per Vinted, Cardmarket e Delcampe.
Progetto autonomo: non dipende dal resto di questo repository e si può spostare in uno suo.

| Fase | Contenuto | Stato |
|---|---|---|
| 1. Backend base | Worker `lcdc-api`, D1, R2, carte, foto, token | codice pronto, accettazione passata in locale |
| 2. Vendite | annunci manuali, `sell`, `removed`, `todo` | da fare |
| 3. Agente Annunci | gateway mia-ia, modello fisso di riserva | da fare |
| 4. App iPhone | `apps/mobile` (Expo) | da fare |

- `packages/shared`: tipi e schemi Zod usati da Worker e app
- `workers/api`: Worker `lcdc-api` (Hono, D1, R2)

## Provare in locale

Serve Node 22.19 o successivo.

```bash
npm install
npm test && npm run typecheck
cp workers/api/.dev.vars.example workers/api/.dev.vars   # poi incolla: openssl rand -hex 32
npm run dev                                              # http://localhost:8787

# in un altro terminale: crea una carta con 2 foto e la ritrova
cd workers/api
API_URL=http://localhost:8787 API_TOKEN=... npm run acceptance -- /percorso/foto1.jpg /percorso/foto2.jpg
```

## Mettere online

R2 va prima attivato una volta dalla dashboard Cloudflare. Poi, da `workers/api`:

```bash
npx wrangler d1 create lcdc                       # copia database_id in wrangler.jsonc
npx wrangler r2 bucket create lcdc-photos         # bucket privato
npx wrangler d1 migrations apply DB --remote
npx wrangler deploy
npx wrangler secret put API_TOKEN                 # almeno 32 caratteri: openssl rand -hex 32
```

Finché `API_TOKEN` manca, l'API rifiuta ogni richiesta.

## API (Fase 1)

Ogni richiesta porta `Authorization: Bearer <token>`. Errori: `{"error":{"code","message"}}`.

| Metodo | Percorso | Note |
|---|---|---|
| GET | `/cards?status=&q=&limit=&offset=` | `{cards, total}`; 100 per pagina, massimo 200; la ricerca ignora maiuscole e accenti |
| POST | `/cards` | obbligatori `language` e `condition`; nasce `draft` |
| GET | `/cards/:id` | con foto, annunci e vendita |
| PATCH | `/cards/:id` | `status` solo `draft`, `available`, `reserved`; bloccato se la carta è venduta |
| POST | `/cards/:id/photos` | multipart, uno o più campi `photo`; JPEG, 10 MB e 10 foto al massimo |
| DELETE | `/photos/:id` | |
| GET | `/photos/:id/file?exp=&sig=` | URL firmato restituito dall'API, senza token, valido 15-30 minuti |

Le foto vanno ridotte a 1600 px dall'app prima dell'invio: il Worker non le ridimensiona.

## Scelte che la specifica non fissava

- Test con `@cloudflare/vitest-plugin`: è il nuovo nome di `vitest-pool-workers`, ora deprecato.
- Gli URL delle foto li firma il Worker con una chiave derivata da `API_TOKEN`: non servono
  chiavi S3 di R2. Cambiare il token invalida anche gli URL già emessi.
- Un indice in più, `idx_photos_card`, rispetto allo schema della specifica.
