import type { Metadata } from "next";
import { AREAS, requireStaff } from "@/server/admin";
import { AdminNav } from "@/components/admin-nav";
export const metadata: Metadata = { title: { default: "Control Center", template: "%s | Control Center" }, robots: { index: false, follow: false } };
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const v = await requireStaff("moderator", "editor");
  return <div className="wrap grid items-start gap-x-10 gap-y-6 pt-6 lg:grid-cols-[11rem_1fr] lg:pt-10"><AdminNav items={AREAS.filter((a) => v.role === "admin" || a.roles.includes(v.role)).map(({ href, label }) => ({ href, label }))} /><div className="min-w-0">{children}</div></div>;
}
