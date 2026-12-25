import type { NextConfig } from "next";

const imageHosts = (process.env.IMAGE_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean);

// Solo in Codespaces: il suo proxy cambia host, e Next va avvisato che le due forme sono lo stesso sito.
const codespace = process.env.CODESPACE_NAME ? [`${process.env.CODESPACE_NAME}-${process.env.PORT ?? 3000}.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN ?? "app.github.dev"}`, `localhost:${process.env.PORT ?? 3000}`] : undefined;

const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  outputFileTracingRoot: import.meta.dirname,
  turbopack: { root: import.meta.dirname },
  images: {
    localPatterns: [{ pathname: "/uploads/**" }],
    // Anteprime dei video ufficiali: le chiede il nostro server, così YouTube non vede chi visita il sito.
    remotePatterns: [{ protocol: "https", hostname: "i.ytimg.com", pathname: "/vi/**" }, ...imageHosts.map((hostname) => ({ protocol: "https" as const, hostname }))],
    minimumCacheTTL: 86400,
  },
  experimental: { serverActions: { bodySizeLimit: "6mb", allowedOrigins: codespace } },
};
export default config;
