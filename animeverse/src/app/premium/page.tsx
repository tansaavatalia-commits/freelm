import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { getViewer } from "@/server/auth";
import { withActor } from "@/server/db";
import { billingMode, prices } from "@/server/billing";
import { aiSettings } from "@/server/ai/client";
import { LIST_LIMIT } from "@/server/library";
import { openPortal, startCheckout } from "@/actions/account";
import { RedirectButton } from "@/components/form";
import { PageHead } from "@/components/ui";
import { fmtDate } from "@/lib/labels";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Premium"), description: tr("Cosa è gratis e cosa aggiunge ANIMENITROX Premium."), alternates: { canonical: "/premium" } }; }
export default async function Premium({ searchParams }: PageProps<"/premium">) { const tr = await getTr();
  const v = await getViewer(), mode = billingMode(), cost = await prices().catch(() => []), ai = await aiSettings(), { esito } = await searchParams;
  const sub = v && (await withActor(v, (tx) => tx.one<{ status: string; origin: string; current_period_end: Date | null }>("select status,origin,current_period_end from subscriptions where user_id=app.uid()")));
  const paid = (await withActor(null, (tx) => tx.one<{ x: boolean }>("select exists(select 1 from episodes where is_premium and app.playable(id)) x")))?.x;
  const rows: [string, string, string][] = [[tr("Catalogo, ricerca e calendario"), tr("Sì"), tr("Sì")], [tr("Video gratuiti con licenza aperta"), tr("Sì"), tr("Sì")], [tr("Watchlist, cronologia, voti e statistiche"), tr("Sì"), tr("Sì")], [tr("Contenuti sponsorizzati"), tr("Presenti"), tr("Nessuno")], [tr("Liste personalizzate"), String(LIST_LIMIT.free), String(LIST_LIMIT.premium)], [tr("Domande all'assistente AI"), `${ai.dailyFree} al giorno`, `${ai.dailyPremium} al giorno`], [tr("Recensioni, commenti, visione di gruppo"), tr("Sì"), tr("Sì")], ...(paid ? [[tr("Episodi contrassegnati Premium"), tr("No"), tr("Sì")] as [string, string, string]] : [])];
  return <><PageHead title={tr("Premium")}><p>{tr("Il piano gratuito basta per scoprire, organizzare e discutere. Premium toglie gli sponsor, alza i limiti e sostiene il progetto. Gli annunci dentro i video di YouTube li decide YouTube: quelli restano anche con Premium.")}</p></PageHead><div className="wrap">
    {esito === "ok" && <p role="status" className="mb-6 text-mint">{tr("Pagamento ricevuto. L'abbonamento si attiva entro pochi secondi: se non lo vedi, ricarica la pagina.")}</p>}
    <div className="max-w-3xl overflow-x-auto"><table className="table"><thead><tr><th scope="col">{tr("Cosa puoi fare")}</th><th scope="col">{tr("Gratis")}</th><th scope="col" className="!text-gold">{tr("Premium")}</th></tr></thead><tbody>{rows.map(([a, b, c]) => <tr key={a}><th scope="row" className="!font-medium !text-paper !whitespace-normal">{a}</th><td>{b}</td><td>{c}</td></tr>)}</tbody></table></div>
    <div className="mt-8 grid max-w-3xl gap-4 rounded-lg bg-deep p-6">{v?.isPremium ? <><p className="font-semibold">{tr("Hai Premium")}{sub?.current_period_end ? tr(" fino al {0}", fmtDate(sub.current_period_end, tr.lang)) : ""}.</p>{sub?.origin === "STRIPE" && <p><RedirectButton action={openPortal} input={null} className="btn btn-line">{tr("Gestisci o disdici")}</RedirectButton></p>}</>
      : mode === "off" ? <><p className="font-semibold">{tr("Gli abbonamenti non sono ancora aperti.")}</p><p className="text-mist">{tr("Intanto puoi usare tutto il piano gratuito.")}</p></>
      : <><p>{mode === "test" && <strong className="text-gold">{tr("Modalità di prova: nessun addebito reale.")} </strong>}{tr("Si rinnova da solo; disdici quando vuoi da questa pagina e resta attivo fino alla scadenza. Non include serie o film specifici.")}</p><p className="flex flex-wrap gap-3">{v ? cost.map((c) => <RedirectButton key={c.plan} action={startCheckout} input={c.plan} className={`btn ${c.plan === "month" && cost.length > 1 ? "btn-line" : "btn-koi"}`}>{c.amount} {c.plan === "year" ? tr("all'anno") : tr("al mese")}</RedirectButton>) : <Link className="btn btn-koi" href="/accedi?next=/premium">{tr("Accedi per abbonarti")}</Link>}{!cost.length && <span className="text-mist">{tr("Prezzi momentaneamente non disponibili.")}</span>}</p></>}</div></div></>;
}
