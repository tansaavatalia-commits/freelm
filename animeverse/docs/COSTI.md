# Quanto costa mettere online ANIMENITROX

Prezzi letti il 25 dicembre 2026. Ricontrollali prima di pagare.

Il sito pesa poco: sotto 48 visite insieme usava circa 270 MB di memoria, e il database occupa 33 MB su disco. I video li trasmette YouTube, quindi non si paga il loro traffico.

| | Railway | Render | Server Hetzner |
|---|---|---|---|
| **Al mese** | circa 5–10 $ (stima) | da circa 14 $ | 5,99 € + IVA, ma oggi esaurito; 11,99 € + IVA il modello da 2 GB |
| **Come si paga** | 5 $ fissi che coprono i primi 5 $ di consumo, poi a consumo | Sito 7 $, database 6 $, spazio 0,30 $ al GB | Fisso |
| **Chi fa manutenzione** | Loro | Loro | Noi: aggiornamenti, sicurezza, backup |
| **Rischio** | Il conto sale con le visite: va messo un limite di spesa | 512 MB di memoria: pochi se le visite crescono, il gradino dopo costa 25 $ | Se si rompe, tocca a noi |

- **Consumi di Railway:** memoria 10 $ al GB, processore 20 $ per vCPU, traffico 0,05 $ al GB, disco 0,15 $ al GB. La stima considera circa 0,5 GB di memoria fra sito e database.
- **Vercel gratis non va bene:** il piano gratuito vieta i siti che guadagnano. A pagamento parte da 20 $ e il database è a parte.
- **Dominio .com (scelto: animenitrox.com, libero il 26 dicembre 2026):** OVHcloud 8,49 € il primo anno e 14,29 € dal secondo, più IVA. Hostinger 33,99 € per 3 anni pagati subito, poi 16,99 € l'anno.
- **Dominio .it:** OVHcloud 2,99 € il primo anno e 8,99 € dal secondo; Aruba 3,99 € e poi 11,99 €. Tutto più IVA. Attenzione a Register.it: gratis il primo anno, poi circa 60 € più IVA.

## Hostinger

Va bene il **VPS KVM 1**: 5,49 € al mese in offerta (listino 17,99 €), 4 GB di memoria, 50 GB di disco, backup settimanali, rimborso entro 30 giorni.

- L'offerta si paga in anticipo per 24 mesi: circa 132 €, IVA da controllare nel carrello.
- Al rinnovo sale: circa 12 $ al mese secondo siti terzi.
- È un server nostro: aggiornamenti e sicurezza toccano a noi.
- L'hosting web economico non basta: servono Node.js e PostgreSQL.

## Consiglio

**Hostinger KVM 1 più il dominio animenitrox.com**, se vuoi andare avanti per almeno due anni: prezzo fisso, memoria abbondante, e il sito è già pronto per un server con Docker. **Railway** se preferisci pagare mese per mese e poter smettere: 5–10 $ al mese.

Da verificare se si sceglie Railway: creazione dei ruoli e delle estensioni sul loro PostgreSQL, spazio persistente per i file caricati, attività pianificate.

## Fonti

[Railway](https://docs.railway.com/reference/pricing/plans) · [Render](https://render.com/pricing) · [Hetzner](https://www.hetzner.com/cloud/cost-optimized) e [modelli da 2 GB](https://costgoat.com/pricing/hetzner) · [Hostinger](https://www.hostinger.com/it/vps-hosting), [domini Hostinger](https://www.hostinger.com/it/registrazione-dominio), [.com di OVHcloud](https://www.ovhcloud.com/it/domains/tld/com) e [rinnovo](https://host-compass.com/en/blog/hostinger-vps-pricing) · [regole Vercel](https://vercel.com/docs/limits/fair-use-guidelines) · [dominio OVHcloud](https://www.ovhcloud.com/it/domains/tld/it) · [dominio Aruba](https://hosting.aruba.it/domini/gtld/it) · [confronto .it](https://acquistadominio.com/dominio-it)
