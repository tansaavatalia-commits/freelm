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
4. **Pubblica con compilazione automatica**: dentro l'app si apre il sito della piattaforma
   con il tuo account; Rivendo carica le foto e compila titolo, descrizione, prezzo, marca,
   taglia e colore. Controlli categoria e taglia nei menu, premi "Pubblica" sul sito, poi
   "Pubblicato ✓ Avanti" passa alla piattaforma successiva.
5. **Niente doppie vendite**: quando segni "Venduto!", l'app ti elenca le altre piattaforme
   da cui togliere l'annuncio e te le apre una per una.
6. **Statistiche**: profitto del mese e totale, ROI, giorni medi di vendita, valore del
   magazzino, piattaforme migliori, commissioni calcolate per ogni piattaforma.
7. **Articoli fermi**: dopo N giorni senza vendita propone un ribasso del 10%.
8. **Esporta** l'inventario in CSV (si apre in Excel o Numbers).

## Provarla sull'iPhone (gratis, senza Mac)

1. Installa **Expo Go** dall'App Store sull'iPhone.
2. Su un computer con Node.js 20 o più recente:
   ```bash
   cd mobile
   npm install
   npx expo start --tunnel
   ```
3. Inquadra il QR code con la Fotocamera dell'iPhone: l'app si apre in Expo Go.
4. Nell'app vai su **Impostazioni → AI gratuita** e incolla almeno una chiave gratuita:
   - Google Gemini (consigliata): https://aistudio.google.com/apikey
   - OpenRouter: https://openrouter.ai/settings/keys
   - Groq: https://console.groq.com/keys
5. Sempre in Impostazioni, tocca **Accedi a …** per ogni piattaforma (una volta sola).

## Pubblicarla sull'App Store (quando vorrai)

Serve l'Apple Developer Program (99 €/anno, è Apple a chiederlo, non l'app). Le build si fanno
nel cloud con EAS, senza Mac:

```bash
npx eas-cli@latest login
npx eas-cli@latest build --platform ios --profile production
npx eas-cli@latest submit --platform ios
```

Per usarla solo tu senza Expo Go puoi installarla via TestFlight, che richiede comunque
l'account sviluppatore.

## Note importanti

- **Compilazione automatica**: legge i campi dei siti con selettori specifici per ogni
  piattaforma e, come ripiego, riconosce le etichette ("Titolo", "Prezzo", …). Se un sito
  cambia grafica e un campo non viene compilato, l'intestazione lo mostra (✗) e il pulsante
  **Dettagli** permette di copiarlo con un tocco. I selettori sono in `src/lib/autofill.ts`.
- **Il tasto "Pubblica" lo premi sempre tu**: l'app non pubblica né cancella nulla di
  nascosto, così il tuo account resta in regola.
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
