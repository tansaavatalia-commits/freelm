# Architettura

```
Browser ── proxy.ts (CSP con nonce, intestazioni) ── Next.js
   │                                                  ├─ pagine (componenti server)
   │                                                  ├─ actions/  scritture dai moduli
   │                                                  ├─ api/      ricerca, progressi, AI, gruppo, Stripe
   └─ player HLS ── /media/<token firmato>            └─ server/   logica, l'unica che parla col database
                                                              │  ruolo limitato + identità dell'utente
                                                         PostgreSQL 16 (RLS su ogni tabella)
```

| Scelta | Perché |
|---|---|
| Next.js 16, React 19, TypeScript, Tailwind 4 | Pagine già complete per i motori di ricerca, poco JavaScript |
| PostgreSQL con SQL diretto | Regole di accesso, ricerca per somiglianza e code nello stesso posto, nessun servizio in più. Funziona anche su Supabase o Neon |
| Accesso proprio (scrypt, cookie HttpOnly) | Nessun costo per utente, dati in casa |
| SSE e LISTEN/NOTIFY per la visione di gruppo | Tempo reale senza server aggiuntivi |
| AI tramite interfaccia compatibile OpenAI | Fornitore intercambiabile. Senza AI rispondono le regole |

## Cartelle

- `src/app` pagine e rotte. `src/app/admin` pannello di controllo.
- `src/actions` scritture: validazione con zod, controllo del ruolo, limite di frequenza.
- `src/server` accesso ai dati. `db.ts` espone `withActor` (applica le regole dell'utente) e `withSystem` (lavori interni).
- `src/server/importers` Wikidata, Wikipedia, TVmaze.
- `src/lib` funzioni pure. `src/lib/art.ts` disegna copertine e sfondi in SVG.
- `db/migrations` schema, regole di sicurezza, funzioni, ricavi. Si applicano in ordine e una volta sola.

## Database

48 tabelle, 96 regole RLS. Gruppi principali:

- **Catalogo:** anime, seasons, episodes, genres, studios, official_links
- **Video:** licenses, video_sources. Un video senza licenza valida non può essere riprodotto: lo impedisce il database
- **Persone:** users, sessions, profiles, user_preferences, list_entries, custom_lists, watch_progress, watch_history, ratings
- **Community:** reviews, comments, discussions, follows, notifications, parties, reports
- **Gestione:** home_sections, banners, settings, audit_log, copyright_claims, analytics_daily
- **Ricavi:** subscriptions, billing_events, partners, sponsors

## Rotte JSON

| Rotta | Uso | Accesso |
|---|---|---|
| `GET /api/suggerimenti?q=` | Suggerimenti di ricerca | Tutti |
| `POST /api/ai` | Ricerca conversazionale | Tutti, con quota |
| `POST /api/riassunto` | Riassunto senza spoiler | Tutti, con quota |
| `POST /api/progressi` | Posizione di visione | Utente |
| `GET, POST /api/party/[id]`, `GET …/stream` | Visione di gruppo | Partecipanti |
| `GET /api/esporta` | Copia dei propri dati | Utente |
| `POST /api/stripe` | Eventi di pagamento firmati | Stripe |
| `GET /api/stato` | Controllo di salute | Tutti |
| `GET /vai/…` | Clic in uscita, contato senza dati personali | Tutti |

## Come si guarda un video

1. La pagina chiede il diritto di visione: episodio pubblicato, licenza valida per data e Paese, abbonamento se serve.
2. Il server firma un indirizzo temporaneo legato a quel video.
3. `/media` serve playlist e segmenti solo con firma valida. Per Mux e Cloudflare Stream la firma usa le loro chiavi.

Fonti ammesse: file HLS propri, host esterni autorizzati in `MEDIA_HOSTS`, Mux, Cloudflare Stream. Mux e Cloudflare sono pronti ma **non provati con un account reale**.

## Sicurezza

| Rischio | Difesa |
|---|---|
| Leggere dati altrui | RLS su tutte le tabelle, provata tabella per tabella |
| Diventare amministratore | Ruoli modificabili solo dal personale, provato |
| Iniezione SQL | Parametri ovunque. Le parti composte vengono da elenchi fissi nel codice |
| XSS | Testo sempre codificato, CSP con nonce |
| CSRF | Cookie SameSite, controllo dell'origine su ogni POST del browser |
| Password | scrypt, sessioni salvate come impronta, chiuse al cambio password |
| Abusi | Limiti per utente e per indirizzo, contatori nel database |
| Redirect malevoli | Solo percorsi interni o indirizzi salvati dal personale |
| Caricamenti | Immagini ricodificate in WebP con nome casuale |
| Segreti | Solo variabili d'ambiente. Nessuno nel JavaScript inviato al browser |
| Pagamenti | Firma verificata, eventi doppi e fuori ordine gestiti, chiavi reali rifiutate senza `STRIPE_ALLOW_LIVE=true` |
| Tracce | Registro delle azioni del personale |
| Dati personali | Esportazione, eliminazione dell'account, cronologia disattivabile, analisi senza identificativi |

**Limiti noti.** Dietro un proxy va messo `TRUST_PROXY=true`: senza, i visitatori non si distinguono e i limiti per indirizzo diventano tetti comuni più alti. Manca la verifica in due passaggi per gli amministratori. La revisione è interna: prima di gestire pagamenti conviene un controllo esterno.

## Fonti dei dati

| Dato | Fonte | Licenza |
|---|---|---|
| Titoli, studi, generi, date | Wikidata | CC0 |
| Trame | Wikipedia in italiano | CC BY-SA 4.0, citata in ogni scheda |
| Calendario, episodi | TVmaze | CC BY-SA 4.0, citata |
| Copertine | Generate dal progetto | Originali |
| Episodi e anteprime | Canali YouTube di Crunchyroll, Crunchyroll Italia, Kodansha, TMS, GundamInfo, REMOW | Player di YouTube e anteprime ufficiali non modificate, secondo i Termini di YouTube; nessuna copia |
| Video dimostrativi | Blender Foundation | CC BY, citata nel player |

AniList non è usato: i termini vietano servizi concorrenti e raccolte massive, e l'uso commerciale richiede un accordo.
