import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getViewer } from "@/server/auth";
import { register } from "@/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { AuthCard } from "@/components/auth-card";
import { Check, Field } from "@/components/ui";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Registrati"), robots: { index: false } }; }
export default async function Register({ searchParams }: PageProps<"/registrati">) { const tr = await getTr();
  const p = await searchParams, next = typeof p.next === "string" ? p.next : "/";
  if (await getViewer()) redirect("/");
  return <AuthCard title={tr("Crea il tuo account")} foot={<>{tr("Hai già un account?")} <Link className="link" href={`/accedi?next=${encodeURIComponent(next)}`}>{tr("Accedi")}</Link></>}>
    <ActionForm action={register} className="grid gap-4"><input type="hidden" name="next" value={next} />
      <Field label={tr("Nome utente")} name="username" autoComplete="username" required minLength={3} maxLength={20} pattern="[A-Za-z0-9_]{3,20}" hint={tr("Lettere, numeri e _. È il nome che vedono gli altri.")} />
      <Field label={tr("Email")} name="email" type="email" autoComplete="email" required hint={tr("Resta privata. La usiamo solo per l'accesso.")} /><Field label={tr("Password")} name="password" type="password" autoComplete="new-password" required minLength={10} hint={tr("Almeno 10 caratteri.")} />
      <Check name="age" required label={tr("Ho almeno 14 anni")} /><Check name="terms" required label={<>{tr("Accetto i")} <Link className="link" href="/legale/termini">{tr("termini")}</Link> {tr("e ho letto l'")}<Link className="link" href="/legale/privacy">{tr("informativa sulla privacy")}</Link></>} /><Submit>{tr("Crea account")}</Submit></ActionForm></AuthCard>;
}
