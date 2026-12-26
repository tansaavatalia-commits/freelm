import { useTr } from "#i18n";
import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache, Fragment } from "react";
import { getViewer } from "@/server/auth";
import { cardsBySlug, getAnime, otherSlug, getEpisodes, type AnimeDetail, type EpisodeRow } from "@/server/catalog";
import { GUIDES, slugsIn, type Guide } from "@/content/guides";
import { getEntry, myLists } from "@/server/library";
import { similarTo } from "@/server/recommend";
import { commentsFor, discussions, reviewsFor } from "@/server/community";
import { aiEnabled } from "@/server/ai/client";
import { saveReview } from "@/actions/community";
import { withActor } from "@/server/db";
import { env } from "@/server/env";
import { memo } from "@/server/memo";
import { sponsorFor } from "@/server/revenue";
import { Ad, SponsorCard, Where } from "@/components/offers";
import { track } from "@/server/request";
import { artUrl, Area, Check, Empty, Field, JsonLd, Poster, Rail, Section, Select, Thumb, vertical, watchAmount } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form";
import { Comments, ReviewItem } from "@/components/community";
import { LibraryPanel, Summary } from "@/components/library";
import { Icon } from "@/components/icons";
import { FORMAT, SEASON, STATUS, fmtDate, langName, plural } from "@/lib/labels";
import { clip } from "@/lib/text";

