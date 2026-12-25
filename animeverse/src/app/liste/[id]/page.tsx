import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getViewer } from "@/server/auth";
import { getList } from "@/server/library";
import { deleteList, saveList, toggleListItem } from "@/actions/library";
import { ActionForm, CallButton, Submit } from "@/components/form";
import { AnimeCard, Area, Check, Empty, Field, GRID, PageHead } from "@/components/ui";
import { plural } from "@/lib/labels";

type P = PageProps<"/liste/[id]">;
const load = cache(async (id: string) => (/^[0-9a-f-]{36}$/.test(id) ? getList(await getViewer(), id) : null));
export async function generateMetadata({ params }: P): Promise<Metadata> { const l = await load((await params).id); return l ? { title: l.title, description: l.description || `Una lista di ${plural(l.n, "titolo", "titoli")}.`, robots: l.is_public ? undefined : { index: false } } : { title: "Lista non trovata" }; }
export default async function List({ params }: P) {
  const l = await load((await params).id), v = await getViewer();
  if (!l) notFound();
  const mine = v?.id === l.user_id;
  return <><PageHead title={l.title}>{l.description && <p>{l.description}</p>}<p className="mt-1 text-sm">{plural(l.n, "titolo", "titoli")}, di {l.username ? <Link className="link" href={`/u/${l.username}`}>{l.display_name}</Link> : "un utente"}. {l.is_public ? "Lista pubblica." : "La vedi solo tu."}</p></PageHead>
    <div className="wrap">{mine && <details className="panel mb-8 max-w-xl p-4"><summary className="font-semibold">Modifica</summary><ActionForm action={saveList} className="mt-4 grid gap-4"><input type="hidden" name="id" value={l.id} /><Field label="Nome" name="title" required maxLength={80} defaultValue={l.title} /><Area label="Descrizione" name="description" rows={2} maxLength={500} defaultValue={l.description} /><Check name="isPublic" label="Visibile a tutti" defaultChecked={l.is_public} /><Submit>Salva</Submit></ActionForm><div className="mt-4 border-t border-line pt-4"><CallButton action={deleteList} input={{ id: l.id }} confirm="Eliminare la lista?">Elimina la lista</CallButton></div></details>}
      {l.items.length ? <div className={GRID}>{l.items.map((a) => <div key={a.id}><AnimeCard a={a} note={a.note || undefined} />{mine && <CallButton action={toggleListItem} input={{ listId: l.id, animeId: a.id, on: false }} className="mt-1 text-sm text-mist hover:text-paper">Togli</CallButton>}</div>)}</div> : <Empty title="Lista vuota">{mine && <>Dalla scheda di un anime usa il pulsante “Liste”.</>}</Empty>}</div></>;
}
