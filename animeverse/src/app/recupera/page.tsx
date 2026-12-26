import { useTr } from "#i18n";
import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import { forgot } from "@/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { AuthCard } from "@/components/auth-card";
import { Field } from "@/components/ui";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Recupera la password"), robots: { index: false } }; }
export default function Forgot() { const tr = useTr();
  return <AuthCard title={tr("Recupera la password")}><p className="mb-4 text-mist">{tr("Scrivi l'email dell'account: ti mandiamo un link per scegliere una nuova password.")}</p><ActionForm action={forgot} className="grid gap-4"><Field label={tr("Email")} name="email" type="email" autoComplete="email" required /><Submit>{tr("Invia il link")}</Submit></ActionForm></AuthCard>;
}
