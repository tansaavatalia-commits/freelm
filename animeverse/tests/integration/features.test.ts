import pg from "pg";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { pool, withActor, withSystem } from "@/server/db";
import { anime, reload, user } from "./helpers";
import { clearHistory, getEntry, getList, history, LIST_LIMIT, saveList, saveProgress, setFavorite, setScore, setStatus, toggleListItem } from "@/server/library";
import { addComment, commentsFor, createDiscussion, createRequest, deleteOwn, getProfile, notifications, report, reviewsFor, saveReview, setFollow, voteReview } from "@/server/community";
import { controlParty, createParty, endParty, joinParty, partyState, sendPartyMessage, subscribe } from "@/server/party";
import { destination, offersFor, requestAd, sponsorFor } from "@/server/revenue";
import { clearFeatures, forUser, tasteProfile } from "@/server/recommend";
import { filterSchema, searchCatalog, suggest } from "@/server/catalog";
import { ask, summarize } from "@/server/ai/assistant";
import { resetEnv } from "@/server/env";
import { forget } from "@/server/memo";

afterAll(() => pool().end());
beforeEach(() => { forget(); clearFeatures(); });

describe("libreria e progressi", () => {
  it("dal primo play al completamento", async () => {
    const u = await user(), t = await anime([{}, {}]), [e1, e2] = t.episodes as [number, number];
    await setStatus(u, t.id, "PLANNED");
    await saveProgress(u, { episodeId: e1, position: 30, duration: 100, watched: 30 });
    expect((await getEntry(u, t.id)).status).toBe("WATCHING");
    expect(await saveProgress(u, { episodeId: e1, position: 95, duration: 100, watched: 15 })).toEqual({ completed: true });
    expect((await getEntry(u, t.id)).status).toBe("WATCHING");
    await saveProgress(u, { episodeId: e2, position: 95, duration: 100, watched: 15 });
    expect((await getEntry(u, t.id)).status).toBe("COMPLETED");
    const h = await history(u);
    expect(h.map((x) => [x.episode_id, x.seconds]).sort()).toEqual([[e1, 45], [e2, 15]].sort());
    expect((await tasteProfile(u))).toMatchObject({ episodes: 2, minutes: 1, streak: 1 });
    await clearHistory(u);
    expect(await history(u)).toEqual([]);
  });
  it("cronologia disattivata: riprende da dove eri, ma non registra", async () => {
    const u = await user(), t = await anime([{}]);
    await withActor(u, (tx) => tx.run("update user_preferences set record_history=false where user_id=$1", [u.id]));
    const v = await reload(u.id);
    await saveProgress(v, { episodeId: t.episodes[0]!, position: 30, duration: 100, watched: 15 });
    expect(await history(v)).toEqual([]);
  });
  it("un episodio senza licenza non accetta progressi", async () => {
    const u = await user(), t = await anime([{ source: false }]);
    await expect(saveProgress(u, { episodeId: t.episodes[0]!, position: 1, duration: 100, watched: 1 })).rejects.toMatchObject({ status: 404 });
  });
  it("preferiti e stato sono indipendenti; i voti aggiornano la media", async () => {
    const [u, w] = await Promise.all([user(), user()]), t = await anime();
    await setFavorite(u, t.id, true); await setStatus(u, t.id, "PLANNED"); await setStatus(u, t.id, null);
    expect(await getEntry(u, t.id)).toMatchObject({ status: null, is_favorite: true });
    await setScore(u, t.id, 10); await setScore(w, t.id, 6);
    const read = () => withActor(null, (tx) => tx.one<{ score: number; score_count: number; rank_score: number }>("select score,score_count,rank_score from anime where id=$1", [t.id]));
    expect(await read()).toMatchObject({ score: 8, score_count: 2 });
    expect((await read())!.rank_score).toBeLessThan(8);
    await setScore(u, t.id, null);
    expect(await read()).toMatchObject({ score: 6, score_count: 1 });
    await expect(setScore(u, t.id, 11)).rejects.toMatchObject({ code: "23514" });
  });
  it("liste: limite gratuito, privacy, solo il proprietario modifica", async () => {
    const [u, w] = await Promise.all([user(), user()]), t = await anime(), base = { title: "Lista", description: "", isPublic: false };
    const ids: string[] = []; for (let i = 0; i < LIST_LIMIT.free; i++) ids.push(await saveList(u, base));
    await expect(saveList(u, base)).rejects.toMatchObject({ status: 403 });
    await toggleListItem(u, ids[0]!, t.id, true);
    expect((await getList(u, ids[0]!))?.items.map((x) => x.id)).toEqual([t.id]);
    expect(await getList(w, ids[0]!)).toBeNull();
    await saveList(u, { ...base, id: ids[0]!, isPublic: true });
    expect((await getList(null, ids[0]!))?.items).toHaveLength(1);
    await expect(saveList(w, { ...base, id: ids[0]! })).rejects.toMatchObject({ status: 404 });
    await expect(toggleListItem(w, ids[0]!, (await anime()).id, true)).rejects.toMatchObject({ code: "42501" });
  });
});

