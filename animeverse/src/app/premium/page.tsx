import type { Metadata } from "next";
import Link from "next/link";
import { getViewer } from "@/server/auth";
import { withActor } from "@/server/db";
import { billingMode } from "@/server/billing";
import { aiSettings } from "@/server/ai/client";
import { LIST_LIMIT } from "@/server/library";
import { openPortal, startCheckout } from "@/actions/account";
import { RedirectButton } from "@/components/form";
import { PageHead } from "@/components/ui";
import { fmtDate } from "@/lib/labels";

export const metadata: Metadata = { title: "Premium", description: "Cosa è gratis e cosa aggiunge ANIMEVERSE Premium.", alternates: { canonical: "/premium" } };
export default async function Premium({ searchParams }: PageProps<"/premium">) {
  const v = await getViewer(), mode = billingMode(), ai = await aiSettings(), { esito } = await searchParams;
  const sub = v && (await withActor(v, (tx) => tx.one<{ status: string; origin: string; current_period_end: Date | null }>("select status,origin,current_period_end from subscriptions where user_id=app.uid()")));
  const rows: [string, string, string][] = [["Catalogo, ricerca e calendario", "Sì", "Sì"], ["Video gratuiti con licenza aperta", "Sì", "Sì"], ["Episodi contrassegnati Premium", "No", "Sì, quelli con licenza attiva"], ["Watchlist, cronologia e voti", "Sì", "Sì"], ["Liste personalizzate", String(LIST_LIMIT.free), String(LIST_LIMIT.premium)], ["Domande all'assistente AI", `${ai.dailyFree} al giorno`, `${ai.dailyPremium} al giorno`], ["Recensioni, commenti, visione di gruppo", "Sì", "Sì"]];
  return <><PageHead title="Premium"><p>Il piano gratuito basta per scoprire, organizzare e discutere. Premium apre gli episodi riservati e alza i limiti.</p></PageHead><div className="wrap">
    {esito === "ok" && <p role="status" className="mb-6 text-mint">Pagamento ricevuto. L&apos;abbonamento si attiva entro pochi secondi: se non lo vedi, ricarica la pagina.</p>}
    <div className="max-w-3xl overflow-x-auto"><table className="table"><thead><tr><th scope="col">Cosa puoi fare</th><th scope="col">Gratis</th><th scope="col" className="!text-gold">Premium</th></tr></thead><tbody>{rows.map(([a, b, c]) => <tr key={a}><th scope="row" className="!font-medium !text-paper !whitespace-normal">{a}</th><td>{b}</td><td>{c}</td></tr>)}</tbody></table></div>
    <div className="mt-8 grid max-w-3xl gap-4 rounded-lg bg-deep p-6">{v?.isPremium ? <><p className="font-semibold">Hai Premium{sub?.current_period_end ? ` fino al ${fmtDate(sub.current_period_end)}` : ""}.</p>{sub?.origin === "STRIPE" && <p><RedirectButton action={openPortal} className="btn btn-line">Gestisci o disdici</RedirectButton></p>}</>
      : mode === "off" ? <><p className="font-semibold">Gli abbonamenti non sono ancora aperti.</p><p className="text-mist">Non raccogliamo pagamenti finché non ci sono contenuti Premium con diritti acquisiti. Nessun titolo specifico è promesso.</p></>
      : <><p>{mode === "test" && <strong className="text-gold">Modalità di prova: nessun addebito reale. </strong>}Prezzo e rinnovo sono indicati nella pagina di pagamento di Stripe, prima della conferma. Disdici quando vuoi.</p><p>{v ? <RedirectButton action={startCheckout}>Passa a Premium</RedirectButton> : <Link className="btn btn-koi" href="/accedi?next=/premium">Accedi per abbonarti</Link>}</p></>}</div></div></>;
}
