import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { GUIDES } from "@/content/guides";
import { env } from "@/server/env";
import { withActor } from "@/server/db";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const base = env().APP_URL;
  const d = await withActor(null, async (tx) => ({
    anime: await tx.many<{ slug: string; updated_at: Date }>("select slug,updated_at from anime order by base_popularity desc limit 38000"),
    watch: await tx.many<{ id: number }>("select e.id from episodes e where e.anime_id in (select app.watchable_anime()) and app.playable(e.id) limit 10000"),
    talk: await tx.many<{ id: number; last_activity_at: Date }>("select id,last_activity_at from discussions where status='VISIBLE' order by last_activity_at desc limit 1500"),
  }));
  return [
    ...["", "/guarda", "/guides", "/catalogo", "/calendario", "/community", "/ai", "/richieste", "/premium", "/pubblicita"].map((p) => ({ url: `${base}${p}`, changeFrequency: "daily" as const })),
    ...GUIDES.map((g) => ({ url: `${base}/guides/${g.slug}`, lastModified: g.date })),
    ...d.anime.map((a) => ({ url: `${base}/anime/${a.slug}`, lastModified: a.updated_at })), ...d.watch.map((e) => ({ url: `${base}/guarda/${e.id}` })), ...d.talk.map((t) => ({ url: `${base}/community/${t.id}`, lastModified: t.last_activity_at })),
  ];
}
