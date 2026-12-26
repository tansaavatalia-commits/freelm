import { useTr } from "#i18n";
import { getTr } from "@/i18n/server";
import Image from "next/image";
import Link from "next/link";
import { getViewer } from "@/server/auth";
import { withActor } from "@/server/db";
import { continueWatching, currentSeason, heroes, rails, recentEpisodes, type Card, type Continue, type Hero, type HomeKey, type RecentEpisode } from "@/server/catalog";
import { forUser } from "@/server/recommend";
import { feed, latestReviews, type Activity, type Review } from "@/server/community";
import type { Lang } from "@/i18n/core";
import { memo } from "@/server/memo";
import { env } from "@/server/env";
import { sponsorFor } from "@/server/revenue";
import { SponsorCard } from "@/components/offers";
import { AnimeCard, artUrl, Avatar, Empty, JsonLd, Poster, Rail, Section, Thumb, UserName, vertical, WatchRail } from "@/components/ui";
import { HeroStage } from "@/components/hero";
import { RailScroller } from "@/components/rail";
import { Icon } from "@/components/icons";
import { ActivityLine } from "@/components/community";
import { FORMAT, SEASON, ago, clock, fmtDate, plural } from "@/lib/labels";
import { GUIDES } from "@/content/guides";
import { clip } from "@/lib/text";

const PICKS = ["complete-anime-series-free", "gundam-where-to-start", "short-anime-for-a-weekend", "what-is-isekai-where-to-start"];
type Sec = { key: HomeKey; title: string };
/** Dati uguali per tutti: calcolati una volta al minuto come visitatore anonimo. */
const publicHome = (lang: Lang) => memo(`home:${lang}`, 60, () => withActor(null, async (tx) => {
  const sections = await tx.many<Sec>("select key,title from home_sections where is_enabled order by position,key");
  const on = new Set(sections.map((s) => s.key)), lists: Partial<Record<HomeKey, Card[]>> = {};
  for (const k of ["featured", "season", "weekly", "watchable", "watch_ita", "watch_new", "watch_full", "popular", "latest", "upcoming"] as const) if (on.has(k)) lists[k] = await rails[k === "watch_ita" && lang === "en" ? "watch_eng" : k](tx);
  return { sections, lists, heroes: await heroes(tx, lang), recent: on.has("recent_episodes") ? await recentEpisodes(tx) : [] };
}));

