import type { Metadata } from "next";
import Link from "next/link";
import { requireViewer } from "@/server/auth";
import { notifications } from "@/server/community";
import { markRead } from "@/actions/community";
import { CallButton } from "@/components/form";
import { Empty, PageHead } from "@/components/ui";
import { ago } from "@/lib/labels";

export const metadata: Metadata = { title: "Notifiche", robots: { index: false } };
export default async function Notifications() {
  const v = await requireViewer("/notifiche"), items = await notifications(v);
  return <><PageHead title="Notifiche" /><div className="wrap"><div className="max-w-2xl">{v.unread > 0 && <div className="mb-4"><CallButton action={markRead} input={null}>Segna tutte come lette</CallButton></div>}
    {items.length ? <ul>{items.map((n) => <li key={n.id} className="border-b border-line/60"><Link href={n.link} className="flex items-start gap-3 py-4 hover:text-koi"><span aria-hidden className={`mt-2 size-2 shrink-0 rounded-full ${n.read_at ? "bg-transparent" : "bg-koi"}`} /><span><span className={n.read_at ? "text-mist" : "font-medium"}>{!n.read_at && <span className="sr-only">Da leggere: </span>}{n.body}</span><span className="block text-sm text-mist">{ago(n.created_at)}</span></span></Link></li>)}</ul> : <Empty title="Nessuna notifica">Ti avvisiamo per nuovi episodi delle serie che segui, risposte e nuovi follower.</Empty>}</div></div></>;
}
