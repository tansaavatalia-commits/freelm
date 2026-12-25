import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getViewer } from "@/server/auth";
import { register } from "@/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { AuthCard } from "@/components/auth-card";
import { Check, Field } from "@/components/ui";

export const metadata: Metadata = { title: "Registrati", robots: { index: false } };
export default async function Register({ searchParams }: PageProps<"/registrati">) {
  const p = await searchParams, next = typeof p.next === "string" ? p.next : "/";
  if (await getViewer()) redirect("/");
  return <AuthCard title="Crea il tuo account" foot={<>Hai già un account? <Link className="link" href={`/accedi?next=${encodeURIComponent(next)}`}>Accedi</Link></>}>
    <ActionForm action={register} className="grid gap-4"><input type="hidden" name="next" value={next} />
      <Field label="Nome utente" name="username" autoComplete="username" required minLength={3} maxLength={20} pattern="[A-Za-z0-9_]{3,20}" hint="Lettere, numeri e _. È il nome che vedono gli altri." />
      <Field label="Email" name="email" type="email" autoComplete="email" required hint="Resta privata. La usiamo solo per l'accesso." /><Field label="Password" name="password" type="password" autoComplete="new-password" required minLength={10} hint="Almeno 10 caratteri." />
      <Check name="age" required label="Ho almeno 14 anni" /><Check name="terms" required label={<>Accetto i <Link className="link" href="/legale/termini">termini</Link> e ho letto l&apos;<Link className="link" href="/legale/privacy">informativa sulla privacy</Link></>} /><Submit>Crea account</Submit></ActionForm></AuthCard>;
}
