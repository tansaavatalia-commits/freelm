// Ricrea il database dei test end-to-end e lo riempie. Si rifiuta di toccare database senza suffisso _e2e.
import { execFileSync } from "node:child_process";
import pg from "pg";
import { migrate } from "../../scripts/migrate";
import { seed } from "../../scripts/seed";
import { pool, withSystem } from "@/server/db";
import { GENRES } from "@/server/importers/genres";
import { createUser } from "@/server/auth";

const url = process.env.DATABASE_URL ?? "";
if (!/\/[^/?]+_e2e(\?|$)/.test(url)) throw new Error("Il database end-to-end deve finire in _e2e.");
const c = new pg.Client({ connectionString: url });
await c.connect(); await c.query("drop schema if exists app cascade; drop schema public cascade; create schema public"); await c.end();
await migrate(url, () => {});
await seed();
execFileSync("npx", ["tsx", "scripts/demo-media.ts", "--only=test"], { stdio: "inherit" });

const genres = ["azione", "fantasy", "commedia", "mecha", "horror", "romance"];
await withSystem(async (tx) => {
  for (const g of genres) await tx.run("insert into genres (slug,name) values ($1,$2) on conflict do nothing", [g, GENRES[g as keyof typeof GENRES]]);
  for (let i = 1; i <= 60; i++) {
    const airing = i % 4 === 0, g = [genres[i % 6]!, genres[(i * 5 + 1) % 6]!];
    const { id } = (await tx.one<{ id: number }>(`insert into anime (slug,title,title_original,description,format,status,year,season,start_date,episode_count,base_popularity)
      values ($1,$2,'試験作品',$3,$4::anime_format,$5::anime_status,$6::int,'FALL',make_date($6::int,10,3),$7,$8) returning id`,
      [`serie-di-prova-${i}`, i === 1 ? "Solo Leveling di prova" : `Serie di prova ${i}`, `Trama della serie ${i}. ${"Una storia inventata per i test. ".repeat(8)}`, i % 9 === 0 ? "MOVIE" : "TV", airing ? "AIRING" : "FINISHED", airing ? new Date().getFullYear() : 1990 + (i % 30), 6 + (i * 7) % 60, i === 1 ? 500 : 200 - i]))!;
    for (const s of new Set(g)) await tx.run("insert into anime_genres select $1,id from genres where slug=$2 on conflict do nothing", [id, s]);
    await tx.run("insert into official_links (anime_id,platform,url) values ($1,'Piattaforma di prova',$2)", [id, `https://www.piattaforma.example/serie/${i}`]);
    if (airing) {
      const s = (await tx.one<{ id: number }>("insert into seasons (anime_id,number) values ($1,1) returning id", [id]))!;
      for (const n of [1, 2]) await tx.run("insert into episodes (anime_id,season_id,number,title,aired_at) values ($1,$2,$3,$4,now()+make_interval(days=>$5,hours=>$6))", [id, s.id, n, `Puntata ${n}`, n * 2 - 3, i % 12]);
    }
  }
});
const admin = await createUser({ email: "admin@example.com", password: "prova-1234-admin", username: "capo" });
await withSystem((tx) => tx.run("update users set role='admin' where id=$1", [admin]));
const vip = await createUser({ email: "premium@example.com", password: "prova-1234-admin", username: "abbonata" });
await withSystem((tx) => tx.run("insert into subscriptions (user_id,status,origin,current_period_end) values ($1,'ACTIVE','MANUAL',now()+interval '30 days')", [vip]));
await pool().end();
