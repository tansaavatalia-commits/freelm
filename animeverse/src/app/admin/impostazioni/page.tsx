import type { Metadata } from "next";
import { requireStaff } from "@/server/admin";
import { env } from "@/server/env";
import { billingMode } from "@/server/billing";
import { aiConfigured, aiSettings, embeddingsConfigured } from "@/server/ai/client";
import { saveAi } from "@/actions/admin";
import { ActionForm, Submit } from "@/components/form";
import { AHead, Box, Pill, Scroll } from "@/components/admin";
import { Check, Field } from "@/components/ui";

export const metadata: Metadata = { title: "Impostazioni" };
export default async function Settings() {
  await requireStaff();
  const e = env(), ai = await aiSettings(), mode = billingMode();
  const rows: [string, boolean, string, string][] = [
    ["Modello AI", aiConfigured(), e.AI_MODEL.join(", "), "AI_BASE_URL, AI_API_KEY, AI_MODEL"], ["Ricerca semantica", embeddingsConfigured(), e.AI_EMBEDDING_MODEL ?? "", "AI_EMBEDDING_MODEL, poi npm run db:embed"],
    ["Email (Resend)", !!e.RESEND_API_KEY, e.EMAIL_FROM, "RESEND_API_KEY, EMAIL_FROM"], ["Pagamenti (Stripe)", mode !== "off", mode === "live" ? "Reali" : mode === "test" ? "Di prova" : "", "STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_PREMIUM"],
    ["Mux", !!(e.MUX_SIGNING_KEY_ID && e.MUX_SIGNING_PRIVATE_KEY), "", "MUX_SIGNING_KEY_ID, MUX_SIGNING_PRIVATE_KEY"], ["Cloudflare Stream", !!(e.CF_STREAM_CUSTOMER_CODE && e.CF_STREAM_KEY_ID && e.CF_STREAM_PRIVATE_KEY), "", "CF_STREAM_CUSTOMER_CODE, CF_STREAM_KEY_ID, CF_STREAM_PRIVATE_KEY"], ["Host video esterni", e.MEDIA_HOSTS.length > 0, e.MEDIA_HOSTS.join(", "), "MEDIA_HOSTS"],
  ];
  return <><AHead title="Impostazioni" /><Box title="Assistente AI"><ActionForm action={saveAi} className="grid items-end gap-4 sm:grid-cols-3"><Field label="Domande al giorno, gratis" name="free" type="number" min={0} required defaultValue={ai.dailyFree} /><Field label="Domande al giorno, Premium" name="premium" type="number" min={0} required defaultValue={ai.dailyPremium} /><div className="flex items-center gap-4"><Check name="enabled" label="Attivo" defaultChecked={ai.enabled} /><Submit>Salva</Submit></div></ActionForm><p className="mt-3 text-sm text-mist">Spento o oltre la quota, l&apos;assistente continua con la ricerca a regole, senza costi.</p></Box>
    <Box title="Servizi collegati"><p className="mb-3 text-mist">Le chiavi stanno solo nelle variabili d&apos;ambiente del server: qui vedi se ci sono, mai il loro valore.</p><Scroll><table className="table"><thead><tr><th>Servizio</th><th>Stato</th><th>Variabili</th></tr></thead><tbody>{rows.map(([n, ok, info, vars]) => <tr key={n}><td className="font-semibold">{n}</td><td><Pill tone={ok ? "mint" : "mist"}>{ok ? "Configurato" : "Da configurare"}</Pill>{ok && info && <span className="mt-1 block text-mist">{info}</span>}</td><td className="text-mist">{vars}</td></tr>)}</tbody></table></Scroll></Box></>;
}
