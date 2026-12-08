// Publishes the web build (dist/) as a single Cloudflare Worker with the files
// embedded, using only the regular Workers API (no asset-upload session needed).
//
//   npm run build:web
//   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... node scripts/deploy-worker.mjs
//
// Result: https://rivendo.<your-subdomain>.workers.dev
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
export default {
  async fetch(request) {
    const url = new URL(request.url);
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