describe("community", () => {
  it("recensione, voto utile, moderazione", async () => {
    const [a, b, m] = await Promise.all([user(), user(), user({ role: "moderator" })]), t = await anime();
    await saveReview(a, { animeId: t.id, title: "Bello", body: "Un testo abbastanza lungo da valere come recensione vera e propria, con qualche motivo concreto.", score: 9, spoiler: false });
    const r = (await reviewsFor(null, t.id))[0]!;
    await voteReview(b, r.id, true); await voteReview(b, r.id, true);
    expect((await reviewsFor(b, t.id))[0]).toMatchObject({ helpful_count: 1, voted: true });
    await expect(voteReview(a, r.id, true)).rejects.toMatchObject({ code: "42501" });
    await expect(withActor(a, (tx) => tx.run("update reviews set status='REMOVED' where id=$1", [r.id]))).rejects.toMatchObject({ code: "42501" });
    await withActor(m, (tx) => tx.run("update reviews set status='REMOVED' where id=$1", [r.id]));
    expect(await reviewsFor(null, t.id)).toEqual([]);
    expect(await withActor(a, (tx) => tx.one("select status from reviews where id=$1", [r.id]))).toEqual({ status: "REMOVED" });
  });
  it("commenti: notifica all'autore, niente doppioni, si cancella solo il proprio", async () => {
    const [a, b] = await Promise.all([user(), user()]), t = await anime(), at = { animeId: t.id };
    const id = await addComment(a, at, { body: "Primo!", spoiler: false });
    await addComment(b, at, { body: "Risposta", parentId: id, spoiler: false });
    expect((await notifications(a)).map((n) => [n.kind, n.link.startsWith(`/anime/${t.slug}#commento-`)])).toEqual([["REPLY", true]]);
    await expect(addComment(a, at, { body: "Primo!", spoiler: false })).rejects.toMatchObject({ status: 409 });
    await expect(deleteOwn(b, "comments", id)).rejects.toMatchObject({ status: 404 });
    await deleteOwn(a, "comments", id);
    expect((await commentsFor(null, at)).some((c) => c.id === id)).toBe(false);
  });
  it("una discussione chiusa non accetta risposte", async () => {
    const [a, m] = await Promise.all([user(), user({ role: "moderator" })]);
    const d = await createDiscussion(a, { title: "Titolo di prova", body: "Di cosa parliamo oggi?", spoiler: false });
    await withActor(m, (tx) => tx.run("update discussions set is_locked=true where id=$1", [d]));
    await expect(addComment(a, { discussionId: d }, { body: "Ancora io", spoiler: false })).rejects.toMatchObject({ code: "P0001" });
  });
  it("profilo privato invisibile agli altri; seguire avvisa", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    await setFollow(b, a.id, true);
    expect((await notifications(a))[0]).toMatchObject({ kind: "FOLLOW" });
    await withActor(a, (tx) => tx.run("update profiles set is_public=false where user_id=$1", [a.id]));
    expect(await getProfile(b, a.username)).toBeNull();
    expect(await getProfile(a, a.username)).not.toBeNull();
  });
  it("richieste e segnalazioni", async () => {
    const [a, b] = await Promise.all([user(), user()]), title = `Richiesta ${a.username}`;
    await createRequest(a, title, "");
    await expect(createRequest(b, title.toUpperCase(), "")).rejects.toMatchObject({ status: 409 });
    await report(a, { type: "PROFILE", id: b.id, reason: "SPAM", details: "" });
    await report(a, { type: "PROFILE", id: b.id, reason: "SPAM", details: "" });
    expect(await withActor(a, (tx) => tx.many("select 1 from reports"))).toHaveLength(1);
    expect(await withActor(b, (tx) => tx.many("select 1 from reports"))).toHaveLength(0);
  });
});

