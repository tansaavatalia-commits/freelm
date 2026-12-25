import type { Metadata } from "next";
import Link from "next/link";
import { getViewer } from "@/server/auth";
import { requests } from "@/server/community";
import { createRequest, voteRequest } from "@/actions/community";
import { ActionForm, CallButton, Submit } from "@/components/form";
import { Area, Empty, Field, PageHead } from "@/components/ui";
import { REQUEST } from "@/lib/labels";

export const metadata: Metadata = { title: "Richiedi un titolo", description: "Chiedi un anime che manca o vota le richieste degli altri.", alternates: { canonical: "/richieste" } };
export default async function Requests() {
  const v = await getViewer(), items = await requests(v);
  return <><PageHead title="Richieste"><p>I voti ci aiutano a decidere quali schede completare e per quali titoli cercare una licenza. Non possiamo promettere lo streaming.</p></PageHead>
    <div className="wrap grid items-start gap-10 lg:grid-cols-[1fr_22rem]"><div>{items.length ? <ul>{items.map((r) => <li key={r.id} className="flex items-start gap-4 border-b border-line/60 py-4"><CallButton action={voteRequest} input={{ id: r.id, on: !r.voted }} aria-pressed={r.voted} aria-label={`Vota ${r.title}, ${r.vote_count} voti`} className="grid min-h-12 min-w-12 place-items-center rounded border border-line font-semibold tabular-nums hover:border-mist aria-pressed:border-mint aria-pressed:text-mint">{r.vote_count}</CallButton><div className="min-w-0"><p className="font-semibold [overflow-wrap:anywhere]">{r.title}</p>{r.note && <p className="text-mist [overflow-wrap:anywhere]">{r.note}</p>}<p className="mt-1 text-sm text-mist">{REQUEST[r.status as keyof typeof REQUEST]}{r.staff_reply && `: ${r.staff_reply}`}</p></div></li>)}</ul> : <Empty title="Nessuna richiesta">Chiedi tu il primo titolo.</Empty>}</div>
      {v ? <ActionForm action={createRequest} resetOnOk className="panel grid gap-4 p-5"><h2 className="font-semibold">Chiedi un titolo</h2><Field label="Titolo" name="title" required maxLength={160} /><Area label="Nota (facoltativa)" name="note" rows={3} maxLength={500} /><Submit>Invia richiesta</Submit></ActionForm> : <p className="panel p-5"><Link className="link" href="/accedi?next=/richieste">Accedi</Link> per chiedere un titolo o votare.</p>}</div></>;
}
