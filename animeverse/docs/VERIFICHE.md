# Verifiche

Ultima esecuzione completa: 25 dicembre 2026.

| Controllo | Esito |
|---|---|
| Tipi TypeScript | Nessun errore |
| Test unitari e di integrazione su PostgreSQL | 66 su 66 |
| Test nel browser, computer e iPhone simulato | 21 su 21 |
| Build di produzione, anche senza `.env` | Riuscita |
| `npm audit` | 0 vulnerabilità |
| Backup e ripristino | Stessi conteggi di titoli, episodi, utenti e regole |
| Docker: immagine web, migrazioni, avvio con database vuoto | Riuscito |

**Integrazione:** RLS su ogni tabella, tentativi di aumentare i propri permessi, sessioni, recupero password, limiti di frequenza, accesso ai video per licenza, Paese e abbonamento, webhook Stripe firmati, doppi e fuori ordine, liste, community, visione di gruppo, ricerca, consigli, ricavi, avvisi, AI con un server finto che inventa titoli o si rompe.

**Browser:** riproduzione reale con salto, sigla, velocità, sottotitoli e tastiera, ripresa, blocco Premium, visione di gruppo a due, registrazione, libreria, recensioni, commenti, moderazione, link affiliato e sponsor con clic, intestazioni di sicurezza, SEO, app offline. 35 pagine senza sbordi né id doppi su iPhone simulato. Ogni errore in console fa fallire il test.

## Velocità

Misura locale, senza rete: non equivale a un sito online.

| Pagina | Contenuto principale visibile | Spostamenti (CLS) | Peso totale |
|---|---|---|---|
| Home, computer | 476 ms (prima visita) | 0,001 | 411 KB |
| Home, iPhone simulato | 204 ms | 0 | 360 KB |
| Scheda One Piece | 260 ms | 0 | 113 KB con file già in cache |

## Non verificato

- **Pagamenti Stripe veri o di prova:** mancano le chiavi. Provati solo firma ed eventi simulati.
- **Risposte di un modello AI reale:** le credenziali disponibili sono state rifiutate (OpenRouter 401, Gemini 403).
- **Ricerca per significato** con un fornitore reale.
- **Mux e Cloudflare Stream:** nessun account.
- **Invio email** con Resend.
- **iPhone e Safari reali.** Il test usa Chromium che imita l'iPhone: prova il sito e l'installazione su un telefono vero.
- **Carico:** nessuna prova con molti utenti insieme.
- **Immagine Docker `tools`:** l'installazione di ffmpeg non è stata provata, la rete di sviluppo blocca i server Debian. Le migrazioni sono state eseguite dalla stessa base.
- **CI su GitHub:** il file è scritto, ma parte solo su `main` o con una pull request, quindi non è ancora stato eseguito.
- **Disponibilità in Italia** dei titoli sulle piattaforme collegate.
