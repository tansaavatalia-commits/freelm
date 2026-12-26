import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { pool, withActor, withSystem } from "@/server/db";
import { anime, user } from "./helpers";
import { applyOfficial, loadManifest, manifest, verifyOfficial, type Manifest } from "@/server/importers/official";
import { resolvePlayback } from "@/server/playback";
import { createParty } from "@/server/party";
import { saveProgress } from "@/server/library";
import { heroes, rails, watchList } from "@/server/catalog";
import { forget } from "@/server/memo";

afterAll(() => pool().end());
beforeEach(() => forget());
const quiet = () => {};
const slug = `ufficiale-${process.pid}`, vid = (n: number) => `${String(process.pid).padStart(8, "x").slice(-8)}_${String(n).padStart(2, "0")}`;
const base = (over: Partial<Manifest> = {}): Manifest => manifest.parse({
  checked: "2026-12-25", trending: [slug], twins: [],
  channels: { A: { name: `Canale ${slug}`, url: "https://www.youtube.com/@canale", holder: "Titolare" } },
  titles: { [slug]: { title: `Titolo ${slug}`, original: null, year: 2026, episodes: 12, genres: ["azione"], format: "TV", status: "AIRING" } },
  series: [{ slug, season: 1, channel: "A", audio: "ja", subs: ["it", "en"], episodes: [[1, vid(1), "Inizio"], [2, vid(2), ""]] }, { slug, season: 1, channel: "A", audio: "it", subs: [], episodes: [[1, vid(3), ""], [2, vid(4), "", 1400, 2800]] }], ...over,
});
const episodes = () => withSystem((tx) => tx.many<{ id: number; number: number; title: string }>("select e.id,e.number,e.title from episodes e join anime a on a.id=e.anime_id where a.slug=$1 order by e.number", [slug]));

