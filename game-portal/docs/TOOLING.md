# Tabluo — Strumenti, integrazioni e connettori

Criteri di scelta (dai vincoli del progetto): **gratuito**, **open source o servizio gratuito
senza lock-in**, **nessun account commerciale o contatto esterno senza autorizzazione**,
**nessun tracciamento degli utenti**, licenza compatibile con un uso commerciale.

## 1. Integrati e verificati (2026-12-02)

| Strumento | Licenza | Dove | Cosa fa | Verifica |
|---|---|---|---|---|
| Vitest | MIT | tutti i pacchetti | test unitari (80) | `pnpm test` |
| node:test | (Node.js) | `tests/` | test di catalogo e configurazione (12) | `pnpm test` |
| Playwright + Chromium | Apache-2.0 | `tests/e2e/smoke.mjs` | 16 controlli end-to-end nel browser | `pnpm e2e` |
| **axe-core** | MPL-2.0 (solo test) | E2E | accessibilità WCAG 2.2 AA di portale e giochi | ha trovato 2 errori reali in Klondike, corretti |
| **Lighthouse** + chrome-launcher | Apache-2.0 | `scripts/lighthouse.mjs` | performance, accessibilità, best practice, SEO (profilo mobile) con soglie | `LIGHTHOUSE=1 pnpm e2e` → 93–100 / 100 / 100 / 100 |
| **Biome** | MIT / Apache-2.0 | radice (`biome.jsonc`) | analisi statica del codice | ha trovato 32 problemi (soprattutto accessibilità), corretti |
| **secretlint** | MIT | radice | blocca segreti nei file | controllo positivo eseguito (token finto rilevato, exit 1) |
| **gitleaks** | MIT | solo CI (`secrets`) | segreti in tutta la storia Git | il binario non è scaricabile da questo ambiente: gira su GitHub |
| **Dependabot** | servizio gratuito GitHub | `.github/dependabot.yml` | PR settimanali di aggiornamento, mai merge automatico | attivo nel repo dedicato |
| Wrangler / workerd | MIT / Apache-2.0 | `backend/`, `games/` | Worker + D1 in locale, identici alla produzione | E2E sulla stessa topologia |
| Hono | MIT | `backend/` | API | test |
| React, React Router, Vite | MIT | `frontend/` | portale | test + E2E |
| SEO proprio | — | `scripts/postbuild-web.ts` | 12 pagine statiche con titolo, canonical, Open Graph, schema.org `VideoGame`, sitemap, robots | E2E |
| Header di sicurezza generati | — | `scripts/site-config.ts` | CSP con gli origin reali; build bloccata se mancano in deploy | 5 test |

## 2. Pianificati (gratuiti, si attivano quando serve)

| Strumento | Licenza | Fase | Motivo del rinvio |
|---|---|---|---|
| **Upptime** (monitoraggio uptime + pagina di stato su GitHub Actions) | MIT (dati ODbL) | 11 — lancio | serve un URL pubblico da monitorare |
| CMP per il consenso: **CookieConsent (orestbida)** o **c15t** | MIT / Apache-2.0 | 8/11 — pubblicità | nessuno dei due risulta **certificato IAB TCF**, che le grandi reti richiedono nello SEE: per la rete pubblicitaria servirà probabilmente la CMP gratuita della rete stessa (da verificare) |
| Mazzi di carte **CC0** (es. GreyWyvern, Astronomia su OpenGameArt) | CC0 | opzionale | oggi le carte sono disegnate in CSS (zero asset di terzi); le etichette di licenza su OpenGameArt vanno verificate una per una |
| Lighthouse CI con storico | Apache-2.0 | 10 | il report per esecuzione è già in CI come artifact |

## 3. Connettori disponibili in questa sessione

| Connettore | Utile? | Decisione |
|---|---|---|
| **Cloudflare Developer Platform** | **Sì** | Collegato a un account (contiene un altro database, `eva-ypp-db`, che **non** viene toccato). Usato in sola lettura: documentazione ufficiale e limiti del piano gratuito. La creazione del database `tabluo` è stata **bloccata dai permessi**: richiede il tuo sì esplicito. Nota: questo server MCP è dichiarato *deprecato* da Cloudflare, che consiglia `mcp.cloudflare.com/mcp`; inoltre non pubblica Worker, quindi il deploy richiede comunque Wrangler con un API token |
| Ricerca web (WebSearch, Parallel Search) | Sì | WebSearch usato per la ricerca; Parallel non necessario |
| TinyFish | No | servizio a consumo (wallet a pagamento) |
| WeInc, Wix, Replit, Webflow | No | costruttori di siti ospitati: lock-in, il codice e il controllo non sarebbero nostri; WeInc gratuito esclude l'indicizzazione |
| Stripe, PayPal | Non ora | pagamenti esclusi finché non si verificano costi e fiscalità (D-006) |
| AdWhispr, TikTok for Business, Windsor.ai, Metricool | Non ora | pubblicità a pagamento e social: FASE 12, solo con autorizzazione e budget |
| Fiverr, Upwork, LinkedIn Hiring | No | contattare o ingaggiare persone richiede autorizzazione; nessuna necessità attuale |
| Canva, Mobbin, Miro | No | Mobbin = design dei concorrenti (non copiamo); Canva da valutare per materiale marketing con verifica della licenza |
| Notion, Google Drive, monday.com | Opzionale | Git è la fonte di verità; una copia dei documenti si può aggiungere su richiesta |
| Zapier, Make | No | le automazioni gratuite girano su GitHub Actions |
| Supabase, Postman | No | D1 copre il database; l'API è documentata e testata nel repo |
| QuickBooks, freee | No | contabilità croata: commercialista locale |
| Gmail, Shopify, Spotify, VistaPrint, SketchUp, OpusClip, Cardboard, Alpha Vantage | No | non pertinenti al progetto in questa fase |

## 4. "Agenti" automatici adottati
Nessun agente autonomo con accesso ad account o pagamenti. Le automazioni sono job
verificabili e disattivabili: CI a ogni modifica, controllo licenze giornaliero, Dependabot,
gitleaks, in seguito Upptime. Lo sviluppo resta con Claude Code sotto la tua supervisione.
