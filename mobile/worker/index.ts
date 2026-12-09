/**
 * Rivendo Worker (Cloudflare, free plan): serves the web app and its backend.
 *
 *   GET  /*                      the web build (embedded at deploy time)
 *   POST /api/ai                 key-less OpenAI-compatible chat (Workers AI binding)
 *   GET  /api/market?q=          live market prices from Wallapop's public search
 *   *    /api/sync/...           cloud backup & sync (D1), authenticated by the sync key
 *   POST /api/autopilot/run      run the agents' routine in the cloud now
 *   cron                         daily routine for every shop with autopilot on
 *
 * Built by scripts/deploy-worker.mjs with esbuild; it reuses the app's own agent
 * team (src/lib/agents) so the cloud and the phone run exactly the same logic.
 */
import { runRoutine } from '../src/lib/agents/team';
import type { AgentContext } from '../src/lib/agents/tools';
import type { LlmMessage, Proposal } from '../src/lib/agents/runtime';
import { marketStats, parseWallapop, type MarketStats } from '../src/lib/market';
import type { Item, Settings } from '../src/lib/types';
// Generated at deploy time: { "/path": [contentType, base64] }.
import FILES from './.gen/files.json';

interface D1Result<T> { results: T[] }
interface D1Stmt {
  bind(...v: unknown[]): D1Stmt;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<unknown>;
}
interface Env {
  AI: { run(model: string, input: unknown): Promise<{ response?: unknown }> };
  DB: { prepare(sql: string): D1Stmt; batch(stmts: D1Stmt[]): Promise<unknown>; exec(sql: string): Promise<unknown> };
  /** iPhone app bundle for Expo Go (scripts/publish-ios.mjs). */
  APP?: { getWithMetadata(key: string, type: 'stream'): Promise<{ value: ReadableStream | null; metadata: { contentType?: string } | null }> };
}
interface Ctx { waitUntil(p: Promise<unknown>): void }

const files = FILES as unknown as Record<string, [string, string]>;
const MODELS = ['@cf/meta/llama-4-scout-17b-16e-instruct', '@cf/mistralai/mistral-small-3.1-24b-instruct', '@cf/google/gemma-3-12b-it'];

const json = (obj: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });
const fail = (message: string, status: number) => json({ error: { message } }, status);

