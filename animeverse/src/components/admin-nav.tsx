"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
export function AdminNav({ items }: { items: { href: string; label: string }[] }) {
  const path = usePathname(), on = (h: string) => (h === "/admin" ? path === h : path.startsWith(h) || (h === "/admin/catalogo" && path.startsWith("/admin/episodi")));
  return <nav aria-label="Control Center" className="-mx-1 flex gap-1 overflow-x-auto [scrollbar-width:none] lg:sticky lg:top-24 lg:grid">{items.map((i) => <Link key={i.href} href={i.href} aria-current={on(i.href) ? "page" : undefined} className="whitespace-nowrap rounded px-3 py-2 text-mist hover:bg-deep hover:text-paper aria-[current=page]:bg-tide aria-[current=page]:font-semibold aria-[current=page]:text-paper">{i.label}</Link>)}</nav>;
}
