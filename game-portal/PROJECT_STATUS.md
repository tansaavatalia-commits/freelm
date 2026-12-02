# Tabluo (GAME PORTAL) — Stato del progetto

**Aggiornato:** 2026-12-02
**Fase attuale:** FASE 11 — beta pubblica online dal 2026-12-02 (noindex). FASI 0–3 completate, 4–6 avanzate.
**Online:** https://tabluo.tansaavatalia.workers.dev — **Spesa: 0 €.** Nessun contatto esterno, nessuna pubblicità.

## Attività completate
- FASE 0–1: audit, piano A–J, ricerca di mercato, modello finanziario v2 (ibrido).
- Decisioni: D-001…D-019 (vedi `docs/DECISIONS.md`); nome di lavoro **Tabluo**.
- FASE 2: architettura, schema D1, protocollo `tabluo/1`, design system v0 (chiaro/scuro), ADR.
- FASE 3: monorepo pnpm, TypeScript strict, test, build, CI pronta per il repo dedicato.
- FASE 4 (parziale): portale con home, categorie, ricerca, pagina gioco, correlati, preferiti e cronologia locali, pagine info (bozze legali), mobile-first.
- FASE 5 (parziale): API Hono + D1 — kill switch, eventi anonimi aggregati, ad server diretto, admin API con audit log.
- FASE 6 (parziale): player sandbox su origin separato, SDK giochi, 4 giochi originali (Klondike Solitaire, Mines, Sudoku, Nonogram con puzzle del giorno).

## Test (eseguiti davvero, 2026-12-02)
| Suite | Risultato |
|---|---|
| `shared` (manifest, licenze, protocollo) | 12/12 ✅ |
| `games` (logica dei 5 giochi) | 39/39 ✅ |
| `backend` (API su SQLite reale con la migrazione di produzione) | 16/16 ✅ |
| `frontend` (isolamento player, ricerca, storage, pagine, navigazione) | 16/16 ✅ |
| script catalogo + configurazione di build | 12/12 ✅ |
| **E2E in Chromium** (`pnpm e2e`: stessa topologia Workers della produzione, desktop e telefono, CSP reali) | 16/16 ✅ |
| Accessibilità axe-core WCAG 2.2 AA (portale + 4 giochi) | 0 violazioni gravi ✅ |
| Lighthouse mobile (4 pagine) | performance 93–100, accessibilità/best practice/SEO 100 ✅ |
| Biome (analisi codice) + secretlint (segreti) | 0 errori ✅ |
| Controllo tipi tutti i pacchetti + build | ✅ |
| Test falliti | nessuno |

## Errori trovati e corretti
- Crash di navigazione nei Chromium recenti (effetto React che restituiva la Promise di `scrollTo`): corretto, con test di regressione che fallisce sul vecchio codice.
- Riquadro di gioco sovradimensionato su desktop: corretto (proporzioni del gioco).
- Script E2E: server residui e `curl` senza timeout: corretto (gruppi di processi, timeout).
- `games/public` scambiata per un gioco: corretta (la regola bloccante ha fermato la build come previsto).

## Bloccate
- **D-001 repository dedicato:** in attesa che il titolare crei `game-portal` (privato, vuoto). Istruzioni: `docs/MIGRATION.md`.

## Decisioni richieste
- **D-022:** posso creare il database D1 `tabluo` sull'account Cloudflare collegato? (gratuito; bloccato dai permessi finché non dici sì)
- **Dominio `tabluo.com`** (~10–15 €/anno, D-010): libero il 2026-11-19, non acquistato.
- **D-019:** riconferma delle licenze dei giochi interni prima della pubblicazione.

## Limiti noti (non errori, lavoro futuro)
- Admin: token temporaneo (D-017), manca la SPA admin con passkey + MFA (FASE 7).
- SEO: pagine statiche con metadati e schema.org fatte; manca l'i18n (più lingue).
- Nessun rate limiting sull'API (FASE 5/9); account utente e Premium non iniziati (D-006, D-008).
- Pagine privacy/termini: **bozze**, serve revisione legale (D-009).
- Giochi: 5 su 10 di D-013 (Klondike, FreeCell, Mines, Sudoku, Nonogram).

## Prossimo passo
**Beta pubblica a 0 €** — vedi `docs/LAUNCH.md`: servono 4 azioni del titolare (≈ 20 minuti).
1. Spostamento nel repository dedicato appena esiste (`git subtree split`, storia preservata).
2. Altri giochi (Spider, Mahjong, Word, Dama, Scacchi).
3. Search Console: in attesa del codice di verifica del titolare (al PC).
3. Prerendering SEO + i18n, SPA admin con passkey.
