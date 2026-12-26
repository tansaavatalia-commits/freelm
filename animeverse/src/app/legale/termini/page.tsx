import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Legal, Owner } from "@/components/legal";
export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Termini"), alternates: { canonical: "/legale/termini" } }; }
export default async function Terms() { const tr = await getTr();
  await connection();
  return <Legal title={tr("Termini di utilizzo")}><h2 className="!mt-0">{tr("Chi gestisce il sito")}</h2><Owner />
    <h2>{tr("Il servizio")}</h2><p>{tr("ANIMENITROX è un catalogo con community. Trasmette solo i video per cui esiste una licenza registrata; per gli altri titoli indica le piattaforme ufficiali, che sono servizi indipendenti.")}</p>
    <h2>{tr("Il tuo account")}</h2><p>{tr("Serve avere almeno 14 anni. Tieni riservata la password: rispondi di ciò che avviene con il tuo accesso.")}</p>
    <h2>{tr("Cosa pubblichi")}</h2><p>{tr("I testi restano tuoi; ci autorizzi a mostrarli sul sito finché non li elimini. Non sono ammessi insulti, spam, contenuti illegali e link a copie non autorizzate. La moderazione può rimuovere contenuti e sospendere account; puoi contestare la decisione scrivendo al contatto qui sopra.")}</p>
    <h2>{tr("Premium")}</h2><p>{tr("L'abbonamento si rinnova in automatico fino alla disdetta, che puoi fare in ogni momento dalla pagina")} <Link className="link" href="/premium">{tr("Premium")}</Link>{tr(". Resta attivo fino alla fine del periodo pagato. I consumatori hanno 14 giorni per recedere dal primo acquisto, scrivendo al contatto qui sopra. Premium non promette titoli specifici.")}</p>
    <h2>{tr("Video")}</h2><p>{tr("Puoi guardarli per uso personale. Alcuni sono disponibili solo in certi Paesi o per un periodo, secondo la licenza. Le opere con licenza aperta seguono la loro licenza, indicata sotto il player.")}</p>
    <h2>{tr("Pubblicità e sponsor")}</h2><p>{tr("Il sito si sostiene con la pubblicità. Annunci e contenuti sponsorizzati sono sempre etichettati e non influenzano voti, classifiche e consigli.")}</p></Legal>;
}
