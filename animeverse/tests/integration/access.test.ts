import { afterAll, describe, expect, it } from "vitest";
import Stripe from "stripe";
import { pool, withActor, withSystem } from "@/server/db";
import { changePassword, checkCredentials, createUser, issueSession, resetPassword, viewerFromToken } from "@/server/auth";
import { hashToken, newToken } from "@/server/crypto";
import { resolvePlayback } from "@/server/playback";
import { billingMode, handleWebhook } from "@/server/billing";
import { rateLimit } from "@/server/request";
import { anime, reload, user } from "./helpers";

afterAll(() => pool().end());
const denied = { code: "42501" };

describe("Row Level Security", () => {
  it("ogni tabella pubblica ha RLS attiva", async () => {
    const open = await withSystem((tx) => tx.many("select tablename from pg_tables where schemaname='public' and not rowsecurity and tablename<>'schema_migrations'"));
    expect(open).toEqual([]);
  });
  it("il ruolo dell'app non può aggirare le policy", async () => {
    expect(await withSystem((tx) => tx.one("select rolsuper,rolbypassrls from pg_roles where rolname=current_user"))).toEqual({ rolsuper: false, rolbypassrls: false });
  });
  it("un visitatore non legge dati privati", async () => {
    await user();
    await withActor(null, async (tx) => {
      for (const t of ["users", "sessions", "auth_tokens", "subscriptions", "user_preferences", "list_entries", "watch_history", "ratings", "notifications", "video_sources", "licenses", "audit_log", "copyright_claims", "reports", "analytics_daily", "party_messages"])
        expect(await tx.many(`select * from ${t}`), t).toEqual([]);
    });
  });
  it("un utente vede e modifica solo i propri dati", async () => {
    const [a, b] = await Promise.all([user(), user()]), t = await anime();
    await withActor(a, (tx) => tx.run("insert into list_entries (user_id,anime_id,status) values ($1,$2,'PLANNED')", [a.id, t.id]));
    await withActor(b, async (tx) => {
      expect(await tx.many("select * from list_entries where user_id=$1", [a.id])).toEqual([]);
      expect(await tx.run("update list_entries set status='DROPPED' where user_id=$1", [a.id])).toBe(0);
      expect(await tx.many("select id from users")).toEqual([{ id: b.id }]);
    });
    await expect(withActor(b, (tx) => tx.run("insert into list_entries (user_id,anime_id,status) values ($1,$2,'PLANNED')", [a.id, t.id]))).rejects.toMatchObject(denied);
  });
  it("nessuno si promuove o si regala Premium", async () => {
    const u = await user(), m = await user({ role: "moderator" });
    for (const v of [u, m]) await expect(withActor(v, (tx) => tx.run("update users set role='admin' where id=$1", [v.id]))).rejects.toMatchObject(denied);
    await expect(withActor(u, (tx) => tx.run("insert into subscriptions (user_id,status,origin) values ($1,'ACTIVE','MANUAL')", [u.id]))).rejects.toMatchObject(denied);
  });
  it("il catalogo si scrive solo da editor; le bozze non si vedono", async () => {
    const [u, m, e] = await Promise.all([user(), user({ role: "moderator" }), user({ role: "editor" })]), t = await anime([], { published: false });
    for (const v of [u, m]) expect(await withActor(v, (tx) => tx.run("update anime set title='X' where id=$1", [t.id]))).toBe(0);
    expect(await withActor(null, (tx) => tx.one("select id from anime where id=$1", [t.id]))).toBeNull();
    expect(await withActor(e, (tx) => tx.run("update anime set title='X' where id=$1", [t.id]))).toBe(1);
    expect(await withActor(e, (tx) => tx.run("insert into partners (name,kind,label,url_template) values ('P','SHOP','x','https://x.it/{title}')").catch((x) => x.code))).toBe("42501");
  });
  it("il registro delle azioni non si cancella", async () => {
    const a = await user({ role: "admin" });
    await withActor(a, (tx) => tx.run("insert into audit_log (actor_id,action) values ($1,'prova')", [a.id]));
    await expect(withActor(a, (tx) => tx.run("delete from audit_log"))).rejects.toMatchObject(denied);
  });
});

