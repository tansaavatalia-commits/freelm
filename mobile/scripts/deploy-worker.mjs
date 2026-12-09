// Publishes the web build (dist/) as a single Cloudflare Worker with the files
// embedded, using only the regular Workers API (no asset-upload session needed).
//
//   npm run build:web
//   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... node scripts/deploy-worker.mjs
//
// Result: https://rivendo.<your-subdomain>.workers.dev
//
// The Worker also serves POST /api/ai: a key-less, OpenAI-compatible chat endpoint
// backed by the account's free Workers AI allowance (binding "AI"), so the app can
// analyse photos without the user pasting any API key. Same-origin only for browsers
// (no CORS headers), photos are never stored.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID;
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const NAME = process.env.WORKER_NAME || 'rivendo';
if (!ACCOUNT || !TOKEN) {
  console.error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN');
  process.exit(2);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files = {};
for (const p of walk('dist')) {
  if (p.endsWith('.map')) continue;
  const path = '/' + relative('dist', p).split('\\').join('/');
  files[path] = [TYPES[extname(p)] || 'application/octet-stream', readFileSync(p).toString('base64')];
}

const worker = `const FILES = ${JSON.stringify(files)};
const cache = new Map();
function body(path) {
  let b = cache.get(path);
  if (!b) {
    const bin = atob(FILES[path][1]);
    b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    cache.set(path, b);
  }
  return b;
}
const MODELS = ['@cf/meta/llama-4-scout-17b-16e-instruct', '@cf/mistralai/mistral-small-3.1-24b-instruct', '@cf/google/gemma-3-12b-it'];
const jsonResponse = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
async function ai(request, env) {
  if (request.method !== 'POST') return jsonResponse({ error: { message: 'POST only' } }, 405);
  if (request.headers.get('x-rivendo') !== '1') return jsonResponse({ error: { message: 'forbidden' } }, 403);
  const len = Number(request.headers.get('content-length') || 0);
  if (len > 12e6) return jsonResponse({ error: { message: 'too large' } }, 413);
  let input;
  try { input = await request.json(); } catch { return jsonResponse({ error: { message: 'bad json' } }, 400); }
  if (!Array.isArray(input.messages)) return jsonResponse({ error: { message: 'messages required' } }, 400);
  const errors = [];
  for (const model of MODELS) {
    try {
      const out = await env.AI.run(model, { messages: input.messages, max_tokens: Math.min(Number(input.max_tokens) || 2048, 4096), temperature: 0.3 });
      const r = out && out.response;
      const content = typeof r === 'string' ? r : JSON.stringify(r ?? out);
      if (!content) throw new Error('empty');
      return jsonResponse({ model, choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] });
    } catch (e) {
      errors.push(model + ': ' + (e && e.message ? e.message : String(e)));
    }
  }
  const quota = errors.some((m) => /limit|quota|neurons|4006/i.test(m));
  return jsonResponse({ error: { message: errors.join(' | ') } }, quota ? 429 : 502);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/ai') return ai(request, env);
    let path = decodeURIComponent(url.pathname);
    if (!FILES[path]) {
      if (/\\.[a-z0-9]+$/i.test(path)) return new Response('Not found', { status: 404 });
      path = '/index.html'; // client-side routes (/sell, /item/…)
    }
    const hashed = path.startsWith('/_expo/');
    return new Response(body(path), {
      headers: {
        'content-type': FILES[path][0],
        'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      },
    });
  },
};
`;

const api = (path, init = {}) =>
  fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${TOKEN}`, ...(init.headers || {}) },
  }).then(async (r) => {
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.success === false) throw new Error(`${path}: ${r.status} ${JSON.stringify(j.errors || j)}`);
    return j.result;
  });

const json = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

// Workers API (POST-only flow): find or create the Worker, upload a version, deploy it.
const all = await api('/workers/workers');
let w = all.find((x) => x.name === NAME);
if (!w) w = await api('/workers/workers', json('POST', { name: NAME, subdomain: { enabled: true, previews_enabled: false } }));

console.log(`Uploading ${Object.keys(files).length} files (${(worker.length / 1e6).toFixed(1)} MB script)…`);
const version = await api(
  `/workers/workers/${w.id}/versions`,
  json('POST', {
    compatibility_date: '2026-12-01',
    main_module: 'worker.mjs',
    bindings: [{ type: 'ai', name: 'AI' }],
    modules: [{ name: 'worker.mjs', content_type: 'application/javascript+module', content_base64: Buffer.from(worker).toString('base64') }],
  }),
);
await api(
  `/workers/scripts/${NAME}/deployments`,
  json('POST', { strategy: 'percentage', versions: [{ version_id: version.id, percentage: 100 }] }),
);
await api(`/workers/scripts/${NAME}/subdomain`, json('POST', { enabled: true, previews_enabled: false }));
const sub = await api('/workers/subdomain');
console.log(`Live: https://${NAME}.${sub.subdomain}.workers.dev`);