describe("visione di gruppo", () => {
  it("solo i membri vedono la stanza, solo chi ospita comanda", async () => {
    const [host, guest, out] = await Promise.all([user(), user(), user()]), t = await anime([{}]);
    const code = await createParty(host, t.episodes[0]!, "IT"), { id } = await joinParty(guest, code.toLowerCase());
    let ping!: () => void; const pinged = new Promise<void>((ok) => { ping = ok; }), stop = await subscribe(id, () => ping());
    await controlParty(host, id, { isPlaying: true, position: 12 });
    await pinged; stop();
    const s = await partyState(guest, id);
    expect(s.isPlaying).toBe(true); expect(s.position).toBeGreaterThanOrEqual(12); expect(s.members).toHaveLength(2);
    await expect(controlParty(guest, id, { isPlaying: false, position: 0 })).rejects.toMatchObject({ status: 403 });
    await expect(partyState(out, id)).rejects.toMatchObject({ status: 404 });
    await expect(sendPartyMessage(out, id, "ciao")).rejects.toMatchObject({ code: "42501" });
    await sendPartyMessage(guest, id, "ciao");
    expect((await partyState(host, id)).messages.map((m) => m.body)).toEqual(["ciao"]);
    await endParty(host, id);
    await expect(joinParty(out, code)).rejects.toMatchObject({ status: 404 });
  });
  it("rispetta la licenza e l'abbonamento", async () => {
    const u = await user(), t = await anime([{ party: false }, { premium: true }]);
    await expect(createParty(u, t.episodes[0]!, "IT")).rejects.toMatchObject({ status: 403 });
    await expect(createParty(u, t.episodes[1]!, "IT")).rejects.toMatchObject({ status: 403 });
  });
});

describe("catalogo", () => {
  it("filtri dalla query string: i valori assurdi si ignorano", () => {
    expect(filterSchema.parse({ anno: "abc", stato: "XXX", genere: "azione,horror", pagina: "-3" })).toMatchObject({ anno: undefined, stato: undefined, genere: ["azione", "horror"] });
  });
  it("cerca con refusi e caratteri speciali, senza errori", async () => {
    const t = await anime([{}], { title: "Zanzibarland Chronicle", genres: ["horror", "sport"] }), find = async (q: string) => (await searchCatalog(null, { q })).items.map((x) => x.id);
    expect(await find("zanzibarland")).toContain(t.id);
    expect(await find("zanzibrland")).toContain(t.id);
    for (const q of ["%", "_", "\\", "'; drop table anime;--", "100%"]) expect(await find(q), q).not.toContain(t.id);
    expect((await suggest(null, "zanzi"))[0]?.slug).toBe(t.slug);
    expect((await searchCatalog(null, { genere: ["horror", "sport"] })).items.map((x) => x.id)).toEqual([t.id]);
    expect((await searchCatalog(null, { genere: ["horror"], escludi: ["sport"] })).items.map((x) => x.id)).not.toContain(t.id);
    expect((await searchCatalog(null, { guardabili: true })).items.map((x) => x.id)).toContain(t.id);
  });
  it("i consigli partono da ciò che piace", async () => {
    const u = await user(), g = ["mistero", "thriller"], [like, near, far] = [await anime([], { genres: g }), await anime([], { genres: g }), await anime([], { genres: ["musica"] })];
    await setFavorite(u, like.id, true); clearFeatures();
    const r = (await withActor(u, (tx) => forUser(tx, 200))).items.map((x) => x.id);
    expect(r).not.toContain(like.id);
    expect(r.indexOf(near.id)).toBeLessThan(r.indexOf(far.id));
  });
});