describe("video dei canali ufficiali", () => {
  it("l'elenco nel progetto è valido e ha molto più di 20 titoli, anche in italiano", async () => {
    const m = await loadManifest(), ita = new Set(m.series.filter((s) => s.audio.includes("it") || s.subs.includes("it")).map((s) => s.slug));
    expect(Object.keys(m.titles).length).toBeGreaterThanOrEqual(100);
    expect(ita.size).toBeGreaterThanOrEqual(50);
    expect(m.trending.length).toBeGreaterThanOrEqual(20);
    for (const t of m.trending) expect(m.series.some((s) => s.slug === t), t).toBe(true);
    // Anche gli episodi più corti, da cinque minuti, hanno una durata sensata.
    for (const s of m.series) for (const [, , , start, end] of s.episodes) if (start !== undefined) expect(end).toBeGreaterThan(start + 240);
    expect(Object.values(m.channels).every((c) => c.url.startsWith("https://www.youtube.com/@"))).toBe(true);
  });
  it("si importa, si può ripetere e non riempie le notifiche", async () => {
    expect((await applyOfficial(base(), quiet)).added).toBe(4);
    const u = await user(), id = (await withSystem((tx) => tx.one<{ id: number }>("select id from anime where slug=$1", [slug])))!.id;
    await withActor(u, (tx) => tx.run("insert into list_entries (user_id,anime_id,status) values ($1,$2,'WATCHING')", [u.id, id]));
    const more = base(); more.series[0]!.episodes.push([3, vid(5), "Nuovo"]);
    expect((await applyOfficial(more, quiet)).added).toBe(1);
    expect((await applyOfficial(more, quiet)).added).toBe(0);
    expect((await episodes()).map((e) => e.title)).toEqual(["Inizio", "", "Nuovo"]);
    expect(await withActor(u, (tx) => tx.one<{ n: number }>("select count(*)::int n from notifications where user_id=$1", [u.id]))).toEqual({ n: 0 });
  });
  it("si guarda senza account, con la versione italiana per prima e l'inizio giusto", async () => {
    const [, e2] = await episodes(), p = await resolvePlayback(null, e2!.id, "IT");
    if (!p.ok || p.kind !== "youtube") throw new Error("atteso YouTube");
    expect(p.versions.map((v) => [v.video, v.start, v.end, v.audio[0]])).toEqual([[vid(4), 1400, 2800, "it"], [vid(2), 0, null, "ja"]]);
    expect(p.versions[0]!.channel).toBe(`Canale ${slug}`);
  });
  it("non può diventare Premium né una visione di gruppo", async () => {
    const [e1] = await episodes(), u = await user({ role: "editor" });
    await expect(withSystem((tx) => tx.run("update episodes set is_premium=true where id=$1", [e1!.id]))).rejects.toThrow(/Premium/);
    const t = await anime([{ premium: true, source: false }]);
    await expect(withSystem((tx) => tx.run("insert into video_sources (episode_id,license_id,provider,ref) select $1,id,'YOUTUBE','aaaaaaaaaaa' from licenses where kind='EMBED' limit 1", [t.episodes[0]]))).rejects.toThrow(/Premium/);
    await expect(createParty(u, e1!.id, "IT")).rejects.toThrow(/visione di gruppo/);
  });
  it("salva i progressi e appare in home, in vetrina e nelle viste", async () => {
    const u = await user(), [e1] = await episodes();
    expect(await saveProgress(u, { episodeId: e1!.id, position: 1390, duration: 1420, watched: 20 })).toEqual({ completed: true });
    await withSystem((tx) => tx.run("update anime set description='Una trama.' where slug=$1", [slug]));
    const has = (l: { slug: string }[]) => l.some((a) => a.slug === slug);
    await withActor(null, async (tx) => {
      for (const k of ["watchable", "watch_ita", "watch_new"] as const) expect(has(await rails[k](tx) as { slug: string }[]), k).toBe(true);
      expect(has(await rails.watch_full(tx) as { slug: string }[])).toBe(false);
      const c = (await watchList(tx, "doppiati")).find((a) => a.slug === slug)!;
      expect(c.watch).toMatchObject({ n: 3, dub: true, sub: true, first_id: e1!.id, thumb: vid(3) });
      expect((await heroes(tx)).find((h) => h.slug === slug)).toMatchObject({ watch_id: e1!.id, kicker: "Da guardare ora, doppiato in italiano" });
    });
  });
  it("il controllo spegne i video rimossi o di altri canali, e l'importazione non li riaccende", async () => {
    const r = await verifyOfficial(quiet, async (id) => id === vid(3) ? { state: "gone" } : id === vid(1) ? { state: "ok", title: "", channel: "https://www.youtube.com/@pirata" } : id === vid(5) ? { state: "unknown" } : { state: "ok", title: "", channel: "https://www.youtube.com/@Canale" });
    expect(r.off.sort()).toEqual([vid(1), vid(3)]);
    expect(r.unknown).toBe(1);
    const [e1] = await episodes();
    expect((await resolvePlayback(null, e1!.id, "IT")).ok).toBe(false);
    const m = base(); m.series[0]!.episodes.push([3, vid(5), "Nuovo"]);
    await applyOfficial(m, quiet);
    expect((await resolvePlayback(null, e1!.id, "IT")).ok).toBe(false);
  });
  it("ciò che esce dall'elenco sparisce, e una licenza scaduta spegne tutto", async () => {
    const m = base(); m.series = [m.series[1]!]; m.channels.A!.until = "2020-01-01";
    await applyOfficial(m, quiet);
    const [, e2] = await episodes();
    expect(await withSystem((tx) => tx.one("select 1 from video_sources where ref=$1", [vid(2)]))).toBeNull();
    expect((await resolvePlayback(null, e2!.id, "IT")).ok).toBe(false);
  });
  it("unire due schede conserva episodi e dati di entrambe", async () => {
    const a = await anime([]), b = await anime([{}, {}]), u = await user();
    await withActor(u, (tx) => tx.run("insert into list_entries (user_id,anime_id,status) values ($1,$2,'WATCHING')", [u.id, b.id]));
    await withSystem((tx) => tx.run("select app.merge_anime($1,$2)", [a.id, b.id]));
    expect(await withSystem((tx) => tx.one("select (select count(*)::int from episodes where anime_id=$1) e,(select count(*)::int from list_entries where anime_id=$1) l,(select count(*)::int from anime where id=$2) g", [a.id, b.id]))).toEqual({ e: 2, l: 1, g: 0 });
    await expect(withActor(u, (tx) => tx.run("select app.merge_anime($1,$2)", [a.id, b.id]))).rejects.toThrow(/riservata/);
  });
  it("fra le serie intere ci sono solo quelle con tutti gli episodi", async () => {
    const a = await anime([{}, {}]), total = (n: number) => withSystem((tx) => tx.run("update anime set episode_count=$2 where id=$1", [a.id, n]));
    const seen = () => withActor(null, async (tx) => [(await watchList(tx, "intere")).some((x) => x.id === a.id), (await watchList(tx, "tutti")).some((x) => x.id === a.id)]);
    await total(12);
    expect(await seen()).toEqual([false, true]);
    await total(2);
    expect(await seen()).toEqual([true, true]);
    expect((await withActor(null, (tx) => rails.watch_full(tx))).every((x) => x.watch!.n >= x.episode_count!)).toBe(true);
  });
  it("ogni titolo di Crunchyroll porta alla piattaforma, senza doppioni né toccare i link veri", async () => {
    const m = base({ channels: { A: { name: `Canale ${slug}`, url: "https://www.youtube.com/@canale", holder: "Crunchyroll, LLC" } } });
    const links = () => withSystem((tx) => tx.many<{ url: string }>("select l.url from official_links l join anime a on a.id=l.anime_id where a.slug=$1", [slug]));
    await applyOfficial(m, quiet); await applyOfficial(m, quiet);
    expect(await links()).toEqual([{ url: `https://www.crunchyroll.com/it/search?q=${encodeURIComponent(`Titolo ${slug}`)}` }]);
    await withSystem((tx) => tx.run("update official_links l set url='https://www.crunchyroll.com/series/X' from anime a where a.id=l.anime_id and a.slug=$1", [slug]));
    await applyOfficial(m, quiet);
    expect(await links()).toEqual([{ url: "https://www.crunchyroll.com/series/X" }]);
  });
});