describe("account", () => {
  it("credenziali, sospensione, email unica senza distinzione di maiuscole", async () => {
    const id = await createUser({ email: "mario@example.com", password: "prova-1234", username: "mario_test" });
    expect(await checkCredentials("MARIO@example.com", "prova-1234")).toBe(id);
    await expect(checkCredentials("mario@example.com", "sbagliata")).rejects.toMatchObject({ status: 401 });
    await expect(checkCredentials("nessuno@example.com", "prova-1234")).rejects.toMatchObject({ status: 401, message: "Email o password non corretti." });
    await expect(createUser({ email: "Mario@Example.com", password: "prova-1234", username: "altro_test" })).rejects.toMatchObject({ status: 409 });
    await expect(createUser({ email: "altro@example.com", password: "prova-1234", username: "MARIO_test" })).rejects.toMatchObject({ status: 409 });
    const token = await issueSession(id);
    await withSystem((tx) => tx.run("update users set suspended_until=now()+interval '1 day' where id=$1", [id]));
    await expect(checkCredentials("mario@example.com", "prova-1234")).rejects.toMatchObject({ status: 403 });
    expect(await viewerFromToken(token)).toBeNull();
  });
  it("sessioni: nel database c'è solo l'hash, e scadono", async () => {
    const u = await user(), token = await issueSession(u.id);
    expect(await withSystem((tx) => tx.many("select 1 from sessions where encode(token_hash,'escape') like $1", [`%${token}%`]))).toEqual([]);
    await withSystem((tx) => tx.run("update sessions set expires_at=now()-interval '1 second' where token_hash=$1", [hashToken(token)]));
    expect(await viewerFromToken(token)).toBeNull();
  });
  it("il link di recupero vale una volta e chiude le sessioni aperte", async () => {
    const u = await user(), old = await issueSession(u.id), t = newToken();
    await withSystem((tx) => tx.run("insert into auth_tokens (token_hash,user_id,kind,expires_at) values ($1,$2,'RESET_PASSWORD',now()+interval '1 hour')", [hashToken(t), u.id]));
    await resetPassword(t, "nuova-password-1");
    expect(await checkCredentials(u.email, "nuova-password-1")).toBe(u.id);
    expect(await viewerFromToken(old)).toBeNull();
    await expect(resetPassword(t, "altra-password-1")).rejects.toMatchObject({ status: 410 });
    await expect(changePassword(u, "sbagliata", "x")).rejects.toMatchObject({ status: 401 });
  });
  it("limite di richieste", async () => {
    await rateLimit("prova:limite", 2, 60); await rateLimit("prova:limite", 2, 60);
    await expect(rateLimit("prova:limite", 2, 60)).rejects.toMatchObject({ status: 429 });
  });
});

describe("chi può guardare cosa", () => {
  it("applica licenza, territorio e abbonamento", async () => {
    const t = await anime([{}, { premium: true }, { territories: ["JP"] }, { ends: "2020-01-01" }, { revoked: true }, { source: false }]);
    const [free, prem, expired, foreign, revoked, none] = t.episodes as [number, number, number, number, number, number], jp = expired;
    const [u, p] = await Promise.all([user(), user({ premium: true })]);
    const why = async (v: typeof u | null, id: number, c = "IT") => { const r = await resolvePlayback(v, id, c); return r.ok ? "ok" : r.reason; };
    expect(await why(null, free)).toBe("ok");
    expect([await why(null, prem), await why(u, prem), await why(p, prem)]).toEqual(["LOGIN", "PREMIUM", "ok"]);
    expect([await why(p, jp), await why(null, jp, "JP")]).toEqual(["REGION", "ok"]);
    expect([await why(p, foreign), await why(p, revoked), await why(p, none), await why(p, 999999)]).toEqual(Array(4).fill("NO_SOURCE"));
  });
  it("un titolo in bozza non si riproduce", async () => {
    const t = await anime([{}], { published: false });
    expect(await resolvePlayback(null, t.episodes[0]!, "IT")).toEqual({ ok: false, reason: "NO_SOURCE" });
  });
  it("un abbonamento scaduto non vale", async () => {
    const p = await user({ premium: true });
    await withSystem((tx) => tx.run("update subscriptions set current_period_end=now()-interval '1 minute' where user_id=$1", [p.id]));
    expect((await reload(p.id)).isPremium).toBe(false);
  });
});

describe("pagamenti", () => {
  const stripe = new Stripe("sk_test_finta"), now = Math.floor(Date.now() / 1000);
  const event = (id: string, type: string, userId: string, status: string, created = now, live = false) => JSON.stringify({ id, object: "event", type, created, livemode: live, data: { object: { id: "sub_1", object: "subscription", customer: `cus_${userId}`, status, metadata: { user_id: userId }, items: { data: [{ current_period_end: now + 86400 }] } } } });
  const send = (body: string, secret = "whsec_finta") => handleWebhook(body, stripe.webhooks.generateTestHeaderString({ payload: body, secret }));
  it("chiavi di prova: modalità test", () => expect(billingMode()).toBe("test"));
  it("attiva, ignora i doppioni e gli eventi vecchi, disattiva", async () => {
    const u = await user(), on = event(`evt_${u.id}_1`, "customer.subscription.created", u.id, "active");
    expect(await send(on)).toBe("processed");
    expect((await reload(u.id)).isPremium).toBe(true);
    expect(await send(on)).toBe("duplicate");
    await send(event(`evt_${u.id}_2`, "customer.subscription.deleted", u.id, "canceled", now + 10));
    expect((await reload(u.id)).isPremium).toBe(false);
    await send(event(`evt_${u.id}_3`, "customer.subscription.updated", u.id, "active", now + 5)); // arrivato in ritardo
    expect((await reload(u.id)).isPremium).toBe(false);
  });
  it("rifiuta firme false ed eventi live non autorizzati", async () => {
    const u = await user(), body = event("evt_x", "customer.subscription.created", u.id, "active");
    await expect(send(body, "whsec_altro")).rejects.toMatchObject({ status: 400 });
    await expect(send(event("evt_y", "customer.subscription.created", u.id, "active", now, true))).rejects.toMatchObject({ status: 403 });
    expect((await reload(u.id)).isPremium).toBe(false);
  });
});
