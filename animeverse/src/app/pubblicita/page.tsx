import type { Metadata } from "next";
import { connection } from "next/server";
import { offer } from "@/server/revenue";
import { adRequest } from "@/actions/community";
import { ActionForm, Submit } from "@/components/form";
import { Area, Field, PageHead, Select } from "@/components/ui";

export const metadata: Metadata = { title: "Pubblicità", description: "Fai conoscere la tua fumetteria, fiera o negozio a chi guarda anime: gli spazi disponibili su ANIMENITROX.", alternates: { canonical: "/pubblicita" } };
const price = (n: number | null) => (n === null ? "Prezzo su richiesta" : `${n.toLocaleString("it-IT")} € al mese`);
export default async function Advertise() {
  await connection();
  const o = await offer(), spots = [["Homepage", "In alto nella pagina iniziale, subito sotto i titoli in evidenza.", o.home], ["Schede anime", "Accanto a trama ed episodi, dove si sceglie cosa guardare.", o.anime]] as const;
  return <><PageHead title="Pubblicità"><p>Hai una fumetteria, una fiera, un negozio o un progetto legato al Giappone? Qui trovi un pubblico di appassionati.</p></PageHead>
    <div className="wrap grid items-start gap-x-14 gap-y-10 lg:grid-cols-[1fr_1.2fr]"><div>
      <ul className="divide-y divide-line/60 border-y border-line/60">{spots.map(([t, d, p]) => <li key={t} className="py-5"><h2 className="text-lg font-semibold">{t}</h2><p className="mt-1 text-mist">{d}</p><p className="mt-2 font-semibold text-gold">{price(p)}</p></li>)}</ul>
      <h2 className="mt-8 text-lg font-semibold">Come funziona</h2>
      <p className="mt-2 text-mist">Ci mandi titolo, breve testo, immagine e link. L&apos;annuncio porta la scritta &quot;Sponsorizzato da&quot; e ti diciamo quante volte è stato visto e cliccato. Non usa cookie e non traccia le persone.</p>
      <p className="mt-3 text-mist">Non mettiamo annunci nelle pagine dove si guardano gli episodi. Non accettiamo scommesse, contenuti per adulti o siti con anime non autorizzati.</p></div>
      <section aria-labelledby="h-ric" className="rounded-lg bg-deep p-5 sm:p-7"><h2 id="h-ric" className="display text-xl">Chiedi uno spazio</h2>
        <ActionForm action={adRequest} resetOnOk className="mt-5 grid gap-4"><Field label="Nome dell'attività" name="business" autoComplete="organization" required maxLength={120} /><Field label="Email" name="email" type="email" autoComplete="email" required /><Field label="Sito o pagina social (facoltativo)" name="website" type="url" /><Select label="Spazio" name="placement" options={{ HOME: "Homepage", ANIME: "Schede anime", BOTH: "Tutti e due" }} /><Area label="Cosa vuoi promuovere e in che periodo" name="message" rows={4} maxLength={2000} /><Submit>Invia richiesta</Submit></ActionForm></section></div></>;
}
