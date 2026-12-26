# ANIMENITROX

Piattaforma di streaming anime in italiano, gratis e legale: 230 titoli da guardare subito, più catalogo, calendario, community e strumenti per guadagnare. La cartella è indipendente da `freelm`, il progetto che la ospita.

**Regola di base:** si guardano solo video con licenza registrata o pubblicati dai titolari sui propri canali YouTube, con il player di YouTube. Per tutto il resto c'è il collegamento alle piattaforme ufficiali.

## Provarlo subito

**Senza installare nulla:** apri [questo collegamento](https://codespaces.new/tansaavatalia-commits/freelm/tree/claude/bold-albattani-2gcup2?devcontainer_path=.devcontainer%2Fanimeverse%2Fdevcontainer.json) anche dal telefono, accedi a GitHub e premi "Create codespace". Quando l'editor si è aperto, copia il suo indirizzo e cambia la fine: `NOME.github.dev` diventa `NOME-3000.app.github.dev`. Trovi una pagina di attesa e, dopo qualche minuto, il sito, visibile soltanto a te. Quando hai finito, ferma il codespace da github.com/codespaces.

**Su Debian o Ubuntu:** `bash scripts/prova.sh`.

## Avvio rapido

```bash
npm ci && cp .env.example .env    # compila DATABASE_URL e APP_SECRET
npm run db:setup                  # tabelle, catalogo e video ufficiali
npm run build && npm start        # http://localhost:3000
```

Istruzioni complete e servizi mancanti in [docs/DEPLOY.md](docs/DEPLOY.md).

## Cosa c'è

- **Da guardare:** 287 titoli e 5.300 episodi da 25 canali ufficiali. 245 titoli con sottotitoli in inglese, 171 in italiano (7 doppiati, gli altri sottotitolati), 54 serie intere. Chi non ha un account trova già scelta la versione adatta alla lingua del browser: giapponese con sottotitoli nella sua lingua, altrimenti in inglese. Di molte serie recenti i titolari pubblicano solo i primi episodi: ogni scheda dice quanti sono.
- **Catalogo:** mostra i titoli che si possono guardare; gli altri si trovano cercandoli per nome o con una casella nei filtri. In tutto oltre 4.300 titoli, 3.767 con trama in inglese e 2.959 in italiano, oltre 17.000 episodi schedati, 1.566 titoli con link a piattaforme ufficiali. Ricerca tollerante agli errori, filtri, calendario.
- **Consigli a parole:** "un anime simile a Solo Leveling, almeno 24 episodi". Funziona anche senza AI.
- **Player:** quello di YouTube per i video ufficiali, con ripresa, scelta della versione ed episodio successivo; per i video propri HLS, sottotitoli, velocità, salta sigla, ripresa, episodio successivo, scorciatoie, schermo intero.
- **Account:** liste, preferiti, voti, cronologia, statistiche, esportazione ed eliminazione dei dati.
- **Community:** commenti, recensioni, discussioni, profili, avvisi, visione di gruppo, moderazione.
- **Guide:** 24 testi originali in inglese su `/guides`: da dove iniziare, ordine di visione, liste. Le schede dentro i testi si aggiornano da sole. Si modificano in `src/content/`.
- **Due lingue:** inglese per tutti, italiano per chi ha il browser in italiano o lo sceglie in fondo alla pagina. `npm run i18n` elenca i testi ancora senza traduzione. L'area di amministrazione resta in italiano.
- **Ricavi:** AdSense, sponsor diretti, Premium con Stripe. Tutto spento finché non lo configuri.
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
