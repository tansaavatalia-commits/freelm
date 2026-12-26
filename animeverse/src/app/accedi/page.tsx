import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { localPath } from "@/lib/text";
import { getViewer } from "@/server/auth";
import { login } from "@/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { AuthCard } from "@/components/auth-card";
import { Field } from "@/components/ui";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Accedi"), robots: { index: false } }; }
export default async function Login({ searchParams }: PageProps<"/accedi">) { const tr = await getTr();
  const p = await searchParams, next = typeof p.next === "string" ? p.next : "/";
  if (await getViewer()) redirect(localPath(next));
  return <AuthCard title={tr("Bentornato")} foot={<>{tr("Non hai un account?")} <Link className="link" href={`/registrati?next=${encodeURIComponent(next)}`}>{tr("Registrati")}</Link></>}>
    {p.reimpostata && <p role="status" className="mb-4 text-mint">{tr("Password aggiornata: ora puoi accedere.")}</p>}
    <ActionForm action={login} className="grid gap-4"><input type="hidden" name="next" value={next} /><Field label={tr("Email")} name="email" type="email" autoComplete="email" required /><Field label={tr("Password")} name="password" type="password" autoComplete="current-password" required /><Submit>{tr("Accedi")}</Submit><p><Link className="link text-sm" href="/recupera">{tr("Password dimenticata?")}</Link></p></ActionForm></AuthCard>;
}