describe("ricavi", () => {
  it("le richieste di pubblicità le legge solo un admin e scadono dopo un anno", async () => {
    const business = `Fumetteria ${Date.now()}`, [free, admin] = [await user(), await user({ role: "admin" })], count = (v: typeof free | null) => withActor(v, async (tx) => (await tx.many("select id from ad_requests where business=$1", [business])).length);
    await requestAd({ business, email: "negozio@example.com", website: null, placement: "HOME", message: "" });
    expect([await count(null), await count(free), await count(admin)]).toEqual([0, 0, 1]);
    await expect(requestAd({ business, email: "a@example.com", website: "javascript:alert(1)", placement: "HOME", message: "" })).rejects.toMatchObject({ code: "23514" });
    await withSystem(async (tx) => { await tx.run("update ad_requests set created_at=now()-interval '13 months' where business=$1", [business]); await tx.run("select app.cleanup()"); });
    expect(await count(admin)).toBe(0);
  });
  it("link affiliato, negozio, sponsor nascosto a Premium", async () => {
    const [admin, free, premium] = await Promise.all([user({ role: "admin" }), user(), user({ premium: true })]), t = await anime([], { title: "Alfa & Beta" });
    const link = await withSystem((tx) => tx.one<{ id: number }>("insert into official_links (anime_id,platform,url) values ($1,'Piattaforma','https://www.piattaforma.example/s/1') returning id", [t.id]));
    expect(await destination("piattaforma", link!.id, "")).toEqual({ url: "https://www.piattaforma.example/s/1", metric: "platform_click", key: "Piattaforma" });
    const ids = await withActor(admin, async (tx) => {
      await tx.run("insert into partners (name,kind,host,url_template,is_active) values ('Rete','STREAMING','piattaforma.example','https://rete.example/c?u={url}',true)");
      await tx.run("insert into sponsors (name,title,url,placement,is_active,ends_at) values ('Vecchio','Scaduto','https://x.example','HOME',true,now()-interval '1 day')");
      return { shop: (await tx.one<{ id: number }>("insert into partners (name,kind,label,url_template,is_active) values ('Negozio','SHOP','Manga','https://shop.example/?k={title}&tag=me',true) returning id"))!.id,
        sponsor: (await tx.one<{ id: number }>("insert into sponsors (name,title,url,placement,is_active) values ('Fiera','Vieni','https://fiera.example/','HOME',true) returning id"))!.id };
    });
    forget();
    expect(await destination("piattaforma", link!.id, "")).toEqual({ url: "https://rete.example/c?u=https%3A%2F%2Fwww.piattaforma.example%2Fs%2F1", metric: "affiliate_click", key: "Rete" });
    expect((await destination("negozio", ids.shop, t.slug))?.url).toBe("https://shop.example/?k=Alfa%20%26%20Beta&tag=me");
    expect(await destination("altro", 1, "")).toBeNull();
    const links = [{ url: "https://altro.example" }, { url: "https://www.piattaforma.example/s/1" }], o = await offersFor(links);
    expect(links[0]!.url).toContain("piattaforma"); expect(o.affiliated.size).toBe(1); expect(o.shops.map((s) => s.name)).toEqual(["Negozio"]);
    expect((await sponsorFor(free, "HOME"))?.name).toBe("Fiera");
    expect(await sponsorFor(premium, "HOME")).toBeNull();
    expect(await sponsorFor(null, "ANIME")).toBeNull();
    await expect(withActor(admin, (tx) => tx.run("insert into sponsors (name,title,url,placement) values ('X','X','javascript:alert(1)','HOME')"))).rejects.toMatchObject({ code: "23514" });
  });
});