export default async function Home({ searchParams }: PageProps<"/">) { const tr = await getTr();
  const v = await getViewer(), [pub, sponsor] = await Promise.all([publicHome(tr.lang), sponsorFor(v, "HOME")]);
  const has = (k: HomeKey) => pub.sections.some((s) => s.key === k);
  const mine = v ? await withActor(v, async (tx) => ({ cont: has("continue") ? await continueWatching(tx) : [], list: has("my_list") ? await rails.my_list(tx) : [], rec: has("for_you") ? await forUser(tx) : null })) : null;
  const community = has("community") ? { reviews: await latestReviews(v, 3), feed: await feed(v, "all", 6) } : null;
  return (
    <>
      <h1 className="sr-only">{tr("ANIMENITROX: anime in streaming gratis e legale")}</h1>
      {(await searchParams).account === "eliminato" && <p role="status" className="wrap py-3 text-mint">{tr("Il tuo account e i dati collegati sono stati eliminati.")}</p>}
      <HeroStage slides={pub.heroes.map((h) => ({ key: h.slug, title: h.title, video: h.thumb, art: h.banner_url ?? artUrl(h.slug, h.genres, "banner"), node: <HeroSlide h={h} first={h === pub.heroes[0]} /> }))} />
      <SponsorCard s={sponsor} className="mx-auto mt-10 w-[min(100%-2rem,56rem)]" />
      {pub.sections.map(({ key, title }) => {
        const items = pub.lists[key] ?? [];
        switch (key) {
          case "continue": return mine?.cont.length ? <Section key={key} title={title}><ContinueRail items={mine.cont} /></Section> : null;
          case "my_list": return mine?.list.length ? <Section key={key} title={title} href="/libreria"><Rail items={mine.list} label={title} /></Section> : null;
          case "for_you": return mine?.rec?.items.length ? <Section key={key} title={title} note={mine.rec.because ? tr("Perché ti è piaciuto {0}", mine.rec.because) : tr("Aggiungi titoli e voti per affinare i consigli")} href="/ai" hrefLabel={tr("Chiedi altro")}><Rail items={mine.rec.items} label={title} /></Section>
            : v ? null : <Section key={key} title={title}><div className="wrap"><Invite /></div></Section>;
          case "recent_episodes": return pub.recent.length ? <Section key={key} title={title} href="/calendario" hrefLabel={tr("Calendario")}><RecentGrid items={pub.recent} /></Section> : null;
          case "weekly": return items.length ? <Section key={key} title={title} note={tr("Conta visioni, liste e voti della community negli ultimi 7 giorni")}><RailScroller label={title} className="auto-cols-[min(42vw,11.5rem)]">{items.map((a, i) => <AnimeCard key={a.id} a={{ ...a, watchable: false }} rank={i + 1} />)}</RailScroller></Section> : null;
          case "season": { const c = currentSeason(); return items.length ? <Section key={key} title={title} note={`${tr(SEASON[c.season])} ${c.year}`} href={`/catalogo?anno=${c.year}&stagione=${c.season}`}><Rail items={items} label={title} /></Section> : null; }
          case "community": return community ? <Section key={key} title={title} href="/community" hrefLabel={tr("Entra")}><Community reviews={community.reviews} feed={community.feed} /></Section> : null;
          case "watchable": case "watch_ita": case "watch_new": case "watch_full": return items.length ? <Section key={key} title={title} href={{ watchable: "/guarda", watch_ita: tr.lang === "it" ? "/guarda?vista=italiano" : "/guarda?vista=dub_inglese", watch_new: "/guarda?vista=novita", watch_full: "/guarda?vista=intere" }[key]}><WatchRail items={items} label={title} /></Section> : null;
          default: { const href = { featured: undefined, popular: "/catalogo", latest: "/catalogo?ordina=recenti", upcoming: "/catalogo?stato=UPCOMING" }[key];
            return items.length ? <Section key={key} title={title} href={href}><Rail items={items} label={title} /></Section> : null; }
        }
      })}
      <Section title={tr("Guide agli anime")} href="/guides"><ul lang="en" className="wrap grid gap-x-10 gap-y-5 md:grid-cols-2">{GUIDES.filter((g) => PICKS.includes(g.slug)).map((g) => <li key={g.slug} className="border-t border-line pt-4"><h3 className="text-lg font-semibold leading-snug"><Link href={`/guides/${g.slug}`} className="hover:text-koi" prefetch={false}>{g.title}</Link></h3><p className="mt-1.5 text-mist">{g.description}</p></li>)}</ul></Section>
      <JsonLd data={{ "@context": "https://schema.org", "@type": "WebSite", name: "ANIMENITROX", url: env().APP_URL, inLanguage: tr.lang, potentialAction: { "@type": "SearchAction", target: `${env().APP_URL}/catalogo?q={search_term_string}`, "query-input": "required name=search_term_string" } }} />
    </>
  );
}
function HeroSlide({ h, first }: { h: Hero; first: boolean }) { const tr = useTr();
  const v = vertical(h.title_original, 12);
  return (
    <div className="relative size-full">
      {h.banner_url ? <Image src={h.banner_url} alt="" fill sizes="100vw" preload={first} className="object-cover" />
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={artUrl(h.slug, h.genres, "banner")} alt="" className="size-full object-cover" fetchPriority={first ? "high" : "low"} />}
      <div className="absolute inset-0 bg-[linear-gradient(to_top,var(--color-abyss)_4%,rgb(6_20_26/.88)_40%,rgb(6_20_26/.72)_56%,transparent_84%)] lg:bg-[linear-gradient(to_top,var(--color-abyss),transparent_38%),linear-gradient(to_right,rgb(6_20_26/.9),rgb(6_20_26/.55)_38%,transparent_64%)]" />
      <div className="wrap absolute inset-x-0 bottom-20 flex items-end justify-between gap-10 lg:bottom-28">
        <div className="min-w-0 max-w-2xl animate-rise">
          {h.thumb && h.watch_id ? <Link href={`/guarda/${h.watch_id}`} tabIndex={-1} aria-hidden className="mb-4 block max-w-[min(24rem,42svh)] lg:hidden"><Thumb video={h.thumb} slug={h.slug} genres={h.genres} big priority={first} sizes="(max-width:1023px) 92vw, 1px" /></Link> : null}
          {h.kicker && <p className="mb-3 font-semibold text-mint">{tr(h.kicker)}</p>}
          <h2 className="display text-[clamp(2.1rem,5.2vw,4.25rem)] [overflow-wrap:anywhere]">{h.title}</h2>
          <p className="mt-3 flex flex-wrap gap-x-3 text-mist">{h.score !== null && <span className="flex items-center gap-1 text-gold"><Icon name="star" size={16} fill />{h.score.toFixed(1)}</span>}<span>{tr(FORMAT[h.format])}</span>{h.year && <span>{h.year}</span>}{h.episode_count && <span>{plural(h.episode_count, tr("episodio"), tr("episodi"), tr.lang)}</span>}<span className="max-sm:hidden">{h.genres.join(", ")}</span></p>
          <p className="mt-4 line-clamp-2 max-w-xl text-paper/90 sm:line-clamp-3 sm:text-lg">{h.tagline || clip(h.description, 240)}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            {h.watch_id ? <Link href={`/guarda/${h.watch_id}`} className="btn btn-koi"><Icon name="play" size={18} />{tr("Guarda ora")}</Link> : null}
            <Link href={`/anime/${h.slug}`} className={`btn ${h.watch_id ? "btn-ghost" : "btn-koi"}`}>{h.watch_id ? tr("Scheda") : tr("Apri la scheda")}</Link>
          </div>
        </div>
        {h.thumb && h.watch_id ? <Link href={`/guarda/${h.watch_id}`} tabIndex={-1} aria-hidden className="group relative mb-8 hidden w-[min(38vw,34rem)] shrink-0 lg:block"><Thumb video={h.thumb} slug={h.slug} genres={h.genres} big priority={first} sizes="38vw" className="rounded-lg shadow-2xl" /><span className="absolute inset-0 grid place-items-center"><span className="grid size-16 place-items-center rounded-full bg-koi text-koi-ink transition-transform group-hover:scale-110"><Icon name="play" size={30} /></span></span></Link>
        : v && <span aria-hidden lang="ja" className="tategaki hidden max-h-[32rem] text-[clamp(3rem,5.4vw,5.5rem)] leading-none text-paper [text-shadow:0_4px_40px_rgb(6_20_26/.6)] lg:block">{v}</span>}
      </div>
    </div>
  );
}
const ContinueRail = ({ items }: { items: Continue[] }) => { const tr = useTr(); return (
  <RailScroller label={tr("Continua a guardare")} className="auto-cols-[min(76vw,19rem)]">{items.map((c) => { const pct = Math.min(100, (c.position_sec / c.duration_sec) * 100); return (
    <Link key={c.episode_id} href={`/guarda/${c.episode_id}`} className="group flex items-center gap-3 overflow-hidden rounded-lg bg-deep pr-3 hover:bg-tide">
      <div className="@container relative w-20 shrink-0"><Poster slug={c.slug} title={c.title} genres={[]} src={c.poster_url} className="!rounded-none" /><span className="absolute inset-0 grid place-items-center bg-abyss/35 opacity-0 transition-opacity group-hover:opacity-100"><Icon name="play" size={28} /></span></div>
      <div className="min-w-0 flex-1 py-3"><p className="truncate font-semibold">{c.title}</p><p className="truncate text-sm text-mist">{tr("Ep.")} {c.number}{c.episode_title && ` · ${c.episode_title}`}</p>
        <div className="mt-3 h-1 rounded bg-line"><div className="h-full rounded bg-koi" style={{ width: `${pct}%` }} /></div><p className="mt-1.5 text-xs text-mist">{c.position_sec ? tr("{0} rimanenti", clock(c.duration_sec - c.position_sec)) : tr("Prossimo episodio")}</p></div>
    </Link>); })}</RailScroller>
); };
const RecentGrid = ({ items }: { items: RecentEpisode[] }) => { const tr = useTr(); return (
  <ul className="wrap grid grid-cols-1 gap-x-8 sm:grid-cols-2 xl:grid-cols-4">{items.map((e) => <li key={e.id} className="border-b border-line/60">
    <Link href={e.playable ? `/guarda/${e.id}` : `/anime/${e.slug}?stagione=${e.season}#episodi`} prefetch={false} className="group flex items-center gap-3 py-2.5">
      <div className="@container w-11 shrink-0"><Poster slug={e.slug} title={e.anime_title} genres={e.genres} src={e.poster_url} sizes="44px" className="!rounded" /></div>
      <div className="min-w-0"><p className="truncate font-semibold group-hover:text-koi">{e.anime_title}</p><p className="truncate text-sm text-mist">{e.season > 1 ? `S${e.season} ` : ""}{tr("Ep.")} {e.number}{e.title && !/^Episode \d+$/.test(e.title) ? ` · ${e.title}` : ""}</p><p className="text-sm text-mist"><time dateTime={e.aired_at.toISOString()} title={fmtDate(e.aired_at, tr.lang)}>{ago(e.aired_at, tr.lang)}</time>{e.playable && <span className="ml-2 text-mint">{tr("Guardabile")}</span>}</p></div>
    </Link></li>)}</ul>
); };
const Invite = () => { const tr = useTr(); return <div className="flex flex-col items-start gap-4 rounded-lg bg-deep p-6 sm:flex-row sm:items-center sm:justify-between"><p className="max-w-xl">{tr("Con un account gratuito salvi gli episodi visti, dai voti e ricevi consigli basati sui tuoi gusti. Intanto puoi chiedere un titolo a parole tue.")}</p><div className="flex flex-wrap gap-3"><Link href="/registrati" className="btn btn-koi">{tr("Crea un account")}</Link><Link href="/ai" className="btn btn-line">{tr("Chiedi un consiglio")}</Link></div></div>; };
function Community({ reviews, feed: acts }: { reviews: Review[]; feed: Activity[] }) { const tr = useTr();
  if (!reviews.length && !acts.length) return <div className="wrap"><Empty title={tr("Ancora nessuna recensione")}>{tr("Hai appena finito una serie?")} <Link className="link" href="/catalogo">{tr("Cercala nel catalogo")}</Link> {tr("e raccontala per primo.")}</Empty></div>;
  return <div className="wrap grid gap-8 lg:grid-cols-[2fr_1fr]">
    <div className="grid content-start gap-5">{reviews.map((r) => <article key={r.id} className="border-l-2 border-koi pl-4"><p className="flex items-center gap-2 text-sm text-mist"><Avatar name={r.display_name} hue={r.avatar_hue} url={r.avatar_url} size={24} /><UserName a={r} /> {tr("su")} <Link href={`/anime/${r.anime_slug}`} className="link">{r.anime_title}</Link><span className="text-gold">{r.score}/10</span></p><h3 className="mt-2 font-semibold">{r.title}</h3><p className="mt-1 line-clamp-3 text-mist">{r.has_spoiler ? tr("Questa recensione contiene spoiler.") : r.body}</p></article>)}</div>
    <ul className="grid content-start gap-3">{acts.map((a) => <ActivityLine key={a.id} a={a} />)}</ul>
  </div>;
}
