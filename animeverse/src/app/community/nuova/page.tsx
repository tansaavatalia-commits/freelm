import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import { requireViewer } from "@/server/auth";
import { createDiscussion } from "@/actions/community";
import { ActionForm, Submit } from "@/components/form";
import { Area, Check, Field, PageHead } from "@/components/ui";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Nuova discussione"), robots: { index: false } }; }
export default async function New({ searchParams }: PageProps<"/community/nuova">) { const tr = await getTr();
  await requireViewer("/community/nuova");
  const { anime } = await searchParams;
  return <><PageHead title={tr("Nuova discussione")} /><div className="wrap"><ActionForm action={createDiscussion} className="grid max-w-2xl gap-4"><Field label={tr("Titolo")} name="title" required minLength={5} maxLength={140} /><Field label={tr("Anime collegato (facoltativo)")} name="animeSlug" defaultValue={typeof anime === "string" ? anime : ""} placeholder={tr("one-piece")} hint={tr("L'ultima parte dell'indirizzo della sua scheda.")} /><Area label={tr("Messaggio")} name="body" rows={8} required maxLength={8000} /><Check name="spoiler" label={tr("Contiene spoiler")} /><Submit>{tr("Pubblica")}</Submit></ActionForm></div></>;
}
