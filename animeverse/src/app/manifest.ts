import type { MetadataRoute } from "next";
import { getTr } from "@/i18n/server";
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const tr = await getTr();
  return {
    id: "/", name: "ANIMENITROX", short_name: "ANIMENITROX", description: tr("Catalogo, streaming autorizzato e community anime."), lang: tr.lang, start_url: "/", scope: "/", display: "standalone", background_color: "#06141a", theme_color: "#06141a", categories: ["entertainment", "video"],
    icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" }, { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }],
    shortcuts: [{ name: tr("Libreria"), url: "/libreria" }, { name: tr("Calendario"), url: "/calendario" }, { name: tr("Chiedi un consiglio"), url: "/ai" }],
  };
}
