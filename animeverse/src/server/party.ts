import { randomInt } from "node:crypto";
import pg from "pg";
import { env } from "./env";
import { withActor, withSystem } from "./db";
import { AppError, notFound } from "./errors";
import { resolvePlayback } from "./playback";
import type { Viewer } from "./auth";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // senza 0/O e 1/I
export const partyCode = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

export type PartyState = {
  id: string; code: string; hostId: string; episodeId: number; isPlaying: boolean; position: number; version: number; ended: boolean; serverNow: number;
  members: { id: string; name: string; hue: number; online: boolean }[]; messages: { id: number; userId: string; name: string; body: string; at: string }[];
};
/** Posizione attuale: se in riproduzione avanza col tempo trascorso dall'ultimo comando dell'host. */
export const livePosition = (position: number, isPlaying: boolean, stateAt: number, now: number) => position + (isPlaying ? Math.max(0, (now - stateAt) / 1000) : 0);

export async function createParty(v: Viewer, episodeId: number, country: string): Promise<string> {
  const p = await resolvePlayback(v, episodeId, country);
  if (!p.ok) throw new AppError("Questo episodio non è disponibile per te.", 403);
  if (!p.partyAllowed) throw new AppError("La licenza di questo contenuto non consente la visione di gruppo.", 403);
  const code = partyCode();
  await withActor(v, async (tx) => {
    await tx.run("update parties set ended_at=now() where host_id=$1 and ended_at is null", [v.id]);
    await tx.run("insert into parties (code,host_id,episode_id) values ($1,$2,$3)", [code, v.id, episodeId]);
    await tx.one("select app.join_party($1)", [code]);
  });
  return code;
}
/** Ogni partecipante deve poter vedere il contenuto per conto proprio: la stanza sincronizza, non ridistribuisce. */
export async function joinParty(v: Viewer, code: string): Promise<{ id: string; episodeId: number }> {
  if (!/^[A-Z0-9]{8}$/i.test(code)) throw notFound("Stanza");
  return withActor(v, async (tx) => {
    const id = (await tx.one<{ id: string | null }>("select app.join_party($1) id", [code]))?.id;
    if (!id) throw new AppError("Stanza non trovata o terminata.", 404);
    return { id, episodeId: (await tx.one<{ episode_id: number }>("select episode_id from parties where id=$1", [id]))!.episode_id };
  });
}
export const partyState = (v: Viewer, id: string, afterMessage = 0) => withActor(v, async (tx): Promise<PartyState> => {
  const p = await tx.one<{ id: string; code: string; host_id: string; episode_id: number; is_playing: boolean; position_sec: number; version: number; ended_at: Date | null; state_at: Date }>("select * from parties where id=$1", [id]);
  if (!p) throw notFound("Stanza");
  await tx.run("update party_members set last_seen_at=now() where party_id=$1 and user_id=$2 and last_seen_at<now()-interval '20 seconds'", [id, v.id]);
  const name = "coalesce(p.display_name,'Utente')";
  return {
    id: p.id, code: p.code, hostId: p.host_id, episodeId: p.episode_id, isPlaying: p.is_playing, version: p.version, ended: Boolean(p.ended_at), serverNow: Date.now(),
    position: livePosition(p.position_sec, p.is_playing, p.state_at.getTime(), Date.now()),
    members: await tx.many(`select m.user_id id,${name} name,coalesce(p.avatar_hue,0) hue,m.last_seen_at>now()-interval '70 seconds' online from party_members m left join profiles p on p.user_id=m.user_id where m.party_id=$1 order by m.last_seen_at desc limit 30`, [id]),
    messages: await tx.many(`select * from (select x.id,x.user_id "userId",${name} name,x.body,x.created_at at from party_messages x left join profiles p on p.user_id=x.user_id where x.party_id=$1 and x.id>$2 order by x.id desc limit 80) y order by id`, [id, afterMessage]),
  };
});
export const controlParty = (v: Viewer, id: string, c: { isPlaying: boolean; position: number }) => withActor(v, async (tx) => {
  if (!(await tx.run("update parties set is_playing=$1,position_sec=$2,state_at=now(),version=version+1 where id=$3 and host_id=$4 and ended_at is null", [c.isPlaying, c.position, id, v.id]))) throw new AppError("Solo chi ospita può controllare il video.", 403);
});
export const endParty = (v: Viewer, id: string) => withActor(v, (tx) => tx.run("update parties set ended_at=now(),is_playing=false where id=$1 and host_id=$2", [id, v.id]));
export const leaveParty = (v: Viewer, id: string) => withActor(v, (tx) => tx.run("delete from party_members where party_id=$1 and user_id=$2", [id, v.id]));
export const sendPartyMessage = (v: Viewer, id: string, body: string) => withActor(v, (tx) => tx.run("insert into party_messages (party_id,user_id,body) values ($1,$2,$3)", [id, v.id, body]));

// ── Fan-out: una sola connessione LISTEN per processo, funziona con più istanze dell'app ──
type Hub = { subs: Map<string, Set<() => void>>; client?: pg.Client };
const hub: Hub = ((globalThis as { __avHub?: Hub }).__avHub ??= { subs: new Map() });
async function listen() {
  if (hub.client) return;
  const c = (hub.client = new pg.Client({ connectionString: env().DATABASE_URL }));
  const drop = () => { if (hub.client === c) { hub.client = undefined; if (hub.subs.size) setTimeout(() => void listen().catch(() => {}), 2000); } };
  c.on("notification", (n) => hub.subs.get(n.payload ?? "")?.forEach((f) => f()));
  c.on("error", drop); c.on("end", drop);
  try { await c.connect(); await c.query("listen party"); } catch (e) { drop(); throw e; }
}
export async function subscribe(partyId: string, fn: () => void): Promise<() => void> {
  const set = hub.subs.get(partyId) ?? new Set();
  set.add(fn); hub.subs.set(partyId, set);
  await listen().catch((e) => console.error("[party] LISTEN non disponibile, resta il polling:", e.message));
  return () => { set.delete(fn); if (!set.size) hub.subs.delete(partyId); };
}
export const partyEpisode = (code: string) => withSystem((tx) => tx.one<{ title: string; number: number }>("select a.title,e.number from parties p join episodes e on e.id=p.episode_id join anime a on a.id=e.anime_id where p.code=upper($1) and p.ended_at is null", [code]));
