import Stripe from "stripe";
import { env } from "./env";
import { withSystem } from "./db";
import { AppError } from "./errors";
import { memo } from "./memo";
import type { Viewer } from "./auth";

/** Pagamenti spenti finché non ci sono tutte le chiavi. Le chiavi live richiedono anche STRIPE_ALLOW_LIVE=true. */
export function billingMode(): "off" | "test" | "live" {
  const e = env();
  if (!e.STRIPE_SECRET_KEY || !e.STRIPE_WEBHOOK_SECRET || !e.STRIPE_PRICE_PREMIUM) return "off";
  if (/^(sk|rk)_test_/.test(e.STRIPE_SECRET_KEY)) return "test";
  return e.STRIPE_ALLOW_LIVE ? "live" : "off";
}
const stripe = () => { if (billingMode() === "off") throw new AppError("I pagamenti non sono ancora attivi.", 503); return new Stripe(env().STRIPE_SECRET_KEY!); };

export type Plan = "month" | "year";
export type Price = { plan: Plan; amount: string };
/** Prezzi letti da Stripe: la pagina Premium mostra sempre quello che verrà addebitato. */
export const prices = () => memo("prices", 600, async (): Promise<Price[]> => {
  if (billingMode() === "off") return [];
  const ids: [Plan, string | undefined][] = [["month", env().STRIPE_PRICE_PREMIUM], ["year", env().STRIPE_PRICE_PREMIUM_YEAR]];
  return Promise.all(ids.filter((x): x is [Plan, string] => !!x[1]).map(async ([plan, id]) => { const p = await stripe().prices.retrieve(id); return { plan, amount: new Intl.NumberFormat("it-IT", { style: "currency", currency: p.currency }).format((p.unit_amount ?? 0) / 100) }; }));
});
export async function checkoutUrl(v: Viewer, plan: Plan = "month"): Promise<string> {
  const price = plan === "year" ? env().STRIPE_PRICE_PREMIUM_YEAR : env().STRIPE_PRICE_PREMIUM;
  if (v.isPremium) throw new AppError("Hai già Premium.", 409);
  const sub = await withSystem((tx) => tx.one<{ stripe_customer_id: string | null }>("select stripe_customer_id from subscriptions where user_id=$1", [v.id]));
  const s = await stripe().checkout.sessions.create({
    mode: "subscription", line_items: [{ price, quantity: 1 }], allow_promotion_codes: true, client_reference_id: v.id, subscription_data: { metadata: { user_id: v.id } },
    ...(sub?.stripe_customer_id ? { customer: sub.stripe_customer_id } : { customer_email: v.email }),
    success_url: `${env().APP_URL}/premium?esito=ok`, cancel_url: `${env().APP_URL}/premium?esito=annullato`,
  });
  if (!s.url) throw new AppError("Stripe non ha restituito la pagina di pagamento.", 502);
  return s.url;
}
export async function portalUrl(v: Viewer): Promise<string> {
  const sub = await withSystem((tx) => tx.one<{ stripe_customer_id: string | null }>("select stripe_customer_id from subscriptions where user_id=$1", [v.id]));
  if (!sub?.stripe_customer_id) throw new AppError("Nessun abbonamento da gestire.", 404);
  return (await stripe().billingPortal.sessions.create({ customer: sub.stripe_customer_id, return_url: `${env().APP_URL}/premium` })).url;
}
const STATUS: Record<string, string> = { active: "ACTIVE", trialing: "TRIALING", past_due: "PAST_DUE", unpaid: "PAST_DUE", incomplete: "PAST_DUE" };

export async function handleWebhook(body: string, signature: string): Promise<"processed" | "duplicate" | "ignored"> {
  const e = env();
  if (!e.STRIPE_WEBHOOK_SECRET) throw new AppError("Webhook non configurato.", 503);
  let ev: Stripe.Event;
  try { ev = new Stripe(e.STRIPE_SECRET_KEY ?? "sk_test_x").webhooks.constructEvent(body, signature, e.STRIPE_WEBHOOK_SECRET); } catch { throw new AppError("Firma non valida.", 400); }
  if (ev.livemode && !e.STRIPE_ALLOW_LIVE) throw new AppError("Eventi live non abilitati.", 403);
  if (!["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"].includes(ev.type)) return "ignored";
  const s = ev.data.object as Stripe.Subscription, user = s.metadata.user_id;
  if (!user) return "ignored";
  const end = s.items.data[0]?.current_period_end;
  return withSystem(async (tx) => {
    // stessa transazione: se l'aggiornamento fallisce, l'evento non risulta elaborato e Stripe lo rimanda
    if (!(await tx.run("insert into billing_events (id,type) values ($1,$2) on conflict do nothing", [ev.id, ev.type]))) return "duplicate";
    await tx.run(`insert into subscriptions (user_id,status,origin,stripe_customer_id,stripe_subscription_id,current_period_end,updated_at) values ($1,$2,'STRIPE',$3,$4,to_timestamp($5),to_timestamp($6))
      on conflict (user_id) do update set status=excluded.status,origin='STRIPE',stripe_customer_id=excluded.stripe_customer_id,stripe_subscription_id=excluded.stripe_subscription_id,
      current_period_end=excluded.current_period_end,updated_at=excluded.updated_at where subscriptions.origin='MANUAL' or subscriptions.updated_at<=excluded.updated_at`,
      [user, ev.type.endsWith("deleted") ? "CANCELED" : (STATUS[s.status] ?? "CANCELED"), typeof s.customer === "string" ? s.customer : s.customer.id, s.id, end ?? null, ev.created]);
    return "processed";
  });
}
