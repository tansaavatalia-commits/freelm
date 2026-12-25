// Calcola i vettori per la ricerca semantica: solo schede nuove o con testo cambiato.
import { withSystem, pool } from "@/server/db";
import { embed, embeddingsConfigured } from "@/server/ai/client";
import { env } from "@/server/env";
import { sha } from "@/server/crypto";
import { chunk } from "@/server/importers/http";

if (!embeddingsConfigured()) { console.error("Servono AI_BASE_URL e AI_EMBEDDING_MODEL."); process.exit(2); }
const model = env().AI_EMBEDDING_MODEL!;
const rows = await withSystem((tx) => tx.many<{ id: number; text: string; content_hash: string | null; model: string | null }>(`
  select a.id,concat_ws('. ',a.title,a.title_original,(select string_agg(g.name,', ') from anime_genres x join genres g on g.id=x.genre_id where x.anime_id=a.id),left(a.description,1200)) as text,v.content_hash,v.model
  from anime a left join anime_embeddings v on v.anime_id=a.id where a.is_published order by a.base_popularity desc`));
const todo = rows.map((r) => ({ ...r, hash: sha(r.text) })).filter((r) => r.hash !== r.content_hash || r.model !== model);
for (const g of chunk(todo, 64)) {
  const v = await embed(g.map((r) => r.text));
  await withSystem(async (tx) => { for (const [i, r] of g.entries()) await tx.run("insert into anime_embeddings values ($1,$2,$3,$4) on conflict (anime_id) do update set model=excluded.model,content_hash=excluded.content_hash,vector=excluded.vector", [r.id, model, r.hash, v[i]]); });
}
console.log(`Vettori aggiornati: ${todo.length} su ${rows.length}`);
await pool().end();
