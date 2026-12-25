# ANIMEVERSE

Piattaforma anime in italiano: catalogo, calendario, streaming autorizzato, community e strumenti per guadagnare. Il nome è provvisorio. La cartella è indipendente da `freelm`, il progetto che la ospita.

**Regola di base:** si trasmettono solo video con una licenza registrata. Per tutto il resto c'è il collegamento alle piattaforme ufficiali.

## Avvio rapido

```bash
npm ci && cp .env.example .env    # compila DATABASE_URL e APP_SECRET
npm run db:migrate && npm run db:seed && npm run db:import && npm run media:demo
npm run build && npm start        # http://localhost:3000
```

Istruzioni complete e servizi mancanti in [docs/DEPLOY.md](docs/DEPLOY.md).

## Cosa c'è

- **Catalogo:** 4.377 titoli, 2.969 con trama, 16.448 episodi, 1.566 titoli con link a piattaforme ufficiali. Ricerca tollerante agli errori, filtri, calendario.
- **Consigli a parole:** "un anime simile a Solo Leveling, almeno 24 episodi". Funziona anche senza AI.
- **Player:** HLS, sottotitoli, velocità, salta sigla, ripresa, episodio successivo, scorciatoie, schermo intero.
- **Account:** liste, preferiti, voti, cronologia, statistiche, esportazione ed eliminazione dei dati.
- **Community:** commenti, recensioni, discussioni, profili, avvisi, visione di gruppo, moderazione.
- **Ricavi:** link affiliati, sponsor, Premium con Stripe (spento finché non lo configuri).
- **Control Center:** catalogo, licenze, homepage, utenti, moderazione, copyright, ricavi, AI, registro.
- **App installabile** su telefono e computer.

## Documenti

| File | Contenuto |
|---|---|
| [GUADAGNI.md](docs/GUADAGNI.md) | Come guadagnare, in ordine e con numeri onesti |
| [DEPLOY.md](docs/DEPLOY.md) | Installazione, pubblicazione, credenziali e licenze mancanti |
| [ARCHITETTURA.md](docs/ARCHITETTURA.md) | Struttura, database, API, sicurezza, fonti |
| [VERIFICHE.md](docs/VERIFICHE.md) | Test eseguiti e cosa non è stato provato |
| [COMPETITOR_ANALYSIS.md](docs/COMPETITOR_ANALYSIS.md) | Crunchyroll e AnimeUnity |

## Test

```bash
npm run typecheck && npm test                    # serve PostgreSQL: usa un database *_test
npm run build && npm run test:e2e                # browser: usa un database *_e2e
```

I test ricreano da zero il loro database e si rifiutano di toccarne altri.
