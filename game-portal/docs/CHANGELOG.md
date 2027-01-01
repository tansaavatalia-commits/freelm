# GAME PORTAL — Changelog

## 2027-01-01 — Conteggio visite e Spider Solitaire
- Visite anonime aggregate (`pageviews_daily`, migrazione 0002): totali giornalieri per pagina e provenienza (search, social, direct, internal, other). Nessun IP, identificativo o cookie; del referrer si usa solo il nome host; i browser automatici non vengono contati.
- Bug trovato dai test: la regola per riconoscere Google accettava `google.com.evil.net`; ristretta ai domini reali.
- Nuovo gioco **Spider Solitaire** (1, 2 o 4 semi; regola classica del mazzo; annulla); 11 test + E2E.
- `scripts/stats.sh`: statistiche di produzione in sola lettura.
- Locale 20/20 E2E; sito pubblico 16/16; 6 giochi online; 12 URL a IndexNow.

## 2026-12-02 — FreeCell e deploy più sicuro
- Nuovo gioco **FreeCell** (celle libere, regola standard sulle sequenze, mosse automatiche sicure, annulla); 9 test + E2E.
- Bug di architettura trovato dagli E2E: i giochi nel sandbox più stretto (origine `null`, come tutti i futuri giochi di terzi) non caricavano i moduli JS. Corretto con `Access-Control-Allow-Origin: *` sui file pubblici dei giochi (nessuna credenziale); test aggiunti.
- Pagine HTML sempre riconvalidate (prima 5 minuti di cache): dopo un deploy nessun utente riceve HTML vecchio con asset inesistenti.
- `scripts/deploy.sh` attende la propagazione e verifica il sito pubblico (riprova una volta, poi segnala il rollback).
- Sito pubblico: 15/15 controlli; 5 giochi online; 11 URL a IndexNow.

## 2026-12-02 — Indicizzazione attiva
- Tolto il noindex (D-026): robots.txt aperto salvo le aree tecniche, sitemap pubblica.
- IndexNow: chiave pubblica `scripts/indexnow-key.txt`, invio automatico dopo il deploy (10 URL, risposta 202).
- Verifica motori di ricerca pronta: `GOOGLE_SITE_VERIFICATION` / `BING_SITE_VERIFICATION` aggiungono il meta tag a tutte le pagine (valori validati).
- Sito pubblico: 14/14 controlli; Lighthouse SEO 100, performance 99–100 (home 100 su 3 misure ripetute).

## 2026-12-02 — Beta pubblica online
- Database D1 `tabluo` creato (WEUR) e migrato sull'account Cloudflare del titolare; `eva-ypp-db` non toccato.
- Pubblicati https://tabluo.tansaavatalia.workers.dev (portale + API) e https://tabluo-play.tansaavatalia.workers.dev (giochi), in modalità noindex.
- Deploy "embedded" (D-024) con `scripts/deploy.sh`; collaudato in locale (16/16) prima del deploy.
- Verifica sul sito vero: 14/14 controlli in sola lettura; Lighthouse: performance 92–100, accessibilità e best practice 100 (SEO 66 per scelta: noindex).

## 2026-12-02 — Strumenti open source, topologia Workers, SEO
- Integrati: axe-core (WCAG 2.2 AA negli E2E), Lighthouse (soglie, report), Biome, secretlint, gitleaks (CI), Dependabot. Vedi `docs/TOOLING.md`.
- Correzioni di accessibilità trovate dagli strumenti: ruoli ARIA errati nelle griglie, pulsanti senza tipo, nomi accessibili delle carte (WCAG 2.5.3), pulsante annidato nel mazzo di Klondike, contatori non letti.
- ADR D-020: Cloudflare Workers con static assets (un Worker portale + API, un Worker statico giochi); gli E2E girano sulla stessa topologia con gli header reali.
- ADR D-021: CSP e SEO generati in build dagli origin reali; deploy bloccato senza indirizzi https.
- SEO: 12 pagine statiche (titolo, canonical, Open Graph, schema.org VideoGame, contenuto senza JS), sitemap, robots.
- Lighthouse mobile: performance 93–100, accessibilità/best practice/SEO 100.
- Limiti ufficiali Cloudflare verificati: CPU 10 ms (non 30), D1 5 M letture e 100 k scritture/giorno.
- Connettore Cloudflare: account collegato rilevato; creazione del database bloccata dai permessi (D-022, attende il tuo sì).

