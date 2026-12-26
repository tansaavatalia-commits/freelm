import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { reset } from "@/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { AuthCard } from "@/components/auth-card";
import { Field } from "@/components/ui";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Nuova password"), robots: { index: false }, referrer: "no-referrer" }; }
export default async function Reset({ searchParams }: PageProps<"/reimposta">) { const tr = await getTr();
  const { token } = await searchParams;
  return <AuthCard title={tr("Scegli una nuova password")}>{typeof token === "string" ? <ActionForm action={reset} className="grid gap-4"><input type="hidden" name="token" value={token} /><Field label={tr("Nuova password")} name="password" type="password" autoComplete="new-password" required minLength={10} hint={tr("Almeno 10 caratteri. Uscirai da tutti i dispositivi.")} /><Submit>{tr("Salva la password")}</Submit></ActionForm> : <p>{tr("Manca il codice nel link.")} <Link className="link" href="/recupera">{tr("Richiedine uno nuovo")}</Link>.</p>}</AuthCard>;
}
