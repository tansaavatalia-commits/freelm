import type { Metadata } from "next";
import { forgot } from "@/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { AuthCard } from "@/components/auth-card";
import { Field } from "@/components/ui";

export const metadata: Metadata = { title: "Recupera la password", robots: { index: false } };
export default function Forgot() {
  return <AuthCard title="Recupera la password"><p className="mb-4 text-mist">Scrivi l&apos;email dell&apos;account: ti mandiamo un link per scegliere una nuova password.</p><ActionForm action={forgot} className="grid gap-4"><Field label="Email" name="email" type="email" autoComplete="email" required /><Submit>Invia il link</Submit></ActionForm></AuthCard>;
}
