import { useTr } from "#i18n";
import type { Tr } from "@/i18n/core";
import Image from "next/image";
import Link from "next/link";
import { headers } from "next/headers";
import { useId, type ReactNode } from "react";
import type { Card, WatchInfo } from "@/server/catalog";
import { FORMAT, STATUS, plural } from "@/lib/labels";
import { Frame } from "./frame";
import { Icon } from "./icons";
import { RailScroller } from "./rail";

export const artUrl = (slug: string, genres: string[], kind: "poster" | "banner") => `/art/${slug}/${kind}.svg?g=${encodeURIComponent(genres.join(","))}`;
const isJa = (s: string | null) => Boolean(s && /[\u3040-\u30ff\u4e00-\u9fff]/.test(s));
/** Titolo giapponese per la composizione verticale: prima parte, senza sottotitoli. */
export function vertical(s: string | null, max: number): string | null {
  if (!isJa(s)) return null;
  const t = s!.split(/[\s　〜~\-–—:：!！(（「]/).find((p) => isJa(p) && p.length > 1) ?? s!;
  return t.length <= max ? t : null;
}
export function Poster({ slug, title, original, genres, src, video, sizes = "(max-width:640px) 42vw, 200px", priority, className = "" }: { slug: string; title: string; original?: string | null; genres: string[]; src: string | null; video?: string | null; sizes?: string; priority?: boolean; className?: string }) { const tr = useTr();
  const v = src || video ? null : vertical(original ?? null, 9);
  return (
    <div className={`relative aspect-[2/3] overflow-hidden rounded-card bg-tide ${className}`}>
      {src ? <Image src={src} alt={tr("Locandina di {0}", title)} fill sizes={sizes} preload={priority} className="object-cover" />
        // eslint-disable-next-line @next/next/no-img-element -- SVG generato da noi: l'ottimizzatore non serve
        : <img src={artUrl(slug, genres, "poster")} alt="" width={600} height={900} loading={priority ? "eager" : "lazy"} decoding="async" className="size-full object-cover" />}
      {/* Senza locandina autorizzata si vede l'immagine ufficiale del video, intera e non ritagliata, sopra la nostra illustrazione. */}
      {!src && video && <div className="absolute inset-x-0 top-[16%] aspect-video shadow-[0_6px_24px_rgb(6_20_26/.6)]"><Frame key={video} video={video} alt={tr("Immagine dell'episodio di {0}", title)} sizes={sizes} priority={priority} /></div>}
      {v && <span aria-hidden lang="ja" className="absolute right-[7%] top-[5%] text-[clamp(1.05rem,15cqw,2.1rem)] font-black leading-none text-paper [font-family:'Hiragino_Kaku_Gothic_StdN','Hiragino_Sans','Yu_Gothic','Noto_Sans_CJK_JP','Noto_Sans_JP','IPAPGothic',sans-serif] [text-shadow:0_1px_10px_rgb(6_20_26/.65)] [writing-mode:vertical-rl]">{v}</span>}
    </div>
  );
}
export function AnimeCard({ a, note, priority, rank }: { a: Card; note?: ReactNode; priority?: boolean; rank?: number }) { const tr = useTr();
  return (
    <article className="@container relative min-w-0">
      <Link href={`/anime/${a.slug}`} className="group block" prefetch={false}>
        <Poster slug={a.slug} title={a.title} original={a.title_original} genres={a.genres} src={a.poster_url} video={a.watch?.thumb} priority={priority} className="card-art" />
        {a.watchable && <span className="absolute left-2 top-2 flex items-center gap-1 rounded bg-mint px-1.5 py-0.5 text-xs font-bold text-abyss"><Icon name="play" size={11} />{(a.watch && watchTag(tr, a.watch)) || tr("Guarda")}</span>}
        {rank !== undefined && <span className="display absolute left-2 top-2 text-4xl text-paper [text-shadow:0_2px_12px_rgb(0_0_0/.8)]">{rank}</span>}
        <h3 className="mt-2.5 line-clamp-2 font-semibold leading-snug group-hover:text-koi">{a.title}</h3>
      </Link>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-mist">
        {a.score !== null && <span className="flex items-center gap-1 text-gold"><Icon name="star" size={13} fill /><span className="sr-only">{tr("Voto")} </span>{a.score.toFixed(1)}</span>}
        <span>{tr(FORMAT[a.format])}</span>{a.year && <span>{a.year}</span>}{a.status === "AIRING" && <span className="text-mint">{tr(STATUS.AIRING)}</span>}
      </p>
      {note && <p className="mt-1 text-sm text-mist">{note}</p>}
    </article>
  );
}
/** Immagine ufficiale del video sopra la nostra illustrazione. */
export function Thumb({ video, slug, genres, sizes = "(max-width:640px) 70vw, 300px", big, priority, className = "" }: { video: string | null; slug: string; genres: string[]; sizes?: string; big?: boolean; priority?: boolean; className?: string }) {
  return <div className={`relative aspect-video overflow-hidden rounded-card bg-tide bg-cover bg-center ${className}`} style={{ backgroundImage: `url("${artUrl(slug, genres, "banner")}")` }}>{video && <Frame key={video} video={video} big={big} alt="" sizes={sizes} priority={priority} />}</div>;
}
/** Quanto c'è da vedere, detto senza far credere che la serie sia intera quando non lo è. */
export const isWhole = (n: number, total: number | null) => total !== null && n >= total;
/** L'etichetta dice per prima cosa la lingua che interessa a chi legge. */
const watchTag = (tr: Tr, w: WatchInfo) => (tr.lang === "it" && w.dub ? "Dub ITA" : tr.lang === "it" && w.sub ? "Sub ITA" : w.sub_en ? "Sub ENG" : w.dub_en ? "Dub ENG" : w.dub ? "Dub ITA" : w.sub ? "Sub ITA" : "");
export const watchAmount = (tr: Tr, n: number, total: number | null) => isWhole(n, total) ? (n === 1 ? tr("Completo") : tr("Serie intera, {0} episodi", n)) : total ? tr("{0} di {1} episodi", n, total) : n === 1 ? tr("Solo il primo episodio") : plural(n, tr("episodio"), tr("episodi"), tr.lang);
export function WatchCard({ a, priority }: { a: Card; priority?: boolean }) { const tr = useTr();
  const w = a.watch;
  if (!w?.first_id) return null;
  return (
    <article className="min-w-0">
      <Link href={`/guarda/${w.first_id}`} className="group block" prefetch={false} aria-label={tr("Guarda {0}", a.title)}>
        <div className="card-art relative"><Thumb video={w.thumb} slug={a.slug} genres={a.genres} priority={priority} />
          <span aria-hidden className="absolute inset-0 grid place-items-center rounded-card bg-abyss/35 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"><Icon name="play" size={40} /></span></div>
      </Link>
      <h3 className="mt-2.5 line-clamp-2 font-semibold leading-snug"><Link href={`/anime/${a.slug}`} prefetch={false} className="hover:text-koi" title={a.title}>{a.title}</Link></h3>
      <p className="mt-0.5 flex flex-wrap gap-x-2 text-sm text-mist">{watchTag(tr, w) && <span className="font-semibold text-mint">{watchTag(tr, w)}</span>}<span>{watchAmount(tr, w.n, a.episode_count)}</span>{a.year && <span>{a.year}</span>}</p>
    </article>
  );
}
export const WatchRail = ({ items, label }: { items: Card[]; label: string }) => <RailScroller label={label} className="auto-cols-[min(70vw,18.5rem)]">{items.map((a, i) => <WatchCard key={a.id} a={a} priority={i < 2} />)}</RailScroller>;
export const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(9.5rem,42vw),1fr))] gap-x-4 gap-y-7";
export function Section({ title, href, hrefLabel, note, children, id }: { title: string; href?: string; hrefLabel?: string; note?: ReactNode; children: ReactNode; id?: string }) { const tr = useTr();
  return (
    <section className="mt-12 sm:mt-16" id={id} aria-label={title}>
      <div className="wrap mb-3 flex items-end justify-between gap-4">
        <div><h2 className="display text-xl sm:text-2xl">{title}</h2>{note && <p className="mt-1.5 text-sm text-mist">{note}</p>}</div>
        {href && <Link href={href} className="link shrink-0 text-sm">{hrefLabel ?? tr("Vedi tutti")}</Link>}
      </div>
      {children}
    </section>
  );
}
export const Rail = ({ items, label, notes }: { items: Card[]; label: string; notes?: Record<number, string> }) => (
  <RailScroller label={label} className="auto-cols-[min(42vw,11.5rem)]">{items.map((a) => <AnimeCard key={a.id} a={a} note={notes?.[a.id]} />)}</RailScroller>
);
export function Avatar({ name, hue, url, size = 36 }: { name: string | null; hue: number | null; url: string | null; size?: number }) {
  if (url) return <Image src={url} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  return <span aria-hidden className="grid shrink-0 place-items-center rounded-full font-bold text-abyss" style={{ width: size, height: size, fontSize: size * 0.42, background: `oklch(.8 .1 ${hue ?? 200})` }}>{(name ?? "U").slice(0, 1).toUpperCase()}</span>;
}
export const UserName = ({ a }: { a: { username: string | null; display_name: string | null } }) => { const tr = useTr(); return a.username ? <Link href={`/u/${a.username}`} className="font-semibold hover:text-koi" prefetch={false}>{a.display_name}</Link> : <span className="font-semibold">{tr("Utente")}</span>; };
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="rounded-lg border border-dashed border-line px-6 py-10 text-center"><p className="font-semibold">{title}</p>{children && <div className="mx-auto mt-2 max-w-md text-mist">{children}</div>}</div>;
export const PageHead = ({ title, children }: { title: string; children?: ReactNode }) => <header className="wrap pb-6 pt-8 sm:pt-12"><h1 className="display text-3xl sm:text-4xl">{title}</h1>{children && <div className="mt-3 max-w-2xl text-mist">{children}</div>}</header>;
export function Tabs({ items, current }: { items: { href: string; label: string; key: string; n?: number }[]; current: string }) { const tr = useTr();
  return <nav aria-label={tr("Sezioni")} className="-mx-1 flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]">{items.map((t) => (
    <Link key={t.key} href={t.href} aria-current={t.key === current ? "page" : undefined} className="whitespace-nowrap border-b-2 border-transparent px-3 py-3 font-medium text-mist hover:text-paper aria-[current=page]:border-koi aria-[current=page]:text-paper">{t.label}{t.n !== undefined && <span className="ml-1.5 text-sm text-mist">{t.n}</span>}</Link>))}</nav>;
}
export function Pager({ page, pages, href }: { page: number; pages: number; href: (p: number) => string }) { const tr = useTr();
  if (pages < 2) return null;
  const nums = [...new Set([1, page - 1, page, page + 1, pages])].filter((p) => p >= 1 && p <= pages);
  return <nav aria-label={tr("Pagine")} className="mt-10 flex flex-wrap items-center justify-center gap-2">
    {page > 1 && <Link className="btn btn-line btn-sm" rel="prev" href={href(page - 1)}>{tr("Precedente")}</Link>}
    {nums.map((p, i) => <span key={p} className="flex items-center gap-2">{i > 0 && p - nums[i - 1]! > 1 && <span className="text-mist">…</span>}<Link href={href(p)} aria-current={p === page ? "page" : undefined} className="btn btn-sm btn-line aria-[current=page]:bg-paper aria-[current=page]:text-abyss">{p}</Link></span>)}
    {page < pages && <Link className="btn btn-line btn-sm" rel="next" href={href(page + 1)}>{tr("Successiva")}</Link>}
  </nav>;
}
export async function JsonLd({ data }: { data: object }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
/** Testo scritto dagli utenti: sempre come testo, mai HTML. */
export const UserText = ({ body, spoiler }: { body: string; spoiler?: boolean }) => { const tr = useTr(); return spoiler
  ? <details className="group"><summary className="w-fit rounded bg-tide px-2 py-1 text-sm font-medium">{tr("Contiene spoiler, tocca per leggere")}</summary><p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{body}</p></details>
  : <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{body}</p>; };
export const Field = ({ label, name, hint, id: given, ...rest }: { label: string; name: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) => { const auto = useId(), id = given ?? auto; return <div><label className="label" htmlFor={id}>{label}</label><input id={id} name={name} className="field" aria-describedby={hint ? `${id}-h` : undefined} {...rest} />{hint && <p id={`${id}-h`} className="mt-1 text-sm text-mist">{hint}</p>}</div>; };
export const Area = ({ label, name, hint, rows = 5, id: given, ...rest }: { label: string; name: string; hint?: string } & React.TextareaHTMLAttributes<HTMLTextAreaElement>) => { const auto = useId(), id = given ?? auto; return <div><label className="label" htmlFor={id}>{label}</label><textarea id={id} name={name} rows={rows} className="field" aria-describedby={hint ? `${id}-h` : undefined} {...rest} />{hint && <p id={`${id}-h`} className="mt-1 text-sm text-mist">{hint}</p>}</div>; };
export const Select = ({ label, name, options, empty, id: given, ...rest }: { label: string; name: string; options: Record<string, string> | string[][]; empty?: string } & React.SelectHTMLAttributes<HTMLSelectElement>) => { const auto = useId(), id = given ?? auto; return <div><label className="label" htmlFor={id}>{label}</label><select id={id} name={name} className="field" {...rest}>{empty !== undefined && <option value="">{empty}</option>}{(Array.isArray(options) ? options : Object.entries(options)).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>; };
export const Check = ({ label, ...rest }: { label: ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) => <label className="flex min-h-8 items-start gap-2.5"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-koi" {...rest} /><span>{label}</span></label>;