## 2026-11-25 — Klondike Solitaire e guida al lancio
- Nuovo gioco **Klondike Solitaire** (pescata 1 o 3, annulla illimitato, doppio clic verso le fondazioni, completamento automatico); modello carte condiviso `games/sdk/cards.js` per i prossimi solitari.
- 13 test della logica di Klondike, compresa una partita casuale di 2.000 mosse che verifica che non si perdano mai carte.
- E2E: controllo che nessun gioco sbordi dallo schermo del telefono (dentro l'iframe).
- Corretti dopo la revisione visiva: carta del mazzo fuori posizione, settima colonna tagliata su telefono.
- `docs/LAUNCH.md`: i 4 passi (≈ 20 minuti, 0 €) per la beta pubblica; `scripts/screenshots.mjs`.

## 2026-11-19 — FASI 2–6 (parziali), sviluppo locale
- Monorepo pnpm in `game-portal/`: `shared`, `backend` (Hono + D1), `frontend` (React + Vite), `games` (vanilla JS).
- Giochi originali: Mines, Sudoku (soluzione unica), Nonogram (puzzle del giorno).
- Catalogo da Git con regola bloccante delle licenze (D-016); controllo licenze giornaliero in CI.
- API: kill switch, eventi aggregati anonimi, ad server diretto (sponsor → diretta → rete → nessuno), report, audit log.
- Test: 67 unitari + 12 end-to-end in Chromium (`pnpm check`, `pnpm e2e`).
- Bug trovati dai test E2E e corretti: crash di navigazione (effetto React che restituiva la Promise di `scrollTo` nei Chromium recenti) con test di regressione; riquadro di gioco sovradimensionato su desktop; cartella `games/public` scambiata per un gioco.
- Documenti: DEPLOYMENT, OPERATIONS, MIGRATION; screenshot in `docs/screenshots/`.

## 2026-11-19 — Decisioni D-014 e D-015
- D-015 approvata: modello pubblicitario ibrido (diretta → sponsor → rete sull'invenduto, solo con consenso).
- Modello finanziario v2: ~183k visitatori/mese nello scenario intermedio per 3.000 € netti (v1 solo diretta: ~246k); opzione `--no-network`.
- D-014: nome di lavoro **Tabluo** (alternativa Mellodeck); .com liberi via RDAP, nessun acquisto.
- ARCHITECTURE, SECURITY, LEGAL_CHECKLIST aggiornati per CMP/TCF e isolamento degli script di rete.

## 2026-11-19 — FASE 1
- Approvazione utente ("Autorizzo tutto"): push eseguito, decisioni D-001…D-008 approvate.
- Dossier concorrenti v1 (Poki, CrazyGames, Coolmath, Y8, siti di solitario indipendenti) con fonti classificate.
- Modello finanziario v1: conversione Premium ridotta di 3–5 volte in base all'evidenza; ~246k visitatori/mese nello scenario intermedio.
- Checklist legale: età del consenso HR (16), linee guida art. 28 DSA, soglia OSS di 10.000 €.
- Nuove decisioni aperte: D-014 (brand), D-015 (reti pubblicitarie).

## 2026-11-19 — FASE 0
- Audit dell'ambiente e del repository (il repository ospite è `freelm`, non correlato).
- Creata la documentazione di pianificazione in `game-portal/docs/`.
- Aggiunto `scripts/financial_model.py` (modello riproducibile, solo stdlib).
- Corretto il modello: gli sponsor ora dipendono dal traffico (prima lo scenario ambizioso risultava in utile con 0 visitatori).
