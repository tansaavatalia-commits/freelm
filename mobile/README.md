# Rivendo — vendi ovunque scattando una foto

App per iPhone (Expo / React Native) per chi rivende usato **in Spagna** su più piattaforme in
contemporanea: **Wallapop, Vinted, Milanuncios, Facebook Marketplace, Depop, Todocoleccion**.

L'app è in italiano; gli annunci vengono scritti in **spagnolo** (oppure in catalano, inglese o
italiano, a scelta nelle Impostazioni) e i prezzi sono stimati sul mercato spagnolo.

Nessun abbonamento, nessun server: articoli, foto e chiavi restano sul telefono. L'AI usa
solo livelli gratuiti (Google Gemini, OpenRouter, Groq) e, se un servizio è al limite, passa
da sola al successivo.

## Cosa fa

1. **Scatti le foto** (o le scegli dalla galleria).
2. **L'AI analizza le foto**: riconosce tipo di articolo, marca, taglia (dall'etichetta),
   colore, materiale e difetti, e stima il prezzo dell'usato.
3. **Scrive un annuncio diverso per ogni piattaforma**: rispetta i limiti di caratteri,
   usa il tono adatto (Wallapop breve e pratico, Vinted amichevole con hashtag, Milanuncios
   ricco di parole chiave, Todocoleccion da collezionista, …) e aggiunge la tua firma.
4. **Pubblica da sola**: un tocco su "Pubblica su N piattaforme" e Rivendo apre i siti uno
   dopo l'altro con il tuo account, carica le foto, compila titolo, descrizione, prezzo,
   marca, taglia e colore, sceglie lo stato, preme "Siguiente"/"Publicar", controlla che
   l'annuncio sia online, lo segna pubblicato e passa al sito successivo. Se un sito chiede un
   dato che non sa scegliere (di solito la categoria) si ferma, te lo dice e aspetta che lo
   completi. Si disattiva in Impostazioni → Pubblicazione.
5. **Niente doppie vendite**: quando segni "Venduto!", l'app ti elenca le altre piattaforme
   da cui togliere l'annuncio e te le apre una per una.
6. **Statistiche**: profitto del mese e totale, ROI, giorni medi di vendita, valore del
   magazzino, piattaforme migliori, commissioni calcolate per ogni piattaforma.
7. **Articoli fermi**: dopo N giorni senza vendita propone un ribasso del 10%.
8. **Esporta** l'inventario in CSV (si apre in Excel o Numbers).

## Agenti AI

Nella scheda **Agenti** lavora un team di agenti AI open source (codice in
`src/lib/agents/`, senza dipendenze esterne):

- **Direttore**: capisce la richiesta, la divide in passi e la affida agli specialisti.
- **Analista**: incassi, profitti, ROI, magazzino, cosa vende e dove.
- **Stratega prezzi**: ribassi degli articoli fermi, prezzi minimi, commissioni.
- **Copywriter**: riscrive titoli e descrizioni rispettando i limiti di ogni sito.
- **Negoziatore**: incolli il messaggio dell'acquirente e scrive la risposta nella sua
  lingua. Il prezzo da proporre lo calcola il codice, mai sotto il tuo minimo.
- **Gestore vendite**: registra le vendite e gli annunci da togliere.

Scrivi in italiano cosa vuoi ("ribassa le scarpe ferme da un mese", "come va questo mese?").
Ogni modifica ai dati chiede il tuo ok. La **routine giornaliera** parte da sola quando apri
la scheda e c'è lavoro da fare (articoli fermi, annunci da togliere): prepara proposte che
approvi con un tocco. Il team ricorda le tue preferenze ("ricorda che…"). Usa l'AI integrata
gratuita, o le tue chiavi se le hai aggiunte.

## AI senza chiavi

La versione web include un'**AI integrata e gratuita** (`/api/ai`): gira sul piano gratuito di
Cloudflare Workers AI del tuo account (circa 10.000 "neuroni" al giorno, abbastanza per molte
decine di analisi), quindi non serve incollare nessuna chiave. Se aggiungi una chiave gratuita
di Gemini in Impostazioni, l'app usa prima quella (analisi migliori) e l'AI integrata come
riserva. Per l'app in Expo Go, crea la variabile di repository `RIVENDO_URL` con l'indirizzo
della versione web: il workflow la passa all'app.

## Versione web (subito, senza installare nulla)

La stessa app gira anche nel browser: apri il link da **Safari** sull'iPhone, poi
**Condividi → Aggiungi alla schermata Home**. Si apre a tutto schermo con la sua icona.

