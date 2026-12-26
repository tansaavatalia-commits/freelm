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

export const metadata: Metadata = { title: "Premium", description: "Cosa è gratis e cosa aggiunge ANIMENITROX Premium.", alternates: { canonical: "/premium" } };
export default async function Premium({ searchParams }: PageProps<"/premium">) {
  const v = await getViewer(), mode = billingMode(), cost = await prices().catch(() => []), ai = await aiSettings(), { esito } = await searchParams;
  const sub = v && (await withActor(v, (tx) => tx.one<{ status: string; origin: string; current_period_end: Date | null }>("select status,origin,current_period_end from subscriptions where user_id=app.uid()")));
  const paid = (await withActor(null, (tx) => tx.one<{ x: boolean }>("select exists(select 1 from episodes where is_premium and app.playable(id)) x")))?.x;
  const rows: [string, string, string][] = [["Catalogo, ricerca e calendario", "Sì", "Sì"], ["Video gratuiti con licenza aperta", "Sì", "Sì"], ["Watchlist, cronologia, voti e statistiche", "Sì", "Sì"], ["Contenuti sponsorizzati", "Presenti", "Nessuno"], ["Liste personalizzate", String(LIST_LIMIT.free), String(LIST_LIMIT.premium)], ["Domande all'assistente AI", `${ai.dailyFree} al giorno`, `${ai.dailyPremium} al giorno`], ["Recensioni, commenti, visione di gruppo", "Sì", "Sì"], ...(paid ? [["Episodi contrassegnati Premium", "No", "Sì"] as [string, string, string]] : [])];
  return <><PageHead title="Premium"><p>Il piano gratuito basta per scoprire, organizzare e discutere. Premium toglie gli sponsor, alza i limiti e sostiene il progetto. Gli annunci dentro i video di YouTube li decide YouTube: quelli restano anche con Premium.</p></PageHead><div className="wrap">
    {esito === "ok" && <p role="status" className="mb-6 text-mint">Pagamento ricevuto. L&apos;abbonamento si attiva entro pochi secondi: se non lo vedi, ricarica la pagina.</p>}
    <div className="max-w-3xl overflow-x-auto"><table className="table"><thead><tr><th scope="col">Cosa puoi fare</th><th scope="col">Gratis</th><th scope="col" className="!text-gold">Premium</th></tr></thead><tbody>{rows.map(([a, b, c]) => <tr key={a}><th scope="row" className="!font-medium !text-paper !whitespace-normal">{a}</th><td>{b}</td><td>{c}</td></tr>)}</tbody></table></div>
    <div className="mt-8 grid max-w-3xl gap-4 rounded-lg bg-deep p-6">{v?.isPremium ? <><p className="font-semibold">Hai Premium{sub?.current_period_end ? ` fino al ${fmtDate(sub.current_period_end)}` : ""}.</p>{sub?.origin === "STRIPE" && <p><RedirectButton action={openPortal} input={null} className="btn btn-line">Gestisci o disdici</RedirectButton></p>}</>
      : mode === "off" ? <><p className="font-semibold">Gli abbonamenti non sono ancora aperti.</p><p className="text-mist">Intanto puoi usare tutto il piano gratuito.</p></>
      : <><p>{mode === "test" && <strong className="text-gold">Modalità di prova: nessun addebito reale. </strong>}Si rinnova da solo; disdici quando vuoi da questa pagina e resta attivo fino alla scadenza. Non include serie o film specifici.</p><p className="flex flex-wrap gap-3">{v ? cost.map((c) => <RedirectButton key={c.plan} action={startCheckout} input={c.plan} className={`btn ${c.plan === "month" && cost.length > 1 ? "btn-line" : "btn-koi"}`}>{c.amount} {c.plan === "year" ? "all'anno" : "al mese"}</RedirectButton>) : <Link className="btn btn-koi" href="/accedi?next=/premium">Accedi per abbonarti</Link>}{!cost.length && <span className="text-mist">Prezzi momentaneamente non disponibili.</span>}</p></>}</div></div></>;
}
