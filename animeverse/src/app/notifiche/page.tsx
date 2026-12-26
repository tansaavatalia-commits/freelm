import { getTr } from "@/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { requireViewer } from "@/server/auth";
import { notifications } from "@/server/community";
import { markRead } from "@/actions/community";
import { CallButton } from "@/components/form";
import { Empty, PageHead } from "@/components/ui";
import { ago } from "@/lib/labels";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return { title: tr("Notifiche"), robots: { index: false } }; }
export default async function Notifications() { const tr = await getTr();
  const v = await requireViewer("/notifiche"), items = await notifications(v);
  return <><PageHead title={tr("Notifiche")} /><div className="wrap"><div className="max-w-2xl">{v.unread > 0 && <div className="mb-4"><CallButton action={markRead} input={null}>{tr("Segna tutte come lette")}</CallButton></div>}
    {items.length ? <ul>{items.map((n) => <li key={n.id} className="border-b border-line/60"><Link href={n.link} className="flex items-start gap-3 py-4 hover:text-koi"><span aria-hidden className={`mt-2 size-2 shrink-0 rounded-full ${n.read_at ? "bg-transparent" : "bg-koi"}`} /><span><span className={n.read_at ? "text-mist" : "font-medium"}>{!n.read_at && <span className="sr-only">{tr("Da leggere:")} </span>}{tr(n.body)}</span><span className="block text-sm text-mist">{ago(n.created_at, tr.lang)}</span></span></Link></li>)}</ul> : <Empty title={tr("Nessuna notifica")}>{tr("Ti avvisiamo per nuovi episodi delle serie che segui, risposte e nuovi follower.")}</Empty>}</div></div></>;
}