Funziona tutto (foto, AI, annunci in spagnolo, inventario, statistiche, rimozioni dopo la
vendita) tranne la **compilazione automatica dei moduli**, che richiede l'app in Expo Go: sul
web pubblichi con "Condividi foto" + "Copia titolo / descrizione / prezzo". Dati e foto
restano nel browser di quel telefono (circa 5 MB: per tanti articoli conviene Expo Go).

Ripubblicarla dopo una modifica (Cloudflare Workers, piano gratuito):

```bash
npm run build:web
CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... node scripts/deploy-worker.mjs
```

## Provarla sull'iPhone senza computer (app completa, gratis)

Lo fa GitHub per te: a ogni modifica il workflow **Rivendo (iPhone app)** testa l'app e la
pubblica su Expo; tu la apri in Expo Go. Da configurare una volta sola, tutto dal telefono:

1. Crea un account gratuito su https://expo.dev/signup
2. Su expo.dev vai su **Account settings → Access tokens → Create token**, chiamalo
   `github` e copia il token.
3. Su GitHub, nel repository: **Settings → Secrets and variables → Actions → New repository
   secret**. Nome: `EXPO_TOKEN`, valore: il token copiato.
4. Installa **Expo Go** dall'App Store e accedi con lo stesso account Expo.
5. Su GitHub apri **Actions → Rivendo (iPhone app) → Run workflow** (oppure aspetta la
   prossima modifica). A fine esecuzione, nel riepilogo trovi il link: aprilo dall'iPhone
   e tocca *Open with Expo Go*.

Da quel momento Rivendo compare in Expo Go sotto **Projects → rivendo → preview** e le
nuove versioni arrivano da sole.

Poi, nell'app:

- **Impostazioni → AI gratuita**: incolla almeno una chiave gratuita (Google Gemini
  consigliata: https://aistudio.google.com/apikey; in alternativa OpenRouter
  https://openrouter.ai/settings/keys o Groq https://console.groq.com/keys).
- **Impostazioni → Dove vendi**: tocca **Accedi a …** per ogni piattaforma (una volta sola).

### Con un computer (alternativa)

```bash
cd mobile
npm install
npx expo start --tunnel   # inquadra il QR code con la Fotocamera dell'iPhone
```

## Pubblicarla sull'App Store (quando vorrai)

Serve l'Apple Developer Program (99 €/anno, è Apple a chiederlo, non l'app). Le build si fanno
nel cloud con EAS, senza Mac:

```bash
npx eas-cli@latest login
npx eas-cli@latest build --platform ios --profile production   # profili già pronti in eas.json
npx eas-cli@latest submit --platform ios
```

Per usarla solo tu senza Expo Go puoi installarla via TestFlight, che richiede comunque
l'account sviluppatore.

## Note importanti

- **Compilazione automatica**: legge i campi dei siti con selettori specifici per ogni
  piattaforma e, come ripiego, riconosce le etichette ("Titolo", "Prezzo", …). Se un sito
  cambia grafica e un campo non viene compilato, l'intestazione lo mostra (✗) e il pulsante
  **Dettagli** permette di copiarlo con un tocco. I selettori sono in `src/lib/autofill.ts`.
- **Pubblicazione automatica**: avviene sul tuo telefono, dentro il tuo account già aperto,
  un sito alla volta e con una pausa tra l'uno e l'altro, come faresti tu. I regolamenti di
  alcune piattaforme vietano gli strumenti automatici: l'uso è a tuo rischio. Per non
  rischiare, disattivala in Impostazioni e premi tu "Pubblica". Le rimozioni restano manuali.
- Le commissioni per piattaforma (`src/lib/platforms.ts`) sono stime aggiornate a 12/2026
  (su Wallapop, Vinted e Milanuncios vendere è gratis per chi vende; Todocoleccion e Depop
  trattengono una percentuale): verificale ogni tanto.

## Sviluppo

```bash
npm test            # test (logica, AI con failover, compilazione automatica su pagine finte)
npm run typecheck   # TypeScript
npx expo lint       # lint
```

Struttura:

| Cartella | Cosa contiene |
|---|---|
| `src/app/(tabs)/` | Home (statistiche), Vendi, Articoli, Impostazioni |
| `src/app/item/[id].tsx` | Scheda articolo: dettagli, prezzi, annunci, vendita |
| `src/app/publish/[id].tsx` | Browser integrato con compilazione automatica e coda delle piattaforme |
| `src/lib/` | Logica pura e testata: `listing`, `ai`, `autofill`, `platforms`, più archiviazione e foto |
