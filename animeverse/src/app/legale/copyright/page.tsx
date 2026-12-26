import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import { connection } from "next/server";
import { copyrightClaim } from "@/actions/community";
import { ActionForm, Submit } from "@/components/form";
import { Legal, Owner } from "@/components/legal";
import { Area, Check, Field } from "@/components/ui";
export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Segnala una violazione"), alternates: { canonical: "/legale/copyright" } }; }
export default async function Copyright() { const tr = await getTr();
  await connection();
  return <Legal title={tr("Segnala una violazione")}><p className="!mt-0">{tr("Se un contenuto usa una tua opera senza permesso, scrivici da qui. Non serve un account. Una persona esamina ogni segnalazione e, se è plausibile, il contenuto viene sospeso durante la verifica.")}</p><Owner />
    <ActionForm action={copyrightClaim} resetOnOk className="mt-8 grid gap-4"><Field label={tr("Nome o società")} name="claimant" autoComplete="organization" required /><Field label={tr("Email")} name="email" type="email" autoComplete="email" required /><Field label={tr("Opera di cui hai i diritti")} name="work" required /><Field label={tr("Link della pagina")} name="url" type="url" required /><Area label={tr("Cosa viene violato e a che titolo segnali")} name="statement" rows={6} required minLength={20} maxLength={4000} /><Check name="goodFaith" required label={tr("Dichiaro in buona fede che le informazioni sono esatte e che sono il titolare dei diritti o un suo incaricato.")} /><Submit>{tr("Invia segnalazione")}</Submit></ActionForm></Legal>;
}
