import type { Metadata } from "next";
import Link from "next/link";
import { reset } from "@/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { AuthCard } from "@/components/auth-card";
import { Field } from "@/components/ui";

export const metadata: Metadata = { title: "Nuova password", robots: { index: false }, referrer: "no-referrer" };
export default async function Reset({ searchParams }: PageProps<"/reimposta">) {
  const { token } = await searchParams;
  return <AuthCard title="Scegli una nuova password">{typeof token === "string" ? <ActionForm action={reset} className="grid gap-4"><input type="hidden" name="token" value={token} /><Field label="Nuova password" name="password" type="password" autoComplete="new-password" required minLength={10} hint="Almeno 10 caratteri. Uscirai da tutti i dispositivi." /><Submit>Salva la password</Submit></ActionForm> : <p>Manca il codice nel link. <Link className="link" href="/recupera">Richiedine uno nuovo</Link>.</p>}</AuthCard>;
}
