import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { getViewer } from "@/server/auth";
import { requests } from "@/server/community";
import { createRequest, voteRequest } from "@/actions/community";
import { ActionForm, CallButton, Submit } from "@/components/form";
import { Area, Empty, Field, PageHead } from "@/components/ui";
import { REQUEST } from "@/lib/labels";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Richiedi un titolo"), description: tr("Chiedi un anime che manca o vota le richieste degli altri."), alternates: { canonical: "/richieste" } }; }
export default async function Requests() { const tr = await getTr();
  const v = await getViewer(), items = await requests(v);
  return <><PageHead title={tr("Richieste")}><p>{tr("I voti ci aiutano a decidere quali schede completare e per quali titoli cercare una licenza. Non possiamo promettere lo streaming.")}</p></PageHead>
    <div className="wrap grid items-start gap-10 lg:grid-cols-[1fr_22rem]"><div>{items.length ? <ul>{items.map((r) => <li key={r.id} className="flex items-start gap-4 border-b border-line/60 py-4"><CallButton action={voteRequest} input={{ id: r.id, on: !r.voted }} aria-pressed={r.voted} aria-label={tr("Vota {0}, {1} voti", r.title, r.vote_count)} className="grid min-h-12 min-w-12 place-items-center rounded border border-line font-semibold tabular-nums hover:border-mist aria-pressed:border-mint aria-pressed:text-mint">{r.vote_count}</CallButton><div className="min-w-0"><p className="font-semibold [overflow-wrap:anywhere]">{r.title}</p>{r.note && <p className="text-mist [overflow-wrap:anywhere]">{r.note}</p>}<p className="mt-1 text-sm text-mist">{tr(REQUEST[r.status as keyof typeof REQUEST])}{r.staff_reply && `: ${r.staff_reply}`}</p></div></li>)}</ul> : <Empty title={tr("Nessuna richiesta")}>{tr("Chiedi tu il primo titolo.")}</Empty>}</div>
      {v ? <ActionForm action={createRequest} resetOnOk className="panel grid gap-4 p-5"><h2 className="font-semibold">{tr("Chiedi un titolo")}</h2><Field label={tr("Titolo")} name="title" required maxLength={160} /><Area label={tr("Nota (facoltativa)")} name="note" rows={3} maxLength={500} /><Submit>{tr("Invia richiesta")}</Submit></ActionForm> : <p className="panel p-5"><Link className="link" href="/accedi?next=/richieste">{tr("Accedi")}</Link> {tr("per chiedere un titolo o votare.")}</p>}</div></>;
}
