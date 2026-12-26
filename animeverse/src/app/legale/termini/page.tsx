import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Legal, Owner } from "@/components/legal";
export const metadata: Metadata = { title: "Termini", alternates: { canonical: "/legale/termini" } };
export default async function Terms() {
  await connection();
  return <Legal title="Termini di utilizzo"><h2 className="!mt-0">Chi gestisce il sito</h2><Owner />
    <h2>Il servizio</h2><p>ANIMENITROX è un catalogo con community. Trasmette solo i video per cui esiste una licenza registrata; per gli altri titoli indica le piattaforme ufficiali, che sono servizi indipendenti.</p>
    <h2>Il tuo account</h2><p>Serve avere almeno 14 anni. Tieni riservata la password: rispondi di ciò che avviene con il tuo accesso.</p>
    <h2>Cosa pubblichi</h2><p>I testi restano tuoi; ci autorizzi a mostrarli sul sito finché non li elimini. Non sono ammessi insulti, spam, contenuti illegali e link a copie non autorizzate. La moderazione può rimuovere contenuti e sospendere account; puoi contestare la decisione scrivendo al contatto qui sopra.</p>
    <h2>Premium</h2><p>L&apos;abbonamento si rinnova in automatico fino alla disdetta, che puoi fare in ogni momento dalla pagina <Link className="link" href="/premium">Premium</Link>. Resta attivo fino alla fine del periodo pagato. I consumatori hanno 14 giorni per recedere dal primo acquisto, scrivendo al contatto qui sopra. Premium non promette titoli specifici.</p>
    <h2>Video</h2><p>Puoi guardarli per uso personale. Alcuni sono disponibili solo in certi Paesi o per un periodo, secondo la licenza. Le opere con licenza aperta seguono la loro licenza, indicata sotto il player.</p>
    <h2>Link affiliati e sponsor</h2><p>Alcuni link ci fanno ricevere una commissione: sono segnalati. I contenuti sponsorizzati sono sempre etichettati e non influenzano voti, classifiche e consigli.</p></Legal>;
}
