import { useTr } from "#i18n";
import Image from "next/image";
import Link from "next/link";
import { headers } from "next/headers";
import type { Viewer } from "@/server/auth";
import { adFor, type Sponsor } from "@/server/revenue";
import { AdUnit } from "./ad";
import { track } from "@/server/request";
import { Icon } from "./icons";

export function Where({ links }: { links: { id: number; platform: string; url: string }[] }) { const tr = useTr();
  if (!links.length) return null;
  return <section aria-labelledby="dove"><h2 id="dove" className="mb-3 text-lg font-semibold">{tr("Dove guardarlo ufficialmente")}</h2><ul className="grid gap-2">{links.map((l) => <li key={l.id}><a href={`/vai/piattaforma/${l.id}`} target="_blank" rel="noopener nofollow" className="btn btn-line w-full justify-between"><span>{l.url.includes("/search?") ? tr("Cerca su {0}", l.platform) : l.platform}</span><Icon name="right" size={16} /></a></li>)}</ul><p className="mt-2 text-sm text-mist">{tr("Si apre il sito della piattaforma. La disponibilità dipende dal tuo Paese.")}</p></section>;
}
/** Annuncio AdSense: solo in pagine con testi nostri, mai accanto a un episodio, mai a chi ha Premium. */
export async function Ad({ v }: { v: Viewer | null }) {
  const a = adFor(v);
  if (!a) return null;
  void track("ad_page", "adsense");
  return <AdUnit {...a} nonce={(await headers()).get("x-nonce") ?? undefined} />;
}
export function SponsorCard({ s, className = "" }: { s: Sponsor | null; className?: string }) { const tr = useTr();
  if (!s) return null;
  void track("sponsor_view", `${s.id} ${s.name}`);
  return <aside aria-label={tr("Contenuto sponsorizzato")} className={`rounded-lg bg-deep p-4 ${className}`}><p className="mb-2 flex justify-between gap-3 text-sm text-mist"><span>{tr("Sponsorizzato da")} {s.name}</span><Link href="/premium" className="link" prefetch={false}>{tr("Togli gli sponsor")}</Link></p>
    <a href={`/vai/sponsor/${s.id}`} target="_blank" rel="noopener nofollow sponsored" className="group flex flex-wrap items-center gap-4">{s.image_url && <Image src={s.image_url} alt="" width={320} height={180} className="aspect-video w-full max-w-60 rounded object-cover" />}<span className="min-w-40 flex-1"><span className="block text-lg font-semibold group-hover:text-koi">{s.title}</span>{s.body && <span className="mt-1 block text-mist">{s.body}</span>}</span></a></aside>;
}
