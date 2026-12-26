import { useTr } from "#i18n";
import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getViewer } from "@/server/auth";
import { withActor } from "@/server/db";
import { getPlaybackEpisode, resolvePlayback } from "@/server/playback";
import { getAnime, getEpisodes } from "@/server/catalog";
import { commentsFor } from "@/server/community";
import { browserLang, clientCountry, track } from "@/server/request";
import { Player } from "@/components/player";
import { YouTubePlayer } from "@/components/youtube-player";
import { Comments } from "@/components/community";
import { PartyButton } from "@/components/party-button";
import { artUrl, isWhole } from "@/components/ui";
import { Icon } from "@/components/icons";

type P = PageProps<"/guarda/[id]">;
const load = cache(async (id: string) => (/^\d{1,9}$/.test(id) ? getPlaybackEpisode(Number(id)) : null));
export async function generateMetadata({ params }: P): Promise<Metadata> { const tr = await getTr();
  const e = await load((await params).id);
  return e ? { title: tr("{0}, episodio {1}", e.anime_title, e.number), description: tr("Guarda l'episodio {0} di {1}{2}.", e.number, e.anime_title, e.title ? `: ${e.title}` : ""), alternates: { canonical: `/guarda/${e.id}` } } : { title: tr("Episodio non trovato") };
}
export default async function Watch({ params }: P) { const tr = await getTr();
  const e = await load((await params).id);
  if (!e) notFound();
  const lang = await browserLang(), v = await getViewer(), here = `/guarda/${e.id}`, [play, eps, comments, a, progress] = await Promise.all([
    clientCountry().then((c) => resolvePlayback(v, e.id, c)), getEpisodes(v, e.anime_id, e.season), commentsFor(v, { episodeId: e.id }), getAnime(v, e.slug),
    v ? withActor(v, (tx) => tx.one<{ position_sec: number; duration_sec: number; completed: boolean }>("select position_sec,duration_sec,completed from watch_progress where user_id=app.uid() and episode_id=$1", [e.id])) : null,
  ]);
  if (play.ok) void track("play", String(e.id));
  const at = progress && progress.position_sec < progress.duration_sec * 0.92 ? progress.position_sec : 0;
  const pair = (x: number | null, y: number | null): [number, number] | null => (x !== null && y !== null ? [x, y] : null), label = tr("{0}Episodio {1}{2}", e.season > 1 ? `S${e.season} · ` : "", e.number, e.title ? `: ${e.title}` : "");
  return (
    <div className="mx-auto w-full max-w-[100rem] lg:px-8 lg:pt-6">
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_21rem]">
        <div className="min-w-0">
          {play.ok && play.kind === "youtube" ? <YouTubePlayer key={e.id} episodeId={e.id} versions={play.versions} title={e.anime_title} subtitle={label} art={artUrl(e.slug, e.genres, "banner")} startAt={at} signedIn={Boolean(v)}
            prefs={v ? { audio: v.prefs.audio, subtitles: v.prefs.subtitles, autoplay: v.prefs.autoplay } : { audio: lang === "it" ? "it" : "ja", subtitles: lang, autoplay: true }} lang={lang} prevHref={e.prev_id ? `/guarda/${e.prev_id}` : null} nextHref={e.next_id ? `/guarda/${e.next_id}` : null} />
            : play.ok ? <Player key={e.id} episodeId={e.id} src={play.url} kind={play.kind} title={e.anime_title} subtitle={label} art={artUrl(e.slug, e.genres, "banner")} startAt={at} signedIn={Boolean(v)}
            prefs={v ? { audio: v.prefs.audio, subtitles: v.prefs.subtitles, autoplay: v.prefs.autoplay, autoSkip: v.prefs.autoSkip } : { audio: "ja", subtitles: "it", autoplay: true, autoSkip: false }}
            intro={pair(e.intro_start, e.intro_end)} outro={pair(e.outro_start, e.outro_end)} prevHref={e.prev_id ? `/guarda/${e.prev_id}` : null} nextHref={e.next_id ? `/guarda/${e.next_id}` : null} />
            : <Unavailable reason={play.reason} next={here} slug={e.slug} genres={e.genres} links={a?.links ?? []} />}
          <div className="px-4 pt-5 lg:px-0">
            <div className="flex flex-wrap items-start justify-between gap-4"><div><p><Link href={`/anime/${e.slug}`} className="link font-semibold">{e.anime_title}</Link></p><h1 className="mt-1 text-2xl font-semibold">{label}</h1></div>{play.ok && play.partyAllowed && <PartyButton episodeId={e.id} />}</div>
            {play.ok && a?.watch && !isWhole(a.watch.n, a.episode_count) && <p data-testid="parziale" className="mt-3 max-w-prose text-mist">{tr("Qui")} {a.watch.n === 1 ? tr("c'è 1 episodio") : tr("ci sono {0} episodi", a.watch.n)}{a.episode_count ? ` su ${a.episode_count}` : ""}{tr(", quelli pubblicati gratis dal titolare.")} {a.links.length > 0 ? <Link className="link" href={`/anime/${e.slug}#dove`}>{tr("Dove continuare la serie")}</Link> : <Link className="link" href="/guarda?vista=intere">{tr("Guarda una serie intera")}</Link>}</p>}
            {e.synopsis && <p className="mt-3 max-w-prose text-mist">{e.synopsis}</p>}
            {play.ok && play.kind !== "youtube" && play.attribution && <p className="mt-3 text-sm text-mist">{tr("Licenza:")} {play.attribution}</p>}
            {play.ok && play.kind !== "youtube" && <details className="mt-3 text-sm text-mist"><summary>{tr("Scorciatoie da tastiera")}</summary><p className="mt-1">{tr("Spazio o K pausa, J e L 10 secondi, frecce 5 secondi, M audio, C sottotitoli, F schermo intero, Maiusc+N prossimo episodio.")}</p></details>}
          </div>
        </div>
        <aside aria-label={tr("Episodi")} className="px-4 lg:px-0"><h2 className="mb-2 font-semibold">{tr("Episodi")}</h2><ol className="max-h-[32rem] overflow-y-auto rounded-lg bg-deep [scrollbar-width:thin]">{eps.items.map((x) => <li key={x.id}>{x.playable ? <Link href={`/guarda/${x.id}`} aria-current={x.id === e.id ? "page" : undefined} className="flex items-center gap-3 px-3 py-3 hover:bg-tide aria-[current=page]:bg-tide aria-[current=page]:font-semibold"><span className="w-6 text-right tabular-nums text-mist">{x.number}</span><span className="min-w-0 flex-1 truncate">{x.title || tr("Episodio {0}", x.number)}</span>{x.completed ? <Icon name="check" size={16} className="text-mint" /> : x.is_premium ? <Icon name="lock" size={16} className="text-gold" /> : null}</Link> : <span className="flex gap-3 px-3 py-3 text-mist"><span className="w-6 text-right tabular-nums">{x.number}</span><span className="truncate">{x.title || tr("Episodio {0}", x.number)}</span></span>}</li>)}</ol></aside>
      </div>
      <section aria-labelledby="h-com" className="mt-12 max-w-3xl px-4 lg:px-0"><h2 id="h-com" className="display mb-5 text-2xl">{tr("Commenti all'episodio")}</h2><Comments items={comments} v={v} target="episodeId" id={e.id} next={here} /></section>
    </div>
  );
}
const WHY = {
  NO_SOURCE: ["Non lo trasmettiamo", "Non abbiamo i diritti per questo episodio, quindi qui non c'è un player."], REGION: ["Non disponibile nel tuo Paese", "La licenza di questo contenuto copre altri territori."],
  LOGIN: ["Episodio Premium", "Accedi con un account Premium per guardarlo."], PREMIUM: ["Episodio Premium", "Questo episodio fa parte del piano Premium."], NOT_CONFIGURED: ["Video momentaneamente non disponibile", "La fonte è autorizzata, ma il servizio video non è configurato. Riprova più tardi."],
} as const;
function Unavailable({ reason, next, slug, genres, links }: { reason: keyof typeof WHY; next: string; slug: string; genres: string[]; links: { platform: string; url: string }[] }) { const tr = useTr();
  const [t, d] = WHY[reason].map((x) => tr(x));
  return <div data-testid="non-disponibile" data-reason={reason} className="relative grid aspect-video min-h-72 w-full place-items-center overflow-hidden bg-cover bg-center lg:rounded-lg" style={{ backgroundImage: `linear-gradient(rgb(6 20 26/.8),rgb(6 20 26/.8)),url("${artUrl(slug, genres, "banner")}")` }}><div className="max-w-md p-6 text-center"><h2 className="display text-2xl">{t}</h2><p className="mt-3 text-paper/90">{d}</p><div className="mt-5 flex flex-wrap justify-center gap-3">
    {reason === "LOGIN" && <Link className="btn btn-koi" href={`/accedi?next=${next}`}>{tr("Accedi")}</Link>}{(reason === "LOGIN" || reason === "PREMIUM") && <Link className="btn btn-ghost" href="/premium">{tr("Scopri Premium")}</Link>}
    {(reason === "NO_SOURCE" || reason === "REGION") && links.map((l) => <a key={l.url} className="btn btn-ghost" href={l.url} target="_blank" rel="noopener noreferrer nofollow">{tr("Cerca su")} {l.platform}</a>)}<Link className="btn btn-ghost" href={`/anime/${slug}`}>{tr("Torna alla scheda")}</Link></div></div></div>;
}
