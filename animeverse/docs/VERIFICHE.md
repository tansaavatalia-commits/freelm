# Verifiche

Ultima esecuzione completa: 26 dicembre 2026. `npm audit`, backup e Docker risalgono al 25 dicembre.

| Controllo | Esito |
|---|---|
| Tipi TypeScript | Nessun errore |
| Test unitari e di integrazione su PostgreSQL | 87 su 87 |
| Test nel browser, computer e iPhone simulato | 27 su 27 |
| Build di produzione, anche senza `.env` | Riuscita |
| `npm audit` | 0 vulnerabilità |
| Backup e ripristino | Stessi conteggi di titoli, episodi, utenti e regole |
| Docker: immagine web, migrazioni, avvio con database vuoto | Riuscito |

**Integrazione:** RLS su ogni tabella, tentativi di aumentare i propri permessi, sessioni, recupero password, limiti di frequenza, accesso ai video per licenza, Paese e abbonamento, webhook Stripe firmati, doppi e fuori ordine, liste, community, visione di gruppo, ricerca, consigli, ricavi, avvisi, AI con un server finto che inventa titoli o si rompe.

**Browser:** riproduzione reale con salto, sigla, velocità, sottotitoli e tastiera, ripresa, blocco Premium, visione di gruppo a due, registrazione, libreria, recensioni, commenti, moderazione, sponsor con clic, sito in inglese pagina per pagina, intestazioni di sicurezza, SEO, app offline. 35 pagine senza sbordi né id doppi su iPhone simulato. Ogni errore in console fa fallire il test.

**Video ufficiali.** Per tutti i 5.801 video YouTube conferma che esistono e appartengono a uno dei 25 canali ufficiali. Delle serie aggiunte il 26 dicembre è stato avviato un episodio a metà di ogni stagione: partivano tutti. Le stagioni pubblicate in un unico video sono divise in parti uguali, quindi l'inizio di un episodio può sbagliare di qualche secondo. Per KochiKame, High School! Kimengumi, D'Artagnan e i moschettieri del re e Gag Manga Biyori gli inizi sono calcolati dalla durata: possono sbagliare di più, fino a circa mezzo minuto. Il controllo è stato fatto dagli Stati Uniti. Un episodio per stagione dei 273 titoli precedenti è stato confrontato con l'elenco pubblico dei Paesi: 273 titoli visibili negli Stati Uniti, 269 in Canada, 251 nel Regno Unito, 232 in Francia, 230 in Spagna, 228 in Italia, 226 in Germania, 169 in India, 76 in Giappone; per un quarto delle stagioni l'elenco mancava e sono state contate come visibili. Digimon Adventure (2020) si vede solo nelle Americhe, in Australia, Nuova Zelanda e Sudafrica. Dove un video è bloccato il player lo dice, e gli errori del player compaiono in Admin → Panoramica con il Paese. Con il player di YouTube ne sono stati avviati 252 di Crunchyroll e altri canali: 249 partivano, i 3 bloccati sono fuori dall'elenco. Dal sito vero sono partiti i 30 titoli in evidenza su 30, con il punto salvato: episodio 1, circa 12 secondi ciascuno. Gli altri test del player usano un YouTube simulato.

**Installazione da zero:** database vuoto riempito con `npm run db:setup`, 287 titoli visibili e testi inglesi presenti. Un database creato prima del sito in inglese riceve i soli testi inglesi. Lo script `scripts/prova.sh` completo è stato provato con 180 titoli.

**Installazione sul server** con `scripts/server.sh`, provata in un ambiente isolato: installazione completa, HTTPS e reindirizzamenti in locale, copia di sicurezza, ripristino dopo aver cancellato gli episodi, file di copia rovinato rifiutato, aggiornamento riuscito, aggiornamento rotto annullato da solo. Firewall e memoria di riserva erano simulati; il certificato vero si ottiene solo con il dominio.

**AdSense** con un codice finto: riquadro presente nelle schede, assente in home e nella pagina "Guarda", `ads.txt` corretto, nessun blocco di sicurezza. Google ha risposto con un errore perché il codice non esiste: gli annunci veri si vedono solo con un account approvato.

## Velocità

Misura locale, senza rete: non equivale a un sito online.

| Pagina | Contenuto principale visibile | Spostamenti (CLS) | Peso totale |
|---|---|---|---|
| Home, computer | 476 ms (prima visita) | 0,001 | 411 KB |
| Home, iPhone simulato | 204 ms | 0 | 360 KB |
| Scheda One Piece | 260 ms | 0 | 113 KB con file già in cache |

Le misure sono precedenti alla nuova home con le anteprime dei video.

## Non verificato

- **Visione oltre il primo minuto.** Al browser automatico dei test YouTube serve solo circa 60 secondi di qualsiasi video. Per lo stesso motivo non è provato l'avvio degli episodi che cominciano a metà di un video lungo: Slime, Tougen Anki stagione 1, Kill Blue 4–12, Fermat Kitchen.
- **Inizio degli episodi di Slime:** calcolato dividendo il video in 24 parti uguali. Per gli altri video lunghi si usano i capitoli del titolare.
- **Visibilità dall'Italia:** le prove partono da un server estero. Un titolare può limitare i Paesi; in quel caso il sito lo spiega e propone alternative.
- **Codespaces:** avvio e riavvio provati nella stessa immagine e con lo stesso utente, ma non sui server di GitHub.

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
