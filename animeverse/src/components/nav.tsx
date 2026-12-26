"use client";
import { useTr } from "#i18n";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { FORMAT, type Format } from "@/lib/labels";

const active = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));
export function NavLinks({ links }: { links: [string, string][] }) {
  const path = usePathname();
  return links.map(([href, label]) => <Link key={href} href={href} aria-current={active(path, href) ? "page" : undefined} className="relative whitespace-nowrap py-2 font-medium text-mist transition-colors hover:text-paper aria-[current=page]:text-paper aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-0 aria-[current=page]:after:-bottom-0.5 aria-[current=page]:after:h-0.5 aria-[current=page]:after:bg-koi">{label}</Link>);
}
export function TabBar({ profile }: { profile: string }) { const tr = useTr();
  const path = usePathname();
  if (path.startsWith("/admin")) return null;
  const tabs: [string, string, IconName][] = [["/", tr("Home"), "home"], ["/guarda", tr("Guarda"), "play"], ["/catalogo", tr("Catalogo"), "grid"], ["/community", tr("Community"), "chat"], [profile, profile === "/libreria" ? tr("Libreria") : tr("Accedi"), "user"]];
  return <nav aria-label={tr("Navigazione rapida")} className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-abyss/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">{tabs.map(([href, label, icon]) => (
    <Link key={href} href={href} aria-current={active(path, href) ? "page" : undefined} className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs text-mist aria-[current=page]:text-koi"><Icon name={icon} size={22} />{label}</Link>))}</nav>;
}
type Hit = { slug: string; title: string; year: number | null; format: Format };
/** Ricerca con suggerimenti (combobox ARIA). Senza JavaScript resta un form normale. */
export function Search({ onDone }: { onDone?: () => void }) { const tr = useTr();
  const [q, setQ] = useState(""), [hits, setHits] = useState<Hit[]>([]), [open, setOpen] = useState(false), [at, setAt] = useState(-1);
  const router = useRouter(), id = useId(), box = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (q.trim().length < 2) return;
    const ctl = new AbortController(), t = setTimeout(async () => {
      try { const r = await fetch(`/api/suggerimenti?q=${encodeURIComponent(q.trim())}`, { signal: ctl.signal }); if (r.ok) { setHits((await r.json()).items); setAt(-1); } } catch { /* digitazione successiva o rete assente */ }
    }, 160);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);
  const shown = open && q.trim().length > 1 ? hits : [];
  const go = (href: string) => { setOpen(false); setQ(""); router.push(href); onDone?.(); };
  return (
    <form ref={box} role="search" action="/catalogo" className="relative w-full" onBlur={(e) => { if (!box.current?.contains(e.relatedTarget)) setOpen(false); }}
      onSubmit={(e) => { e.preventDefault(); if (shown[at]) go(`/anime/${shown[at].slug}`); else if (q.trim()) go(`/catalogo?q=${encodeURIComponent(q.trim())}`); }}>
      <Icon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mist" />
      <input name="q" type="search" autoComplete="off" placeholder={tr("Cerca un anime")} aria-label={tr("Cerca un anime")} role="combobox" aria-expanded={shown.length > 0} aria-controls={id} aria-activedescendant={at >= 0 ? `${id}-${at}` : undefined}
        className="field !pl-10" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0; if (d && shown.length) { e.preventDefault(); setAt((at + d + shown.length) % shown.length); } }} />
      <ul id={id} role="listbox" aria-label={tr("Suggerimenti")} className={`absolute inset-x-0 top-full z-50 mt-1.5 overflow-hidden rounded-md border border-line bg-deep shadow-2xl ${shown.length ? "" : "hidden"}`}>
        {shown.map((h, i) => <li key={h.slug} id={`${id}-${i}`} role="option" aria-selected={i === at} className="flex cursor-pointer items-baseline justify-between gap-3 px-3 py-2.5 hover:bg-tide aria-selected:bg-tide" onMouseDown={(e) => e.preventDefault()} onClick={() => go(`/anime/${h.slug}`)}><span className="truncate">{h.title}</span><span className="shrink-0 text-sm text-mist">{tr(FORMAT[h.format])}{h.year ? `, ${h.year}` : ""}</span></li>)}
      </ul>
    </form>
  );
}
export function MobileSearch() { const tr = useTr();
  const ref = useRef<HTMLDialogElement>(null);
  return <><button type="button" className="grid size-11 place-items-center xl:hidden" aria-label={tr("Cerca")} onClick={() => { ref.current?.showModal(); ref.current?.querySelector("input")?.focus(); }}><Icon name="search" size={22} /></button>
    <dialog ref={ref} aria-label={tr("Cerca")} className="m-0 h-dvh max-h-none w-full max-w-none bg-abyss p-4 text-paper"><div className="flex gap-2"><Search onDone={() => ref.current?.close()} /><button type="button" aria-label={tr("Chiudi")} className="grid size-11 shrink-0 place-items-center" onClick={() => ref.current?.close()}><Icon name="close" /></button></div></dialog></>;
}
/** Menu a comparsa: si chiude con Esc, clic fuori o cambio pagina. */
export function Menu({ label, trigger, children }: { label: string; trigger: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null), path = usePathname();
  useEffect(() => { if (ref.current) ref.current.open = false; }, [path]);
  useEffect(() => {
    const shut = (e: Event) => { if (ref.current?.open && (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current.contains(e.target as Node))) ref.current.open = false; };
    document.addEventListener("click", shut); document.addEventListener("keydown", shut);
    return () => { document.removeEventListener("click", shut); document.removeEventListener("keydown", shut); };
  }, []);
  return <details ref={ref} className="relative"><summary aria-label={label} className="flex min-h-11 list-none items-center [&::-webkit-details-marker]:hidden">{trigger}</summary><div className="absolute right-0 top-full z-50 mt-1.5 w-60 rounded-md border border-line bg-deep p-1.5 shadow-2xl [&_a]:block [&_a]:rounded [&_a]:px-3 [&_a]:py-2.5 [&_a:hover]:bg-tide">{children}</div></details>;
}
/** Link vero, non navigazione interna: cambia il cookie e ricarica tutto nell'altra lingua. */
export function LangSwitch() {
  const path = usePathname(), to = useTr().lang === "it" ? "en" : "it";
  return <a href={`/api/lingua?${new URLSearchParams({ a: to, next: path })}`} lang={to} hrefLang={to} rel="nofollow" className="font-medium text-paper hover:text-koi">{to === "it" ? "Italiano" : "English"}</a>;
}