describe("assistente AI", () => {
  let answer: (body: { messages: { content: string }[] }) => string | null;
  const server = createServer((q, s) => { let b = ""; q.on("data", (d) => (b += d)).on("end", () => { const t = answer(JSON.parse(b)); s.writeHead(t === null ? 500 : 200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: t } }] })); }); });
  beforeEach(async () => { if (!server.listening) await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); Object.assign(process.env, { AI_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, AI_MODEL: "finto" }); resetEnv(); });
  afterEach(() => { process.env.AI_BASE_URL = ""; process.env.AI_MODEL = ""; resetEnv(); });
  afterAll(() => { server.close(); });

  it("propone solo titoli presenti in catalogo, anche se il modello inventa", async () => {
    const t = await anime([], { title: "Cronache di Prova", genres: ["vampiri"] });
    answer = ({ messages }) => messages[0]!.content.includes("interprete") ? '```json\n{"genres":["vampiri"]}\n```' : `<think>…</think>{"reply":"Ecco qui","picks":[{"id":${t.id},"why":"Perché sì"},{"id":99999999,"why":"inventato"},{"id":${t.id},"why":"doppio"}]}`;
    const a = await ask(null, "qualcosa con i vampiri", [], true);
    expect(a).toMatchObject({ ai: true, reply: "Ecco qui" });
    expect(a.picks.map((p) => [p.id, p.why])).toEqual([[t.id, "Perché sì"]]);
  });
  it("se il modello cade o risponde male, funzionano le regole", async () => {
    const t = await anime([], { title: "Robot di Prova", genres: ["mecha"] }), log = console.warn; console.warn = () => {};
    for (const bad of [() => null, () => "non è json"]) { answer = bad; const a = await ask(null, "un anime mecha", [], true); expect(a.ai).toBe(false); expect(a.picks.map((p) => p.id)).toContain(t.id); }
    console.warn = log;
  });
  it("il riassunto si genera una volta sola", async () => {
    const t = await anime(); let calls = 0;
    await withSystem((tx) => tx.run("update anime set description=$2 where id=$1", [t.id, "Una trama lunga. ".repeat(20)]));
    answer = () => { calls++; return "Riassunto breve."; };
    expect([await summarize(t.slug), await summarize(t.slug)]).toEqual(["Riassunto breve.", "Riassunto breve."]);
    expect(calls).toBe(1);
  });
});

describe("avvisi per le puntate appena uscite", () => {
  it("avvisa solo chi segue la serie, una volta sola, e non per puntate precedenti", async () => {
    const [fan, other] = [await user(), await user()], a = await anime([{ source: false }, { source: false }, { source: false }]);
    await withSystem(async (tx) => {
      await tx.run("insert into list_entries (user_id,anime_id,status,created_at) values ($1,$3,'WATCHING',now()-interval '1 day'),($2,$3,'PLANNED',now()-interval '1 day')", [fan.id, other.id, a.id]);
      await tx.run("update episodes set aired_at=now()-interval '1 hour' where id=$1", [a.episodes[1]]);
      await tx.run("update episodes set aired_at=now()-interval '40 hours' where id=$1", [a.episodes[0]]);
      await tx.run("update episodes set aired_at=now()+interval '1 hour' where id=$1", [a.episodes[2]]);
    });
    await expect(withActor(fan, (tx) => tx.run("select app.notify_aired()"))).rejects.toMatchObject({ code: "42501" });
    const owner = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await owner.connect();
    try { await owner.query("select app.notify_aired()"); await owner.query("select app.notify_aired()"); } finally { await owner.end(); }
    const get = (u: typeof fan) => withActor(u, (tx) => tx.many<{ body: string }>("select body from notifications where user_id=app.uid() and kind='EPISODE'"));
    expect(await get(fan)).toEqual([{ body: `${a.slug}: è uscito l'episodio 2` }]);
    expect(await get(other)).toEqual([]);
  });
});