// ---------- static files ----------
const bodies = new Map<string, Uint8Array>();
function body(path: string): Uint8Array {
  let b = bodies.get(path);
  if (!b) {
    const bin = atob(files[path][1]);
    b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    bodies.set(path, b);
  }
  return b;
}
function serveStatic(url: URL): Response {
  let path = decodeURIComponent(url.pathname);
  if (!files[path]) {
    if (/\.[a-z0-9]+$/i.test(path)) return new Response('Not found', { status: 404 });
    path = '/index.html';
  }
  return new Response(body(path) as unknown as BodyInit, {
    headers: {
      'content-type': files[path][0],
      'cache-control': path.startsWith('/_expo/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    },
  });
}

// ---------- AI ----------
export async function chat(env: Env, messages: unknown[], maxTokens = 2048): Promise<{ model: string; content: string }> {
  const errors: string[] = [];
  for (const model of MODELS) {
    try {
      const out = await env.AI.run(model, { messages, max_tokens: Math.min(maxTokens, 4096), temperature: 0.3 });
      const r = out?.response;
      const content = typeof r === 'string' ? r : JSON.stringify(r ?? out);
      if (!content) throw new Error('empty');
      return { model, content };
    } catch (e) {
      errors.push(`${model}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const err = new Error(errors.join(' | '));
  (err as Error & { quota?: boolean }).quota = errors.some((m) => /limit|quota|neurons|4006/i.test(m));
  throw err;
}

async function aiRoute(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return fail('POST only', 405);
  if (request.headers.get('x-rivendo') !== '1') return fail('forbidden', 403);
  if (Number(request.headers.get('content-length') || 0) > 12e6) return fail('too large', 413);
  let input: { messages?: unknown[]; max_tokens?: number };
  try { input = await request.json(); } catch { return fail('bad json', 400); }
  if (!Array.isArray(input.messages)) return fail('messages required', 400);
  try {
    const { model, content } = await chat(env, input.messages, Number(input.max_tokens) || 2048);
    return json({ model, choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] });
  } catch (e) {
    return fail((e as Error).message, (e as { quota?: boolean }).quota ? 429 : 502);
  }
}

// ---------- market ----------
export async function fetchMarket(q: string, lat = '40.4168', lon = '-3.7038'): Promise<MarketStats> {
  const api = `https://api.wallapop.com/api/v3/search?keywords=${encodeURIComponent(q)}&source=search_box&latitude=${lat}&longitude=${lon}&order_by=most_relevance`;
  const res = await fetch(api, { headers: { Accept: 'application/json', 'X-DeviceOS': '0', 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' } });
  if (!res.ok) throw new Error(`wallapop ${res.status}`);
  return marketStats(q, parseWallapop(await res.json()));
}

async function marketRoute(url: URL): Promise<Response> {
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 120);
  if (q.length < 2) return fail('q required', 400);
  const lat = url.searchParams.get('lat') ?? '40.4168';
  const lon = url.searchParams.get('lon') ?? '-3.7038';
  const cacheKey = new Request(`https://cache.rivendo/market?q=${encodeURIComponent(q.toLowerCase())}&lat=${lat}&lon=${lon}`);
  const cache = (globalThis as unknown as { caches?: { default: Cache } }).caches?.default;
  const hit = cache ? await cache.match(cacheKey) : undefined;
  if (hit) return hit;
  let stats: MarketStats;
  try {
    stats = await fetchMarket(q, lat, lon);
  } catch (e) {
    return fail((e as Error).message, 502);
  }
  const out = json(stats, 200, { 'cache-control': 'public, max-age=21600' });
  if (cache) await cache.put(cacheKey, out.clone());
  return out;
}

// ---------- sync ----------
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS users (user TEXT PRIMARY KEY, created INTEGER, seen INTEGER, autopilot INTEGER DEFAULT 1)',
  // `synced` is server time: devices pull by it, so a phone with a wrong clock misses nothing.
  'CREATE TABLE IF NOT EXISTS items_v2 (user TEXT, id TEXT, updated INTEGER, synced INTEGER, deleted INTEGER DEFAULT 0, data TEXT, PRIMARY KEY (user, id))',
  'CREATE INDEX IF NOT EXISTS items_v2_synced ON items_v2 (user, synced)',
  'CREATE TABLE IF NOT EXISTS photos (user TEXT, hash TEXT, data TEXT, PRIMARY KEY (user, hash))',
  'CREATE TABLE IF NOT EXISTS meta (user TEXT, key TEXT, updated INTEGER, data TEXT, PRIMARY KEY (user, key))',
];
let schemaReady = false;
async function ensureSchema(env: Env) {
  if (schemaReady) return;
  await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
  schemaReady = true;
}

async function userOf(request: Request, env: Env): Promise<string | null> {
  const key = (request.headers.get('x-rivendo-key') ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (key.length < 20) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('rivendo:' + key));
  const user = [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
  await ensureSchema(env);
  const now = Date.now();
  await env.DB.prepare('INSERT INTO users (user, created, seen) VALUES (?, ?, ?) ON CONFLICT(user) DO UPDATE SET seen = excluded.seen').bind(user, now, now).run();
  return user;
}

const META_KEYS = new Set(['settings', 'memory', 'inbox', 'reports']);

async function syncRoute(request: Request, env: Env, url: URL): Promise<Response> {
  const user = await userOf(request, env);
  if (!user) return fail('sync key required', 401);
  const path = url.pathname.replace('/api/sync', '');
  const db = env.DB;

  if (path === '/items' && request.method === 'GET') {
    const since = Number(url.searchParams.get('since') ?? 0);
    const now = Date.now();
    const { results } = await db.prepare('SELECT id, updated, deleted, data FROM items_v2 WHERE user = ? AND synced > ? AND synced <= ? ORDER BY synced').bind(user, since, now).all<{ id: string; updated: number; deleted: number; data: string | null }>();
    return json({ now, items: results.map((r) => ({ id: r.id, updated: r.updated, deleted: !!r.deleted, data: r.deleted ? undefined : r.data })) });
  }
  if (path === '/items' && request.method === 'PUT') {
    const { items } = (await request.json()) as { items: { id: string; updated: number; deleted?: boolean; data?: string }[] };
    if (!Array.isArray(items) || items.length > 200) return fail('items: array of at most 200', 400);
    const stmts = items.map((it) => {
      if (typeof it.id !== 'string' || !Number.isFinite(it.updated)) throw new Error('bad row');
      if (!it.deleted && (typeof it.data !== 'string' || it.data.length > 900_000)) throw new Error('bad data');
      // Last write wins: never let an older copy overwrite a newer one.
      return db.prepare(
        'INSERT INTO items_v2 (user, id, updated, synced, deleted, data) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user, id) DO UPDATE SET updated = excluded.updated, synced = excluded.synced, deleted = excluded.deleted, data = excluded.data WHERE excluded.updated >= items_v2.updated',
      ).bind(user, it.id, it.updated, Date.now(), it.deleted ? 1 : 0, it.deleted ? null : it.data);
    });
    if (stmts.length) await db.batch(stmts);
    return json({ ok: true, count: stmts.length });
  }
  if (path === '/photos/missing' && request.method === 'POST') {
    const { hashes } = (await request.json()) as { hashes: string[] };
    const list = (Array.isArray(hashes) ? hashes : []).slice(0, 500).map(String);
    if (!list.length) return json({ missing: [] });
    const have = new Set<string>();
    for (let i = 0; i < list.length; i += 90) {
      const chunk = list.slice(i, i + 90);
      const { results } = await db.prepare(`SELECT hash FROM photos WHERE user = ? AND hash IN (${chunk.map(() => '?').join(',')})`).bind(user, ...chunk).all<{ hash: string }>();
      for (const r of results) have.add(r.hash);
    }
    return json({ missing: list.filter((h) => !have.has(h)) });
  }
  if (path === '/photo' && request.method === 'PUT') {
    const { hash, data } = (await request.json()) as { hash: string; data: string };
    if (typeof hash !== 'string' || !/^[0-9a-z]{6,40}$/.test(hash)) return fail('bad hash', 400);
    if (typeof data !== 'string' || !data.startsWith('data:image/') || data.length > 1_900_000) return fail('bad photo', 400);
    await db.prepare('INSERT OR REPLACE INTO photos (user, hash, data) VALUES (?, ?, ?)').bind(user, hash, data).run();
    return json({ ok: true });
  }
  if (path === '/photo' && request.method === 'GET') {
    const row = await db.prepare('SELECT data FROM photos WHERE user = ? AND hash = ?').bind(user, url.searchParams.get('h') ?? '').first<{ data: string }>();
    return row ? json({ data: row.data }, 200, { 'cache-control': 'private, max-age=31536000, immutable' }) : fail('not found', 404);
  }
  const metaMatch = path.match(/^\/meta\/([a-z]+)$/);
  if (metaMatch && META_KEYS.has(metaMatch[1])) {
    const key = metaMatch[1];
    if (request.method === 'GET') {
      const row = await db.prepare('SELECT data, updated FROM meta WHERE user = ? AND key = ?').bind(user, key).first<{ data: string; updated: number }>();
      return json({ updated: row?.updated ?? 0, data: row ? JSON.parse(row.data) : null });
    }
    if (request.method === 'PUT') {
      const text = await request.text();
      if (text.length > 200_000) return fail('too large', 413);
      const data = JSON.parse(text);
      await db.prepare('INSERT OR REPLACE INTO meta (user, key, updated, data) VALUES (?, ?, ?, ?)').bind(user, key, Date.now(), JSON.stringify(data)).run();
      if (key === 'settings' && typeof data?.cloudAutopilot === 'boolean') {
        await db.prepare('UPDATE users SET autopilot = ? WHERE user = ?').bind(data.cloudAutopilot ? 1 : 0, user).run();
      }
      return json({ ok: true });
    }
    if (request.method === 'DELETE') {
      await db.prepare('DELETE FROM meta WHERE user = ? AND key = ?').bind(user, key).run();
      return json({ ok: true });
    }
  }
  return fail('not found', 404);
}

// ---------- iPhone app for Expo Go ----------
// Expo Go opens exps://<host>/expo: an Expo Updates manifest (protocol 0) whose bundle and
// assets live in KV. /app is the page to open on the iPhone.
async function expoRoute(request: Request, env: Env, url: URL): Promise<Response> {
  if (!env.APP) return fail('app non pubblicata', 404);
  const exps = `exps://${url.host}/expo`;
  if (url.pathname === '/app') {
    const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rivendo per iPhone</title>
<style>body{font-family:-apple-system,system-ui,sans-serif;margin:0;padding:28px;background:#5B3DF5;color:#fff;line-height:1.45}a.b{display:block;text-align:center;background:#fff;color:#5B3DF5;font-weight:700;padding:16px;border-radius:14px;text-decoration:none;margin:14px 0;font-size:18px}ol{padding-left:20px}small{opacity:.8}</style></head>
<body><h1>Rivendo per iPhone</h1><ol><li>Installa <b>Expo Go</b> (gratis, senza registrarti).</li><li>Torna qui e premi <b>Apri Rivendo</b>.</li></ol>
<a class="b" href="https://apps.apple.com/app/expo-go/id982107779">1 · Scarica Expo Go</a>
<a class="b" href="${exps}">2 · Apri Rivendo</a>
<p><small>Se il pulsante non apre l'app: in Expo Go tocca "Enter URL manually" e incolla<br><b>${exps}</b></small></p></body></html>`;
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  }
  if (url.pathname === '/expo') {
    const platform = request.headers.get('expo-platform') ?? url.searchParams.get('platform');
    if (!platform && (request.headers.get('accept') ?? '').includes('text/html')) return Response.redirect(`${url.origin}/app`, 302);
    if (platform && platform !== 'ios') return fail('solo iPhone', 404);
    const { value } = await env.APP.getWithMetadata('manifest/ios', 'stream');
    if (!value) return fail('app non pubblicata', 404);
    const accept = request.headers.get('accept') ?? '';
    return new Response(value as unknown as BodyInit, {
      headers: {
        'content-type': accept.includes('application/expo+json') ? 'application/expo+json' : 'application/json',
        'expo-protocol-version': '0',
        'expo-sfv-version': '0',
        'cache-control': 'private, max-age=0',
      },
    });
  }
  const key = url.pathname.slice('/expo/a/'.length);
  if (!url.pathname.startsWith('/expo/a/') || !/^[a-f0-9]{32}$/.test(key)) return fail('not found', 404);
  const { value, metadata } = await env.APP.getWithMetadata(`a/${key}`, 'stream');
  if (!value) return fail('not found', 404);
  return new Response(value as unknown as BodyInit, {
    headers: { 'content-type': metadata?.contentType ?? 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable' },
  });
}

// ---------- cloud agents ----------
async function getMeta<T>(env: Env, user: string, key: string, fallback: T): Promise<T> {
  const row = await env.DB.prepare('SELECT data FROM meta WHERE user = ? AND key = ?').bind(user, key).first<{ data: string }>();
  return row ? (JSON.parse(row.data) as T) : fallback;
}
async function putMeta(env: Env, user: string, key: string, data: unknown) {
  await env.DB.prepare('INSERT OR REPLACE INTO meta (user, key, updated, data) VALUES (?, ?, ?, ?)').bind(user, key, Date.now(), JSON.stringify(data)).run();
}

export async function cloudRoutine(env: Env, user: string): Promise<{ answer: string; proposals: number }> {
  const settings = await getMeta<Settings | null>(env, user, 'settings', null);
  if (!settings) return { answer: 'Nessuna impostazione sincronizzata.', proposals: 0 };
  const { results } = await env.DB.prepare('SELECT data FROM items_v2 WHERE user = ? AND deleted = 0').bind(user).all<{ data: string }>();
  const items: Item[] = results.map((r) => JSON.parse(r.data));
  const memory = await getMeta<string[]>(env, user, 'memory', []);
  const ctx: AgentContext = {
    items: () => items,
    saveItem: () => { throw new Error('nel cloud gli agenti preparano solo proposte'); },
    settings: { ...settings, providers: [] },
    now: Date.now,
    memory: { list: () => memory, add: () => {}, remove: () => {} },
    market: (q) => fetchMarket(q),
  };
  const llm = (messages: LlmMessage[]) => chat(env, messages, 1500).then((r) => r.content);
  const out = await runRoutine({ llm, ctx });
  const inbox = await getMeta<Proposal[]>(env, user, 'inbox', []);
  // Do not stack the same proposal twice if yesterday's is still waiting.
  const key = (p: Proposal) => p.tool + JSON.stringify(p.args);
  const known = new Set(inbox.map(key));
  const fresh = out.proposals.filter((p) => !known.has(key(p))).map((p) => ({ ...p, agent: p.agent, summary: `☁️ ${p.summary}` }));
  await putMeta(env, user, 'inbox', [...inbox, ...fresh].slice(-50));
  const reports = await getMeta<{ at: number; text: string; proposals: number }[]>(env, user, 'reports', []);
  await putMeta(env, user, 'reports', [...reports, { at: Date.now(), text: out.answer, proposals: fresh.length }].slice(-14));
  return { answer: out.answer, proposals: fresh.length };
}

async function autopilotRoute(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return fail('POST only', 405);
  const user = await userOf(request, env);
  if (!user) return fail('sync key required', 401);
  try {
    return json(await cloudRoutine(env, user));
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e), 502);
  }
}

async function scheduled(env: Env) {
  await ensureSchema(env);
  const weekAgo = Date.now() - 7 * 86_400_000;
  const { results } = await env.DB.prepare('SELECT user FROM users WHERE autopilot = 1 AND seen > ? LIMIT 20').bind(weekAgo).all<{ user: string }>();
  for (const { user } of results) {
    try {
      await cloudRoutine(env, user);
    } catch (e) {
      console.log('routine failed', user.slice(0, 6), e instanceof Error ? e.message : e);
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/expo' || url.pathname.startsWith('/expo/') || url.pathname === '/app') return await expoRoute(request, env, url);
      if (url.pathname === '/api/ai') return await aiRoute(request, env);
      if (url.pathname === '/api/market') return await marketRoute(url);
      if (url.pathname.startsWith('/api/sync/')) return await syncRoute(request, env, url);
      if (url.pathname === '/api/autopilot/run') return await autopilotRoute(request, env);
      if (url.pathname.startsWith('/api/')) return fail('not found', 404);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e), 500);
    }
    return serveStatic(url);
  },
  async scheduled(_event: unknown, env: Env, ctx: Ctx) {
    ctx.waitUntil(scheduled(env));
  },
};
