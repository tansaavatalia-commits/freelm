import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { adSpot, blocks, GUIDES, slugsIn, spans, words, type Block } from "@/content/guides";
import { Ad } from "@/components/offers";
import { JsonLd, WatchCard } from "@/components/ui";
import { getViewer } from "@/server/auth";
import { withActor } from "@/server/db";
import { cardsBySlug } from "@/server/catalog";
import { env } from "@/server/env";
import { fmtDate } from "@/lib/labels";
import { youtubeThumb } from "@/lib/youtube";

type P = PageProps<"/guides/[slug]">;
const find = async (p: P["params"]) => { const { slug } = await p; return GUIDES.find((g) => g.slug === slug); };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const g = await find(params);
  return g ? { title: g.title, description: g.description, alternates: { canonical: `/guides/${g.slug}` }, openGraph: { type: "article", title: g.title, description: g.description, publishedTime: g.date } } : {};
}
const Text = ({ t }: { t: string }) => spans(t).map((s, i) => s.href ? <Link key={i} href={s.href} className="link">{s.text}</Link> : s.bold ? <strong key={i} className="font-semibold text-paper">{s.text}</strong> : s.em ? <em key={i}>{s.text}</em> : <Fragment key={i}>{s.text}</Fragment>);

export default async function GuidePage({ params }: P) { const tr = await getTr();
  const g = await find(params);
  if (!g) notFound();
  const v = await getViewer(), cards = await withActor(v, (tx) => cardsBySlug(tx, slugsIn(g))), body = blocks(g.body);
  const mid = adSpot(body), more = GUIDES.filter((x) => x !== g).sort((a, b) => Number(b.topic === g.topic) - Number(a.topic === g.topic)).slice(0, 4);
  const show = (b: Block) => {
    if (b.kind === "watch") { const items = b.slugs.flatMap((s) => cards.get(s) ?? []); return items.length ? <ul lang={tr.lang} className={`my-7 grid gap-x-4 gap-y-6 ${items.length > 1 ? "grid-cols-2 md:grid-cols-3" : "max-w-sm"}`}>{items.map((a) => <li key={a.id}><WatchCard a={a} /></li>)}</ul> : null; }
    if (b.kind === "h2") return <h2 className="display mb-3 mt-11 text-xl sm:text-2xl">{b.text}</h2>;
    if (b.kind === "p") return <p className="mt-4 max-w-[68ch]"><Text t={b.text} /></p>;
    const L = b.kind; return <L className={`mt-4 grid max-w-[68ch] gap-2 pl-5 ${L === "ul" ? "list-disc" : "list-decimal"} marker:text-mist`}>{b.items.map((i) => <li key={i}><Text t={i} /></li>)}</L>;
  };
  const image = [...cards.values()].find((a) => a.watch?.thumb)?.watch?.thumb;
  return <article className="wrap pt-8 sm:pt-12"><div className="mx-auto max-w-3xl">
    <nav aria-label={tr("Percorso")} className="text-sm"><Link href="/guides" className="link">{tr("Guide agli anime")}</Link></nav>
    <div lang="en" className="text-lg leading-relaxed text-paper/90">
      <h1 className="display mt-4 text-3xl leading-tight text-paper sm:text-4xl">{g.title}</h1>
      <p className="mt-4 text-mist">{g.description}</p>
      <p lang={tr.lang} className="mt-3 text-sm text-mist"><time dateTime={g.date}>{fmtDate(g.date, tr.lang)}</time>, {tr("{0} minuti di lettura", Math.max(2, Math.round(words(g) / 220)))}</p>
      {body.map((b, i) => <Fragment key={i}>{i === mid && <Ad v={v} />}{show(b)}</Fragment>)}
      {mid === body.length && <Ad v={v} />}
    </div>
    <p className="mt-12 border-t border-line pt-4 text-sm text-mist">{tr("Testo scritto con l'aiuto dell'AI e confrontato con il nostro catalogo. Il numero di episodi sulle schede si aggiorna da solo. Hai trovato un errore?")} <Link href="/community" className="link">{tr("Scrivicelo nella community")}</Link>.</p>
    <section aria-label={tr("Altre guide")} className="mt-10"><h2 className="display mb-4 text-xl">{tr("Altre guide")}</h2><ul lang="en" className="grid gap-3 sm:grid-cols-2">{more.map((m) => <li key={m.slug}><Link href={`/guides/${m.slug}`} className="font-medium hover:text-koi">{m.title}</Link></li>)}</ul></section>
  </div>
    <JsonLd data={{ "@context": "https://schema.org", "@type": "Article", headline: g.title, description: g.description, datePublished: g.date, dateModified: g.date, inLanguage: "en", mainEntityOfPage: `${env().APP_URL}/guides/${g.slug}`, ...(image ? { image: [youtubeThumb(image, "hq720")] } : {}), author: { "@type": "Organization", name: "ANIMENITROX", url: env().APP_URL }, publisher: { "@type": "Organization", name: "ANIMENITROX", url: env().APP_URL } }} /></article>;
}
