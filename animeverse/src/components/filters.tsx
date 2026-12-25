"use client";
import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";

/** Applica i filtri appena cambiano; senza JavaScript c'è il pulsante "Applica". */
export function FilterForm({ children }: { children: ReactNode }) {
  const router = useRouter(), [pending, start] = useTransition();
  const go = (form: HTMLFormElement) => {
    const p = new URLSearchParams(), multi = new Map<string, string[]>();
    for (const [k, v] of new FormData(form)) if (typeof v === "string" && v.trim()) { if (k === "genere" || k === "escludi") multi.set(k, [...(multi.get(k) ?? []), v]); else p.set(k, v.trim()); }
    multi.forEach((v, k) => p.set(k, v.join(",")));
    start(() => router.push(`/catalogo?${p.toString().replaceAll("%2C", ",")}`, { scroll: false }));
  };
  return <form action="/catalogo" aria-busy={pending} className={`transition-opacity ${pending ? "opacity-60" : ""}`} onSubmit={(e) => { e.preventDefault(); go(e.currentTarget); }}
    onChange={(e) => { const t = e.target as HTMLElement; if (t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && t.type === "checkbox")) go(e.currentTarget); }}>{children}</form>;
}
