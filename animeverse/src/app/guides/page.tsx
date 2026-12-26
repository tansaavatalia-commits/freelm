import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { GUIDES, TOPICS } from "@/content/guides";
import { Ad } from "@/components/offers";
import { PageHead } from "@/components/ui";
import { getViewer } from "@/server/auth";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Guide agli anime"), description: tr("Da dove iniziare, in che ordine guardare le serie e cosa vedere gratis fino all'ultimo episodio."), alternates: { canonical: "/guides" } }; }
export default async function Guides() { const tr = await getTr();
  return <><PageHead title={tr("Guide agli anime")}><p>{tr("Da dove iniziare, in che ordine guardare le serie e cosa vedere gratis fino all'ultimo episodio.")}{tr.lang === "it" && ` ${tr("Le guide sono scritte in inglese.")}`}</p></PageHead>
    <div className="wrap grid gap-12">{TOPICS.map((t) => <section key={t} aria-label={tr(TOPIC[t])}><h2 className="display mb-4 text-xl sm:text-2xl">{tr(TOPIC[t])}</h2>
      <ul lang="en" className="grid gap-x-10 gap-y-6 md:grid-cols-2">{GUIDES.filter((g) => g.topic === t).map((g) => <li key={g.slug} className="border-t border-line pt-4"><h3 className="text-lg font-semibold leading-snug"><Link href={`/guides/${g.slug}`} className="hover:text-koi">{g.title}</Link></h3><p className="mt-1.5 text-mist">{g.description}</p></li>)}</ul></section>)}</div>
    <Ad v={await getViewer()} /></>;
}
const TOPIC = { "Lists": "Liste pronte", "Where to start": "Da dove iniziare", "Watch order": "Ordine di visione", "Classics": "Classici", "Basics": "Le basi" } as const;
