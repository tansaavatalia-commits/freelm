import type { Metadata } from "next";
import { requireViewer } from "@/server/auth";
import { createDiscussion } from "@/actions/community";
import { ActionForm, Submit } from "@/components/form";
import { Area, Check, Field, PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Nuova discussione", robots: { index: false } };
export default async function New({ searchParams }: PageProps<"/community/nuova">) {
  await requireViewer("/community/nuova");
  const { anime } = await searchParams;
  return <><PageHead title="Nuova discussione" /><div className="wrap"><ActionForm action={createDiscussion} className="grid max-w-2xl gap-4"><Field label="Titolo" name="title" required minLength={5} maxLength={140} /><Field label="Anime collegato (facoltativo)" name="animeSlug" defaultValue={typeof anime === "string" ? anime : ""} placeholder="one-piece" hint="L'ultima parte dell'indirizzo della sua scheda." /><Area label="Messaggio" name="body" rows={8} required maxLength={8000} /><Check name="spoiler" label="Contiene spoiler" /><Submit>Pubblica</Submit></ActionForm></div></>;
}
