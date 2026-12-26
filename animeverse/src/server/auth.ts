import { getTr, langOrRaw } from "@/i18n/server";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "./env";
import { withActor, withSystem, type Role } from "./db";
import { hashPassword, hashToken, newToken, verifyPassword } from "./crypto";
import { AppError } from "./errors";
import { sendMail } from "./mail";

const COOKIE = "av_session";
const DAYS = 30;

export type Viewer = {
  id: string; role: Role; email: string; username: string; displayName: string; avatarHue: number; avatarUrl: string | null;
  isPremium: boolean; unread: number;
  prefs: { audio: string; subtitles: string; autoplay: boolean; autoSkip: boolean; history: boolean };
};

type Row = {
  id: string; role: Role; email: string; username: string; display_name: string; avatar_hue: number; avatar_url: string | null; premium: boolean; unread: number;
  audio_lang: string; subtitle_lang: string; autoplay_next: boolean; auto_skip_intro: boolean; record_history: boolean;
};
export async function viewerFromToken(token: string): Promise<Viewer | null> {
  const r = await withSystem((tx) => tx.one<Row>(`
    select u.id, u.role, u.email, p.username, p.display_name, p.avatar_hue, p.avatar_url,
      f.audio_lang, f.subtitle_lang, f.autoplay_next, f.auto_skip_intro, f.record_history,
      exists (select 1 from subscriptions b where b.user_id = u.id and b.status in ('ACTIVE','TRIALING')
        and (b.current_period_end is null or b.current_period_end > now())) as premium,
      (select count(*)::int from (select 1 from notifications n where n.user_id = u.id and n.read_at is null limit 100) x) as unread
    from sessions s join users u on u.id = s.user_id join profiles p on p.user_id = u.id join user_preferences f on f.user_id = u.id
    where s.token_hash = $1 and s.expires_at > now() and (u.suspended_until is null or u.suspended_until < now())`, [hashToken(token)]));
  if (!r) return null;
  return {
    id: r.id, role: r.role, email: r.email, username: r.username, displayName: r.display_name, avatarHue: r.avatar_hue, avatarUrl: r.avatar_url,
    isPremium: r.premium, unread: r.unread,
    prefs: { audio: r.audio_lang, subtitles: r.subtitle_lang, autoplay: r.autoplay_next, autoSkip: r.auto_skip_intro, history: r.record_history },
  };
}
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? viewerFromToken(token) : null;
});
export async function requireViewer(next = "/"): Promise<Viewer> {
  return (await getViewer()) ?? redirect(`/accedi?next=${encodeURIComponent(next)}`);
}
/** Per azioni e API: errore invece di redirect. */
export async function mustViewer(): Promise<Viewer> {
  const v = await getViewer();
  if (!v) throw new AppError("Accedi per continuare.", 401);
  return v;
}
export async function mustRole(...roles: Role[]): Promise<Viewer> {
  const v = await mustViewer();
  if (v.role !== "admin" && !roles.includes(v.role)) throw new AppError("Non hai i permessi per questa operazione.", 403);
  return v;
}

export async function createUser(input: { email: string; password: string; username: string; displayName?: string }): Promise<string> {
  const hash = await hashPassword(input.password), lang = await langOrRaw();
  try {
    return await withSystem(async (tx) => {
      const u = await tx.one<{ id: string }>("insert into users (email, password_hash) values ($1,$2) returning id", [input.email, hash]);
      await tx.run("insert into profiles (user_id, username, display_name, avatar_hue) values ($1,$2,$3, floor(random()*360)::int)", [u!.id, input.username, input.displayName || input.username]);
      await tx.run("insert into user_preferences (user_id,subtitle_lang) values ($1,$2)", [u!.id, lang]);
      return u!.id;
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") {
      const taken = String((e as { constraint?: string }).constraint).includes("username");
      throw new AppError(taken ? "Questo nome utente è già preso." : "Non è possibile registrare questo indirizzo. Se è tuo, prova ad accedere o a recuperare la password.", 409);
    }
    throw e;
  }
}
// Hash finto: il tempo di risposta non rivela se l'email esiste.
let dummy: Promise<string> | undefined;
export async function checkCredentials(email: string, password: string): Promise<string> {
  const u = await withSystem((tx) => tx.one<{ id: string; password_hash: string; blocked: boolean; suspension_reason: string | null }>(
    "select id, password_hash, coalesce(suspended_until > now(), false) as blocked, suspension_reason from users where email = $1", [email]));
  const ok = await verifyPassword(password, u?.password_hash ?? (await (dummy ??= hashPassword("x"))));
  if (!u || !ok) throw new AppError("Email o password non corretti.", 401);
  if (u.blocked) throw new AppError(`Account sospeso${u.suspension_reason ? `: ${u.suspension_reason}` : ""}.`, 403);
  return u.id;
}
export async function issueSession(userId: string, userAgent = ""): Promise<string> {
  const token = newToken();
  await withSystem(async (tx) => {
    await tx.run("insert into sessions (token_hash, user_id, expires_at, user_agent) values ($1,$2, now() + make_interval(days => $3), $4)", [hashToken(token), userId, DAYS, userAgent.slice(0, 200)]);
    await tx.run("update users set last_seen_at = now() where id = $1", [userId]);
  });
  return token;
}
export async function startSession(userId: string) {
  const token = await issueSession(userId, (await headers()).get("user-agent") ?? "");
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: env().APP_URL.startsWith("https"), path: "/", maxAge: DAYS * 86400 });
}
export async function endSession() {
  const jar = await cookies(), token = jar.get(COOKIE)?.value;
  if (token) await withSystem((tx) => tx.run("delete from sessions where token_hash = $1", [hashToken(token)]));
  jar.delete(COOKIE);
}
export async function changePassword(v: Viewer, current: string, next: string) {
  await checkCredentials(v.email, current);
  const hash = await hashPassword(next);
  await withActor(v, async (tx) => { await tx.run("update users set password_hash = $1 where id = $2", [hash, v.id]); await tx.run("delete from sessions where user_id = $1", [v.id]); });
}
/** Risponde sempre allo stesso modo: non rivela quali email sono registrate. */
export async function requestReset(email: string) {
  const token = newToken();
  const u = await withSystem(async (tx) => {
    const u = await tx.one<{ id: string }>("select id from users where email = $1", [email]);
    if (u) {
      await tx.run("delete from auth_tokens where user_id = $1", [u.id]);
      await tx.run("insert into auth_tokens (token_hash, user_id, kind, expires_at) values ($1,$2,'RESET_PASSWORD', now() + interval '1 hour')", [hashToken(token), u.id]);
    }
    return u;
  });
  const tr = await getTr();
  if (u) await sendMail(email, tr("Reimposta la tua password ANIMENITROX"),
    [tr("Hai chiesto di reimpostare la password."), `${tr("Apri questo link entro un'ora:")}\n${env().APP_URL}/reimposta?token=${token}`, tr("Se non sei stato tu, ignora questa email: la password resta invariata.")].join("\n\n"));
}
export async function resetPassword(token: string, password: string) {
  const hash = await hashPassword(password);
  await withSystem(async (tx) => {
    const t = await tx.one<{ user_id: string }>("delete from auth_tokens where token_hash = $1 and expires_at > now() returning user_id", [hashToken(token)]);
    if (!t) throw new AppError("Il link è scaduto o è già stato usato. Richiedine uno nuovo.", 410);
    await tx.run("update users set password_hash = $1 where id = $2", [hash, t.user_id]);
    await tx.run("delete from sessions where user_id = $1", [t.user_id]);
  });
}
