# Come guadagnare con ANIMENITROX

## In breve

1. **La pubblicità sta nelle pagine con testi tuoi**, mai dove si guarda un episodio. È la condizione per non perdere AdSense e i video di YouTube.
2. **Il guadagno dipende dalle visite.** Nei tre scenari qui sotto va da circa 6 a circa 490 dollari al mese dopo un anno.
3. **AdSense può dire di no.** Un sito fatto solo di video altrui incorporati viene rifiutato: servono testi originali in inglese.
4. **Niente affiliazione.** Restano AdSense o reti simili, sponsor diretti e Premium.

## I tre scenari

Stima per **un mese, circa un anno dopo la pubblicazione**. Le visite sono supposizioni mie, non una promessa. I valori per mille pagine vengono da fonti pubbliche.

| | Prudente | Medio | Buono |
|---|---|---|---|
| Visite al mese | 5.000 | 30.000 | 150.000 |
| Pagine per visita | 3,0 | 3,2 | 3,5 |
| Pagine viste | 15.000 | 96.000 | 525.000 |
| Pagine con annunci (60%) | 9.000 | 57.600 | 315.000 |
| Annunci davvero mostrati (70%) | 6.300 | 40.320 | 220.500 |
| Resa per 1.000 pagine | 1,00 $ | 1,34 $ | 2,24 $ |
| **Pubblicità al mese** | **circa 6 $** | **circa 54 $** | **circa 490 $** |

Come succede:

- **Prudente:** pubblichi il sito e lo promuovi poco.
- **Medio:** ogni settimana escono testi originali e brevi video sui social, e Google comincia a mostrare le schede.
- **Buono:** alcuni video o articoli diventano popolari e buona parte del pubblico viene da Stati Uniti e Regno Unito. È un risultato ambizioso per un sito di un anno.

Da dove vengono i numeri:

