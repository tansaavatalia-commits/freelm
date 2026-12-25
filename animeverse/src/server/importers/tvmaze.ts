// TVmaze: CC BY-SA 4.0. Palinsesto giapponese, titoli episodi e date. Limite: 20 richieste ogni 10 s.
import { withSystem } from "../db";
import { clip } from "@/lib/text";
import { getJson, paced } from "./http";
import { mapGenres } from "./genres";
import { refreshStatus, saveAnime, saveEpisodes, type EpisodeInput } from "./save";

type Show = { id: number; url: string; name: string; type: string; language: string | null; genres: string[]; status: string; premiered: string | null; ended: string | null; averageRuntime: number | null; weight: number; summary: string | null };
type Ep = { season: number; number: number | null; name: string; airstamp: string | null; runtime: number | null; type?: string };
const API = "https://api.tvmaze.com", SOURCE = "TVmaze (CC BY-SA 4.0)";
const toEp = (e: Ep): EpisodeInput => ({ season: e.season, number: e.number!, title: /^Episode \d+$/.test(e.name) ? "" : e.name.slice(0, 200), airedAt: e.airstamp, durationMin: e.runtime });
const valid = (e: Ep) => e.number !== null && e.season < 3000 && (!e.type || e.type === "regular");

export async function importSchedule({ past = 7, future = 14, log = console.log } = {}) {
  const days = Array.from({ length: past + future + 1 }, (_, i) => new Date(Date.now() + (i - past) * 864e5).toISOString().slice(0, 10));
  const shows = new Map<number, { show: Show; eps: Ep[] }>();
  await paced(days, 2, async (d) => {
    for (const e of (await getJson<(Ep & { show: Show })[]>(`${API}/schedule?country=JP&date=${d}`)) ?? []) {
      if (e.show.type !== "Animation" || e.show.language !== "Japanese" || !valid(e)) continue;
      const s = shows.get(e.show.id) ?? { show: e.show, eps: [] };
      s.eps.push(e); shows.set(e.show.id, s);
    }
  });
  let created = 0;
  await withSystem(async (tx) => {
    for (const { show, eps } of shows.values()) {
      let a = await tx.one<{ id: number }>("select id from anime where external_ids->>'tvmaze' = $1 order by base_popularity desc limit 1", [String(show.id)]);
      if (!a) {
        const text = clip((show.summary ?? "").replace(/<[^>]+>/g, " "), 1100);
        const id = await saveAnime(tx, {
          key: { name: "tvmaze", id: String(show.id) }, title: show.name, titleOriginal: null, titleAlt: [], format: "TV", startDate: show.premiered, endDate: show.ended, episodeCount: null,
          durationMin: show.averageRuntime, director: null, audio: ["ja"], popularity: Math.round(show.weight / 10), genres: mapGenres(show.genres), studios: [], externalIds: {}, links: [],
          description: text ? { text, credit: "TVmaze, CC BY-SA 4.0 (in inglese)", url: show.url } : null, source: SOURCE,
        });
        a = { id: id! }; created++;
      }
      await saveEpisodes(tx, a.id, eps.map(toEp), SOURCE);
      await tx.run("update anime set external_ids = external_ids || jsonb_build_object('tvmaze_status',$2::text) where id = $1", [a.id, show.status]);
    }
    await refreshStatus(tx);
  });
  log(`TVmaze: ${shows.size} serie in palinsesto, ${created} nuove schede`);
}

/** Elenco completo degli episodi per i titoli più noti (o quelli in onda) che ancora non lo hanno. */
export async function importEpisodes({ limit = 120, log = console.log } = {}) {
  const todo = await withSystem((tx) => tx.many<{ id: number; tv: string }>(`
    select a.id, a.external_ids->>'tvmaze' as tv from anime a where a.external_ids ? 'tvmaze' and a.format in ('TV','ONA') and a.metadata_source <> 'editoriale'
      and (select count(*) from episodes e where e.anime_id = a.id) < coalesce(a.episode_count, 24)
      and not a.external_ids ? 'episodes_at' order by (a.status = 'AIRING') desc, a.base_popularity desc limit $1`, [limit]));
  let n = 0;
  await paced(todo, 1.8, async ({ id, tv }) => {
    const s = await getJson<Show & { _embedded: { episodes: Ep[] } }>(`${API}/shows/${tv}?embed=episodes`);
    if (!s) return;
    const eps = s._embedded.episodes.filter(valid).map(toEp);
    await withSystem(async (tx) => {
      await saveEpisodes(tx, id, eps, SOURCE);
      await tx.run(`update anime set external_ids = external_ids || jsonb_build_object('tvmaze_status',$2::text,'episodes_at',current_date::text), duration_min = coalesce(duration_min,$3) where id = $1`, [id, s.status, s.averageRuntime]);
    });
    n += eps.length;
  });
  await withSystem(refreshStatus);
  log(`TVmaze: ${n} episodi per ${todo.length} serie`);
}
