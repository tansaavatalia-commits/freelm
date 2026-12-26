import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", name: "ANIMENITROX", short_name: "ANIMENITROX", description: "Catalogo, streaming autorizzato e community anime.", lang: "it", start_url: "/", scope: "/", display: "standalone", background_color: "#06141a", theme_color: "#06141a", categories: ["entertainment", "video"],
    icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" }, { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }],
    shortcuts: [{ name: "Libreria", url: "/libreria" }, { name: "Calendario", url: "/calendario" }, { name: "Chiedi un consiglio", url: "/ai" }],
  };
}
