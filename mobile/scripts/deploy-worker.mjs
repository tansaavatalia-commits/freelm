// Publishes Rivendo to Cloudflare Workers (free plan): the web build (dist/) and the
// backend in worker/index.ts (key-less AI, market prices, cloud sync, cloud agents),
// bundled with esbuild, plus a D1 database and a daily cron. Only the regular
// Workers API is used (no asset-upload session needed).
//
//   npm run build:web
//   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... node scripts/deploy-worker.mjs
//
// Result: https://rivendo.<your-subdomain>.workers.dev
import { build } from 'esbuild';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID;
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const NAME = process.env.WORKER_NAME || 'rivendo';
const DB_NAME = process.env.D1_NAME || 'rivendo';
// Daily routine at 07:17 UTC (08:17 / 09:17 in Spain).
const CRON = process.env.ROUTINE_CRON || '17 7 * * *';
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
};

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

// 1. Embed the web build.
const files = {};
for (const p of walk('dist')) {
  if (p.endsWith('.map')) continue;
  const path = '/' + relative('dist', p).split('\\').join('/');
  files[path] = [TYPES[extname(p)] || 'application/octet-stream', readFileSync(p).toString('base64')];
}
mkdirSync('worker/.gen', { recursive: true });
writeFileSync('worker/.gen/files.json', JSON.stringify(files));

// 2. Bundle the backend (it imports the app's agent team from src/lib).
const out = await build({
  entryPoints: ['worker/index.ts'],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  minify: true,
  write: false,
  logLevel: 'warning',
});
const worker = out.outputFiles[0].text;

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

// 3. D1 database (free: 5 GB), created on first deploy.
let db = (await api(`/d1/database?name=${DB_NAME}`)).find((d) => d.name === DB_NAME);
if (!db) {
  db = await api('/d1/database', json('POST', { name: DB_NAME }));
  console.log(`Created D1 database ${DB_NAME}`);
}

// 3b. KV namespace for the iPhone app bundle served to Expo Go (scripts/publish-ios.mjs).
const KV_NAME = process.env.KV_NAME || 'rivendo-app';
let kv = (await api('/storage/kv/namespaces?per_page=100')).find((n) => n.title === KV_NAME);
if (!kv) {
  kv = await api('/storage/kv/namespaces', json('POST', { title: KV_NAME }));
  console.log(`Created KV namespace ${KV_NAME}`);
}

// 4. Worker: find or create, upload a version, deploy it, schedule the routine.
const all = await api('/workers/workers');
let w = all.find((x) => x.name === NAME);
if (!w) w = await api('/workers/workers', json('POST', { name: NAME, subdomain: { enabled: true, previews_enabled: false } }));

console.log(`Uploading ${Object.keys(files).length} files (${(worker.length / 1e6).toFixed(1)} MB script)…`);
const version = await api(
  `/workers/workers/${w.id}/versions`,
  json('POST', {
    compatibility_date: '2026-12-01',
    main_module: 'worker.mjs',
    bindings: [
      { type: 'ai', name: 'AI' },
      { type: 'd1', name: 'DB', id: db.uuid },
      { type: 'kv_namespace', name: 'APP', namespace_id: kv.id },
    ],
    modules: [{ name: 'worker.mjs', content_type: 'application/javascript+module', content_base64: Buffer.from(worker).toString('base64') }],
  }),
);
await api(
  `/workers/scripts/${NAME}/deployments`,
  json('POST', { strategy: 'percentage', versions: [{ version_id: version.id, percentage: 100 }] }),
);
await api(`/workers/scripts/${NAME}/schedules`, json('PUT', [{ cron: CRON }]));
await api(`/workers/scripts/${NAME}/subdomain`, json('POST', { enabled: true, previews_enabled: false }));
const sub = await api('/workers/subdomain');
console.log(`Live: https://${NAME}.${sub.subdomain}.workers.dev (routine: ${CRON} UTC)`);