type P = PageProps<"/anime/[slug]">;
const inGuides = () => memo("guide", 600, () => withActor(null, async (tx) => { const out = new Map<string, Guide[]>(); for (const g of GUIDES) for (const c of (await cardsBySlug(tx, slugsIn(g))).values()) out.set(String(c.id), [...(out.get(String(c.id)) ?? []), g]); return out; }));
const load = cache(async (slug: string) => (/^[a-z0-9-]{1,200}$/.test(slug) ? getAnime(await getViewer(), slug) : null));
export async function generateMetadata({ params }: P): Promise<Metadata> { const tr = await getTr();
  const a = await load((await params).slug);
  if (!a) return { title: tr("Titolo non trovato") };
  const description = clip(a.description || tr("{0}: {1}{2}. Episodi, voti, recensioni e dove guardarlo legalmente.", a.title, tr(FORMAT[a.format]), a.year ? tr(" del {0}", a.year) : ""), 158);
  return { title: `${a.title}${a.year ? ` (${a.year})` : ""}`, description, alternates: { canonical: `/anime/${a.slug}` }, openGraph: { title: a.title, description, type: "video.tv_show", url: `/anime/${a.slug}` } };
}
export default async function AnimePage({ params, searchParams }: P) { const tr = await getTr();
  const { slug } = await params, a = await load(slug);
  if (!a) { const o = await otherSlug(slug); if (o && o.slug !== slug) permanentRedirect(`/anime/${o.slug}`); notFound(); }
  const v = await getViewer(), s = Number((await searchParams).stagione);
  const [eps, entry, lists, similar, reviews, comments, threads, ai, sponsor] = await Promise.all([
    getEpisodes(v, a.id, Number.isInteger(s) ? s : undefined), getEntry(v, a.id), v ? myLists(v, a.id) : null, similarTo(v, a.id), reviewsFor(v, a.id), commentsFor(v, { animeId: a.id }), discussions(v, 5, a.id), aiEnabled(), sponsorFor(v, "ANIME"),
  ]);
  const guides = ((await inGuides()).get(String(a.id)) ?? []).toSorted((x, y) => slugsIn(x).length - slugsIn(y).length).slice(0, 2); // prima le guide più specifiche
  void track("anime_view", String(a.id));
  const start = eps.items.find((e) => e.playable && !e.completed) ?? eps.items.find((e) => e.playable), mine = v && reviews.find((r) => r.user_id === v.id), ja = vertical(a.title_original, 14), frame = a.poster_url ? null : a.watch?.thumb;
  const facts: [string, React.ReactNode][] = [
    [tr("Formato"), tr(FORMAT[a.format])], [tr("Stato"), tr(STATUS[a.status])], [tr("Uscita"), a.start_date && fmtDate(a.start_date, tr.lang)], [tr("Stagione"), a.season && a.year && <Link className="link" href={`/catalogo?anno=${a.year}&stagione=${a.season}`}>{tr(SEASON[a.season])} {a.year}</Link>],
    [tr("Episodi"), a.episode_count], [tr("Durata"), a.duration_min && `${a.duration_min} min`], [tr("Regia"), a.director], [tr("Studio"), a.studios.length > 0 && a.studios.map((x, i) => <span key={x.slug}>{i > 0 && ", "}<Link className="link" href={`/catalogo?studio=${x.slug}`}>{x.name}</Link></span>)],
    [tr("Audio"), a.audio_langs.map((c) => langName(c, tr.lang)).join(", ")], [tr("Sottotitoli"), a.subtitle_langs.map((c) => langName(c, tr.lang)).join(", ")], [tr("Età consigliata"), a.age_rating], [tr("Disponibilità"), a.territories.join(", ")], [tr("Titolo originale"), a.title_original && <span lang="ja">{a.title_original}</span>],
  ];
  return (
    <>
      <div className="relative">
        <div className="absolute inset-x-0 top-0 h-[26rem] overflow-hidden sm:h-[32rem]">
          {a.banner_url ? <Image src={a.banner_url} alt="" fill sizes="100vw" preload className="object-cover" />
            // eslint-disable-next-line @next/next/no-img-element
            : <img src={artUrl(a.slug, a.genres, "banner")} alt="" fetchPriority="high" className="size-full object-cover" />}
          <div className="absolute inset-0 bg-[linear-gradient(to_top,var(--color-abyss),rgb(6_20_26/.55)_55%,rgb(6_20_26/.25))]" />
          {ja && <span aria-hidden lang="ja" className="tategaki absolute right-[max(3.5rem,calc((100vw-90rem)/2+3.5rem))] top-8 hidden max-h-[26rem] text-6xl leading-none text-paper/90 xl:block">{ja}</span>}
        </div>
        <div className={`wrap relative grid gap-x-10 gap-y-6 ${frame ? "pt-6 sm:pt-28 md:grid-cols-[20rem_1fr] md:pt-44 lg:grid-cols-[28rem_1fr]" : "pt-44 sm:grid-cols-[13rem_1fr] sm:pt-56 lg:grid-cols-[16rem_1fr]"}`}>
          {frame ? <Link href={`/guarda/${start?.id ?? a.watch!.first_id}`} className="group relative block w-full max-w-xl self-end" aria-label={tr("Guarda {0}", a.title)}><Thumb video={frame} slug={a.slug} genres={a.genres} big priority sizes="(max-width:768px) 94vw, 448px" className="shadow-2xl" /><span aria-hidden className="absolute inset-0 grid place-items-center"><span className="grid size-14 place-items-center rounded-full bg-abyss/75 text-paper transition group-hover:bg-koi group-hover:text-abyss"><Icon name="play" size={26} /></span></span></Link>
          : <div className="@container w-36 sm:w-full"><Poster slug={a.slug} title={a.title} original={a.title_original} genres={a.genres} src={a.poster_url} priority sizes="256px" className="shadow-2xl" /></div>}
          <div className="min-w-0 self-end">
            <h1 className="display text-[clamp(1.9rem,4.6vw,3.5rem)] [overflow-wrap:anywhere] xl:max-w-[80%]">{a.title}</h1>
            <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-mist">{a.score !== null ? <span className="flex items-center gap-1.5 text-lg font-semibold text-gold"><Icon name="star" fill />{a.score.toFixed(1)}<span className="text-sm font-normal text-mist">({plural(a.score_count, tr("voto"), tr("voti"), tr.lang)})</span></span> : <span>{tr("Ancora senza voti")}</span>}<span>{tr(FORMAT[a.format])}</span>{a.year && <span>{a.year}</span>}<span className={a.status === "AIRING" ? "text-mint" : ""}>{tr(STATUS[a.status])}</span></p>
            <p className="mt-3 flex flex-wrap gap-2">{a.all_genres.map((g) => <Link key={g.slug} href={`/catalogo?genere=${g.slug}`} className="rounded bg-tide px-2.5 py-1 text-sm hover:bg-line">{g.name}</Link>)}</p>
            {a.watch && <p className="mt-4 font-semibold text-mint">{watchAmount(tr, a.watch.n, a.episode_count)} {tr("da guardare gratis")}{a.watch.dub ? tr(", doppiato in italiano") : a.watch.sub ? tr(", con sottotitoli in italiano") : a.watch.sub_en ? tr(", con sottotitoli in inglese") : a.watch.dub_en ? tr(", doppiato in inglese") : ""}</p>}
            <div className="mt-6 flex flex-wrap items-start gap-3">{start && <Link href={`/guarda/${start.id}`} className="btn btn-koi"><Icon name="play" size={18} />{start.position_sec ? tr("Riprendi ep. {0}", start.number) : a.format === "MOVIE" ? tr("Guarda") : tr("Guarda ep. {0}", start.number)}</Link>}{!start && a.links[0] && <a href={`/vai/piattaforma/${a.links[0].id}`} target="_blank" rel="noopener nofollow" className="btn btn-koi">{tr("Guarda su")} {a.links[0].platform}<Icon name="right" size={16} /></a>}<LibraryPanel key={`${entry.status}${entry.is_favorite}${entry.score}`} animeId={a.id} entry={entry} lists={lists && lists.map(({ id, title, has }) => ({ id, title, has }))} /></div>
          </div>
        </div>
      </div>
      <div className="wrap mt-12 grid items-start gap-x-12 gap-y-10 lg:grid-cols-[1fr_19rem]">
        <div className="min-w-0">
          <h2 className="sr-only">{tr("Trama")}</h2>
          {a.description ? <p className="max-w-prose whitespace-pre-line text-lg leading-relaxed">{a.description}</p> : <p className="text-mist">{tr("La trama in italiano non è ancora disponibile.")}</p>}
          {a.description_credit && <p className="mt-2 text-sm text-mist">{tr("Testo:")} {a.description_url ? <a className="link" href={a.description_url} rel="noopener noreferrer" target="_blank">{a.description_credit}</a> : a.description_credit}</p>}
          {ai && a.description.length > 400 && <Summary slug={a.slug} />}
          {a.trailer_url && youtube(a.trailer_url) && <iframe className="mt-8 aspect-video w-full max-w-2xl rounded-lg" src={`https://www.youtube-nocookie.com/embed/${youtube(a.trailer_url)}`} title={tr("Trailer di {0}", a.title)} loading="lazy" allow="fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" />}
          {guides.length > 0 && <p className="mt-6">{tr("Leggi anche:")} {guides.map((g, i) => <Fragment key={g.slug}>{i > 0 && ", "}<Link lang="en" href={`/guides/${g.slug}`} className="link">{g.title}</Link></Fragment>)}</p>}
          <Episodes a={a} eps={eps} />
        </div>
        <aside className="grid gap-8">
          <Where links={a.links} />
          <SponsorCard s={sponsor} />
          <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2.5">{facts.filter(([, x]) => x).map(([k, x]) => <div key={k} className="contents"><dt className="text-mist">{k}</dt><dd className="[overflow-wrap:anywhere]">{x}</dd></div>)}</dl>
          <p className="text-sm text-mist">{tr("Dati:")} {a.metadata_source}.{a.image_rights ? tr(" Immagini: {0}.", a.image_rights) : tr(" Illustrazione originale ANIMENITROX.")} <Link href="/legale/fonti" className="link">{tr("Fonti")}</Link></p>
        </aside>
      </div>
      {a.description.length > 200 && <Ad v={v} />}
      {similar.length > 0 && <Section title={tr("Se ti piace questo")}><Rail items={similar} label={tr("Titoli simili")} /></Section>}
      <div className="wrap mt-16 grid items-start gap-12 lg:grid-cols-2">
        <section id="recensioni" aria-labelledby="h-rec"><h2 id="h-rec" className="display mb-5 text-2xl">{tr("Recensioni")}</h2>
          {v && <details className="mb-8 rounded-lg bg-deep p-4"><summary className="font-semibold">{mine ? tr("Modifica la tua recensione") : tr("Scrivi una recensione")}</summary><ActionForm action={saveReview} className="mt-4 grid gap-4"><input type="hidden" name="animeId" value={a.id} /><Select label={tr("Voto")} name="score" options={Array.from({ length: 10 }, (_, i) => [String(10 - i), tr("{0} su 10", 10 - i)])} empty={tr("Scegli")} defaultValue={mine?.score ?? entry.score ?? ""} /><Field label={tr("Titolo")} name="title" maxLength={120} required defaultValue={mine?.title} /><Area label={tr("Recensione")} name="body" rows={7} required minLength={40} defaultValue={mine?.body} /><Check name="spoiler" label={tr("Contiene spoiler")} defaultChecked={mine?.has_spoiler} /><Submit>{tr("Pubblica")}</Submit></ActionForm></details>}
          {reviews.length ? reviews.map((r) => <ReviewItem key={r.id} r={r} v={v} />) : <Empty title={tr("Nessuna recensione")}>{!v && <><Link className="link" href={`/accedi?next=/anime/${a.slug}`}>{tr("Accedi")}</Link> {tr("e scrivi la prima.")}</>}</Empty>}</section>
        <section id="commenti" aria-labelledby="h-com"><h2 id="h-com" className="display mb-5 text-2xl">{tr("Commenti")}</h2>
          {threads.length > 0 && <ul className="mb-6 grid gap-1 rounded-lg bg-deep p-4"><li className="mb-1 text-sm text-mist">{tr("Discussioni su questo titolo")}</li>{threads.map((t) => <li key={t.id}><Link className="font-medium hover:text-koi" href={`/community/${t.id}`}>{t.title}</Link> <span className="text-sm text-mist">{plural(t.comment_count, tr("risposta"), tr("risposte"), tr.lang)}</span></li>)}</ul>}
          <Comments items={comments} v={v} target="animeId" id={a.id} next={`/anime/${a.slug}`} /></section>
      </div>
      <JsonLd data={schema(a)} />
    </>
  );
}
const youtube = (u: string) => u.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([\w-]{11})/)?.[1];
function Episodes({ a, eps }: { a: AnimeDetail; eps: Awaited<ReturnType<typeof getEpisodes>> }) { const tr = useTr();
  if (!eps.items.length) return a.format === "MOVIE" ? null : <section id="episodi" className="mt-12"><h2 className="display mb-3 text-2xl">{tr("Episodi")}</h2><p className="text-mist">{tr("L'elenco degli episodi non è ancora disponibile per questo titolo.")}</p></section>;
  return <section id="episodi" className="mt-12"><div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2"><h2 className="display text-2xl">{tr("Episodi")}</h2>
    {eps.seasons.length > 1 && <nav aria-label={tr("Stagioni")} className="flex w-full gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin] sm:flex-wrap">{eps.seasons.map((s) => <Link key={s.number} scroll={false} href={`/anime/${a.slug}?stagione=${s.number}#episodi`} aria-current={s.number === eps.current ? "true" : undefined} className="btn btn-line btn-sm shrink-0 aria-[current=true]:bg-paper aria-[current=true]:text-abyss">{s.title || (s.number ? tr("Stagione {0}", s.number) : tr("Extra"))}</Link>)}</nav>}</div>
    <ol className="max-h-[38rem] overflow-y-auto pr-1 [scrollbar-width:thin]">{eps.items.map((e) => <li key={e.id} className="border-b border-line/60"><Row e={e} a={a} /></li>)}</ol></section>;
}
function Row({ e, a }: { e: EpisodeRow; a: AnimeDetail }) { const tr = useTr();
  const pct = e.completed ? 100 : e.position_sec && e.progress_duration ? (e.position_sec / e.progress_duration) * 100 : 0, future = e.aired_at && e.aired_at > new Date();
  const body = <><span className="w-9 shrink-0 text-right text-lg tabular-nums text-mist">{e.number}</span>{e.playable && <Thumb video={e.thumb} slug={a.slug} genres={a.genres} sizes="128px" className="w-28 shrink-0 sm:w-32" />}<span className="min-w-0 flex-1"><span className="block truncate font-medium">{e.title || tr("Episodio {0}", e.number)}</span><span className="text-sm text-mist">{e.aired_at && `${future ? tr("Esce il ") : ""}${fmtDate(e.aired_at, tr.lang)}`}{e.duration_sec && tr(" · {0} min", Math.max(1, Math.round(e.duration_sec / 60)))}</span>{pct > 0 && <span className="mt-1.5 block h-1 max-w-40 rounded bg-line"><span className="block h-full rounded bg-koi" style={{ width: `${pct}%` }} /></span>}</span>
    {e.completed && <span className="text-mint"><Icon name="check" /><span className="sr-only">{tr("Visto")}</span></span>}{e.is_premium && <span className="rounded bg-gold px-1.5 py-0.5 text-xs font-bold text-abyss">{tr("Premium")}</span>}{e.playable && <Icon name="play" className="text-koi" />}</>;
  return e.playable ? <Link href={`/guarda/${e.id}`} prefetch={false} className="flex items-center gap-4 px-2 py-3 hover:bg-deep">{body}</Link> : <div className="flex items-center gap-4 px-2 py-3">{body}</div>;
}
const schema = (a: AnimeDetail) => ({
  "@context": "https://schema.org", "@type": a.format === "MOVIE" ? "Movie" : "TVSeries", name: a.title, alternateName: a.title_original ?? undefined, description: clip(a.description, 300) || undefined, url: `${env().APP_URL}/anime/${a.slug}`, image: `${env().APP_URL}${a.poster_url?.startsWith("/") ? a.poster_url : artUrl(a.slug, a.genres, "poster")}`,
  genre: a.all_genres.map((g) => g.name), datePublished: a.start_date ?? undefined, numberOfEpisodes: a.format === "MOVIE" ? undefined : (a.episode_count ?? undefined), director: a.director ? { "@type": "Person", name: a.director } : undefined, productionCompany: a.studios.map((s) => ({ "@type": "Organization", name: s.name })),
  aggregateRating: a.score !== null && a.score_count > 0 ? { "@type": "AggregateRating", ratingValue: a.score, ratingCount: a.score_count, bestRating: 10, worstRating: 1 } : undefined,
});
