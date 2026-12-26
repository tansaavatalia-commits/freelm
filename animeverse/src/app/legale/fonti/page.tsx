import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import { connection } from "next/server";
import { withSystem } from "@/server/db";
import { Legal } from "@/components/legal";
import { plural } from "@/lib/labels";
export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Fonti e licenze"), description: tr("Da dove vengono dati, trame e video."), alternates: { canonical: "/legale/fonti" } }; }
export default async function Sources() { const tr = await getTr();
  await connection();
  const lic = await withSystem((tx) => tx.many<{ name: string; holder: string; attribution: string; proof_url: string | null; n: number }>("select l.name,l.holder,l.attribution,l.proof_url,count(*)::int n from licenses l join video_sources s on s.license_id=l.id where l.revoked_at is null and l.kind in ('OPEN','EMBED') and s.is_active group by l.id order by l.name"));
  const A = ({ href, children }: { href: string; children: string }) => <a className="link" href={href} rel="noopener noreferrer" target="_blank">{children}</a>;
  return <Legal title={tr("Fonti e licenze")}><h2 className="!mt-0">{tr("Dati del catalogo")}</h2><ul><li><A href="https://www.wikidata.org/">{tr("Wikidata")}</A>{tr(", pubblico dominio (CC0): titoli, date, studi, generi, identificativi.")}</li><li><A href="https://it.wikipedia.org/">{tr("Wikipedia in italiano")}</A>, <A href="https://creativecommons.org/licenses/by-sa/4.0/deed.it">{tr("CC BY-SA 4.0")}</A>{tr(": trame, con link alla voce in ogni scheda. I testi possono essere accorciati e restano sotto la stessa licenza.")}</li><li><A href="https://www.tvmaze.com/">{tr("TVmaze")}</A>, <A href="https://creativecommons.org/licenses/by-sa/4.0/deed.it">{tr("CC BY-SA 4.0")}</A>{tr(": calendario ed elenco degli episodi.")}</li></ul>
    <h2>{tr("Immagini")}</h2><p>{tr("Le illustrazioni sono originali, generate da ANIMENITROX. Per gli episodi che si guardano da YouTube mostriamo l'anteprima ufficiale del video, senza modificarla. Non usiamo altre locandine o fotogrammi senza autorizzazione; quando un titolare ce la concede, il credito è nella scheda.")}</p>
    <h2>{tr("Video")}</h2><p>{tr("Trasmettiamo contenuti con licenza ed episodi che i titolari pubblicano gratis sui propri canali YouTube, con il player di YouTube. Non ospitiamo copie di quei video: se il titolare li toglie, spariscono anche qui.")}</p>{lic.length ? <ul>{lic.map((l) => <li key={l.name}>{l.proof_url ? <A href={l.proof_url}>{l.name}</A> : l.name}, {l.holder}. {l.attribution} ({plural(l.n, tr("video"), tr("video"), tr.lang)})</li>)}</ul> : <p>{tr("Al momento non ci sono video pubblicati.")}</p>}
    <h2>{tr("Voti")}</h2><p>{tr("Sono quelli degli utenti di ANIMENITROX. Non importiamo punteggi da altri siti. L'ordine «più popolari» parte dalla notorietà del titolo su Wikidata e si aggiorna con l'uso reale.")}</p></Legal>;
}
