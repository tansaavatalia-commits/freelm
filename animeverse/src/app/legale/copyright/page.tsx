import type { Metadata } from "next";
import { connection } from "next/server";
import { copyrightClaim } from "@/actions/community";
import { ActionForm, Submit } from "@/components/form";
import { Legal, Owner } from "@/components/legal";
import { Area, Check, Field } from "@/components/ui";
export const metadata: Metadata = { title: "Segnala una violazione", alternates: { canonical: "/legale/copyright" } };
export default async function Copyright() {
  await connection();
  return <Legal title="Segnala una violazione"><p className="!mt-0">Se un contenuto usa una tua opera senza permesso, scrivici da qui. Non serve un account. Una persona esamina ogni segnalazione e, se è plausibile, il contenuto viene sospeso durante la verifica.</p><Owner />
    <ActionForm action={copyrightClaim} resetOnOk className="mt-8 grid gap-4"><Field label="Nome o società" name="claimant" autoComplete="organization" required /><Field label="Email" name="email" type="email" autoComplete="email" required /><Field label="Opera di cui hai i diritti" name="work" required /><Field label="Link della pagina" name="url" type="url" required /><Area label="Cosa viene violato e a che titolo segnali" name="statement" rows={6} required minLength={20} maxLength={4000} /><Check name="goodFaith" required label="Dichiaro in buona fede che le informazioni sono esatte e che sono il titolare dei diritti o un suo incaricato." /><Submit>Invia segnalazione</Submit></ActionForm></Legal>;
}
