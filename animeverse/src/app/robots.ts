import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { env } from "@/server/env";
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/admin", "/media/", "/vai/", "/party/", "/libreria", "/impostazioni", "/notifiche", "/statistiche", "/a-caso"] }, sitemap: `${env().APP_URL}/sitemap.xml` };
}