- **Resa:** nei siti di film, TV e anime AdSense rende di solito 1,34 $ per 1.000 pagine, fino a 2,24 $; con lettori degli Stati Uniti 4,48 $ ([PubLens](https://publens.io/adsense-rpm-by-niche)). Per il caso prudente ho usato un valore più basso.
- **Pagine per visita:** tra 2,9 e 3,6 in siti simili, come [LiveChart.me](https://www.similarweb.com/website/livechart.me) e [RetroCrush](https://www.similarweb.com/website/retrocrush.tv).
- **Visite:** RetroCrush, un servizio di streaming anime gratuito attivo da anni, ne fa circa 275.000 al mese. Per questo non ho messo milioni.
- **60% e 70%:** sono mie supposizioni. Il 60% esclude le pagine degli episodi, il 70% toglie chi blocca gli annunci o rifiuta il consenso.

**Spese:** circa 7 € al mese tra server e dominio. Nel caso prudente la pubblicità le copre a malapena.

**Per arrivare a 1.000 $ al mese** servono circa 300.000 visite con la resa dello scenario buono, o 555.000 con quella media.

I numeri veri li leggi in Admin → Ricavi ("Pagine con annunci") e in AdSense: dopo due mesi sostituiscono queste stime.

## Le regole da rispettare

- **AdSense** non accetta siti "dedicated to embedding content such as video" senza un valore aggiunto importante ([regole](https://support.google.com/adsense/answer/10015918?hl=en)).
- **YouTube** interviene contro i siti che si limitano a raccogliere suoi video per farci pubblicità ([aiuto](https://support.google.com/youtube/answer/71011)). La pubblicità dentro quei video la incassa il titolare.
- **I video di YouTube non possono stare dietro Premium.**

Per questo il sito mette gli annunci solo in guide, schede con trama, calendario e discussioni. Le trame però arrivano da Wikipedia e da sole non bastano a farsi approvare: **i testi originali sono il lavoro più importante prima di chiedere AdSense**.

## Accendere AdSense

1. Pubblica il sito sul dominio. Le prime 24 guide in inglese sono già pronte su `/guides`: **rileggile e aggiungi il tuo punto di vista**. Sono scritte con l'AI, e Google penalizza chi pubblica tanti testi automatici senza un contributo umano.
2. Iscriviti ad [AdSense](https://adsense.google.com) con quel dominio. Metti il codice `ca-pub-…` in `ADSENSE_CLIENT` nel file `.env` e riavvia: il sito dichiara da solo il codice e `ads.txt`.
3. In AdSense, sezione **Privacy e messaggi**, attiva il messaggio per l'Europa. È il banner di consenso di Google, gratuito e già certificato.
4. Crea un'unità "display", copia il suo numero in `ADSENSE_SLOT` e riavvia.
5. Lascia **spenti gli annunci automatici**: Google potrebbe metterli anche nelle pagine degli episodi.

Con Premium gli annunci non vengono caricati.

**Quando cresci**, altre reti possono rendere di più:

| Rete | Cosa chiede |
|---|---|
| [Journey by Mediavine](https://www.mediavine.com/application-requirements) | 5.000 sessioni al mese da Paesi come Stati Uniti, Regno Unito e Germania, dominio di almeno 4 mesi |
| [Raptive](https://help.raptive.com/hc/en-us/articles/360032840891-Who-is-eligible-for-Raptive) | 25.000 pagine viste al mese, metà da Paesi di lingua inglese, dominio di almeno 6 mesi |

## Le altre entrate già pronte

| Entrata | Come funziona | Cosa devi fare tu |
|---|---|---|
| **Sponsor diretti** | Un negozio o una fiera paga uno spazio in homepage o nelle schede | Contattarli e caricare l'annuncio in Admin → Ricavi |
| **Pagina "Pubblicità"** | Mostra spazi e prezzi e raccoglie le richieste | Mettere i prezzi in Admin → Ricavi |
| **Premium** | Abbonamento senza annunci del sito e con limiti più alti | Aprire Stripe e scegliere il prezzo, quando le persone tornano ogni settimana |
| **Sostegno volontario** | Link in fondo alle pagine | Aprire una pagina PayPal o Ko-fi e incollare il link |

Uno sponsor da 50–100 € al mese vale quanto la pubblicità dello scenario medio.

## Cosa fare, in ordine

1. Pubblica seguendo [DEPLOY.md](DEPLOY.md). Prima chiedi a un commercialista come inquadrare gli incassi e a un legale di rivedere privacy e termini.
2. Pubblica ogni settimana un testo originale e un video breve su TikTok, Instagram o YouTube: "gli anime da vedere gratis e legalmente questa settimana". Non ripubblicare spezzoni degli episodi.
3. Quando hai riletto le guide e Google ha cominciato a mostrare il sito, chiedi AdSense.
4. Quando hai qualche migliaio di visite, proponi uno spazio a 5 negozi o fiere.

## Avere serie intere tue

Scaricare gli episodi e caricarli nel cloud non dà il diritto di trasmetterli. Con una licenza invece sì: file nel nostro player, pubblicità e abbonamenti tuoi, senza logo di YouTube.

- **Quanto costa:** una serie di catalogo non in esclusiva può stare sotto i 1.000 $ a episodio, o arrivare a un paio di migliaia. È una [stima del 2021](https://www.animenewsnetwork.com/feature/2021-08-02/how-much-does-it-cost-to-license-anime-series/.175579).
- **Senza anticipo:** per titoli di catalogo e Paesi non di lingua inglese esistono accordi a percentuale sugli incassi. È la strada da provare per prima.
- **A chi chiedere:** distributori italiani come Yamato Video e Dynit, e autori indipendenti.

## Cosa non fare

- **Niente video pirata.** Oltre a essere illegale, ti farebbe perdere AdSense, pagamenti e dominio.
- Niente promesse tipo "tutti gli anime in Premium".
- Niente budget pubblicitario finché non sai quanto rende un visitatore.
- Non comprare codice clonato: lo sconsiglia anche il video.

## Il video, in sintesi

"How to Build a Video Streaming App like Netflix" di Dennis Babych (27 marzo 2023). Dieci passi: a chi serve, valore in una nicchia, concorrenti, percorso dell'utente, versione minima pubblicata in fretta, ciclo di feedback, interfaccia semplice, tecnologia adatta, area admin, analisi dei dati. Racconta di una prima versione da 3.000 dollari con cui un cliente ne ha raccolti 150.000: è un caso scelto da lui. Il video è anche pubblicità alla sua agenzia, quindi i prezzi che cita sono i suoi.

A te restano i passi 1, 2 e 6: pubblico, nicchia e feedback. Gli altri sono fatti.
