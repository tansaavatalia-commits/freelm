import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/server/admin";
import { withActor } from "@/server/db";
import { AHead, Pill, Scroll } from "@/components/admin";
import { Pager } from "@/components/ui";
import { FORMAT, STATUS, type Format, type Status } from "@/lib/labels";

export const metadata: Metadata = { title: "Catalogo" };
export default async function Catalogue({ searchParams }: PageProps<"/admin/catalogo">) {
  const v = await requireStaff("editor"), sp = await searchParams, q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "", f = typeof sp.filtro === "string" ? sp.filtro : "", page = Math.min(999, Math.max(1, Number(sp.pagina) || 1));
  const where = new Map([["video", "and a.id in (select app.watchable_anime())"], ["trama", "and a.description=''"], ["bozze", "and not a.is_published"]]).get(f) ?? "";
  const r = await withActor(v, (tx) => tx.many<{ id: number; title: string; format: Format; status: Status; year: number | null; is_published: boolean; watchable: boolean; full: number }>(`select a.id,a.title,a.format,a.status,a.year,a.is_published,a.id in (select app.watchable_anime()) watchable,(count(*) over())::int as "full" from anime a where ($1='' or a.search_text like '%'||app.norm($1)||'%') ${where} order by a.base_popularity desc,a.id limit 40 offset $2`, [q, (page - 1) * 40]));
  return <><AHead title="Catalogo" /><div className="mb-5 flex flex-wrap items-end gap-3"><form className="flex min-w-0 flex-1 flex-wrap gap-2"><input name="q" defaultValue={q} aria-label="Cerca un titolo" placeholder="Cerca un titolo" className="field !w-auto min-w-40 flex-1" /><select name="filtro" defaultValue={f} aria-label="Filtro" className="field !w-auto"><option value="">Tutti</option><option value="video">Con video</option><option value="trama">Senza trama</option><option value="bozze">Non pubblicati</option></select><button className="btn btn-line">Cerca</button></form><Link href="/admin/catalogo/nuovo" className="btn btn-koi">Nuovo titolo</Link></div>
    <Scroll><table className="table"><thead><tr><th>Titolo</th><th>Formato</th><th>Anno</th><th>Stato</th><th>Video</th></tr></thead><tbody>{r.map((a) => <tr key={a.id}><td><Link className="font-semibold hover:text-koi" href={`/admin/catalogo/${a.id}`}>{a.title}</Link> {!a.is_published && <Pill tone="gold">Bozza</Pill>}</td><td>{FORMAT[a.format]}</td><td>{a.year}</td><td>{STATUS[a.status]}</td><td>{a.watchable && <Pill tone="mint">Sì</Pill>}</td></tr>)}</tbody></table></Scroll>
    {!r.length && <p className="py-8 text-center text-mist">Nessun titolo trovato.</p>}<Pager page={page} pages={Math.ceil((r[0]?.full ?? 0) / 40)} href={(p) => `/admin/catalogo?${new URLSearchParams({ q, filtro: f, pagina: String(p) })}`} /></>;
}
