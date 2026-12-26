import { useTr } from "#i18n";
import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Sei offline"), robots: { index: false } }; }
export default function Offline() { const tr = useTr(); return <div className="wrap grid min-h-[60vh] place-items-center text-center"><div><h1 className="display text-3xl">{tr("Sei offline")}</h1><p className="mt-3 text-mist">{tr("Controlla la connessione, poi ricarica la pagina.")}</p></div></div>; }
