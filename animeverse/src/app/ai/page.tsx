import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import { getViewer } from "@/server/auth";
import { aiEnabled } from "@/server/ai/client";
import { Assistant } from "@/components/assistant";
import { PageHead } from "@/components/ui";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Chiedi un consiglio"), description: tr("Descrivi a parole tue l'anime che cerchi: ti rispondiamo con titoli reali del catalogo."), alternates: { canonical: "/ai" } }; }
export default async function Ai({ searchParams }: PageProps<"/ai">) { const tr = await getTr();
  const [v, on, { q }] = await Promise.all([getViewer(), aiEnabled(), searchParams]);
  return <><PageHead title={tr("Cosa guardo stasera?")}><p>{tr("Descrivilo a parole tue: un titolo che ti è piaciuto, il tono, quanti episodi. Rispondo solo con titoli del catalogo.")}{!on && tr(" Per ora interpreto la richiesta con regole automatiche, senza modello AI.")}</p></PageHead><div className="wrap"><Assistant ai={on} name={v?.displayName ?? null} first={typeof q === "string" ? q.slice(0, 500) : ""} /></div></>;
}
