import { notFound } from "next/navigation";
import { requireViewer, type Viewer } from "./auth";
import type { Role } from "./db";

export const AREAS: { href: string; label: string; roles: Role[] }[] = [
  { href: "/admin", label: "Panoramica", roles: ["moderator", "editor"] }, { href: "/admin/ricavi", label: "Ricavi", roles: [] },
  { href: "/admin/catalogo", label: "Catalogo", roles: ["editor"] }, { href: "/admin/licenze", label: "Licenze", roles: ["editor"] }, { href: "/admin/home", label: "Homepage", roles: ["editor"] }, { href: "/admin/richieste", label: "Richieste", roles: ["editor"] },
  { href: "/admin/moderazione", label: "Moderazione", roles: ["moderator"] }, { href: "/admin/copyright", label: "Copyright", roles: [] }, { href: "/admin/utenti", label: "Utenti", roles: [] },
  { href: "/admin/impostazioni", label: "Impostazioni", roles: [] }, { href: "/admin/registro", label: "Registro", roles: [] },
];
/** Le pagine dello staff rispondono 404 a chi non ha il ruolo: non rivelano nemmeno di esistere. */
export async function requireStaff(...roles: Role[]): Promise<Viewer> {
  const v = await requireViewer("/admin");
  if (v.role !== "admin" && !roles.includes(v.role)) notFound();
  return v;
}
