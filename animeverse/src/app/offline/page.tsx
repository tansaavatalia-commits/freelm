import type { Metadata } from "next";
export const metadata: Metadata = { title: "Sei offline", robots: { index: false } };
export default function Offline() { return <div className="wrap grid min-h-[60vh] place-items-center text-center"><div><h1 className="display text-3xl">Sei offline</h1><p className="mt-3 text-mist">Controlla la connessione, poi ricarica la pagina.</p></div></div>; }
