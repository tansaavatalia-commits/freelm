import Image from "next/image";
import Link from "next/link";
import type { Partner, Sponsor } from "@/server/revenue";
import { track } from "@/server/request";
import { Icon } from "./icons";

const DISCLOSURE = "Link affiliato: se ti abboni o acquisti, ANIMENITROX riceve una commissione. Per te il prezzo non cambia.";
export function Where({ links, affiliated, shops, slug }: { links: { id: number; platform: string; url: string }[]; affiliated: Set<string>; shops: Partner[]; slug: string }) {
  if (!links.length && !shops.length) return null;
  const row = "btn btn-line w-full justify-between";
  return <div className="grid gap-6">
    {links.length > 0 && <section aria-labelledby="dove"><h2 id="dove" className="mb-3 text-lg font-semibold">Dove guardarlo ufficialmente</h2><ul className="grid gap-2">{links.map((l) => <li key={l.id}><a href={`/vai/piattaforma/${l.id}`} target="_blank" rel={`noopener nofollow${affiliated.has(l.url) ? " sponsored" : ""}`} className={row}><span>{l.url.includes("/search?") && "Cerca su "}{l.platform}{affiliated.has(l.url) && "*"}</span><Icon name="right" size={16} /></a></li>)}</ul><p className="mt-2 text-sm text-mist">Si apre il sito della piattaforma. La disponibilità in Italia dipende da loro.</p></section>}
    {shops.length > 0 && <section aria-labelledby="compra"><h2 id="compra" className="mb-3 text-lg font-semibold">Manga, home video e gadget</h2><ul className="grid gap-2">{shops.map((p) => <li key={p.id}><a href={`/vai/negozio/${p.id}?anime=${slug}`} target="_blank" rel="noopener nofollow sponsored" className={row}><span>{p.label || `Cerca su ${p.name}`}*</span><Icon name="right" size={16} /></a></li>)}</ul></section>}
    {(affiliated.size > 0 || shops.length > 0) && <p className="text-sm text-mist">* {DISCLOSURE}</p>}
  </div>;
}
export function SponsorCard({ s, className = "" }: { s: Sponsor | null; className?: string }) {
  if (!s) return null;
  void track("sponsor_view", `${s.id} ${s.name}`);
  return <aside aria-label="Contenuto sponsorizzato" className={`rounded-lg bg-deep p-4 ${className}`}><p className="mb-2 flex justify-between gap-3 text-sm text-mist"><span>Sponsorizzato da {s.name}</span><Link href="/premium" className="link" prefetch={false}>Togli gli sponsor</Link></p>
    <a href={`/vai/sponsor/${s.id}`} target="_blank" rel="noopener nofollow sponsored" className="group flex flex-wrap items-center gap-4">{s.image_url && <Image src={s.image_url} alt="" width={320} height={180} className="aspect-video w-full max-w-60 rounded object-cover" />}<span className="min-w-40 flex-1"><span className="block text-lg font-semibold group-hover:text-koi">{s.title}</span>{s.body && <span className="mt-1 block text-mist">{s.body}</span>}</span></a></aside>;
}
