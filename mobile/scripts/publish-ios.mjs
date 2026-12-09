// Publishes the iPhone app to the Rivendo Worker so Expo Go can open it, with no Expo
// or Apple account: the iOS bundle is exported locally, stored in the Worker's KV
// namespace and described by an Expo Updates manifest (protocol 0) that the Worker
// serves at /expo. Install Expo Go (App Store) and open https://<worker>/app on the iPhone.
//
//   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... node scripts/publish-ios.mjs
//
// Run scripts/deploy-worker.mjs once first (it creates the KV namespace and binding).
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID;
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const NAME = process.env.WORKER_NAME || 'rivendo';
const KV_NAME = process.env.KV_NAME || 'rivendo-app';
if (!ACCOUNT || !TOKEN) {
  console.error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN');
  process.exit(2);
}

const api = (path, init = {}) =>
  fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${TOKEN}`, ...(init.headers || {}) },
  }).then(async (r) => {
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.success === false) throw new Error(`${path}: ${r.status} ${JSON.stringify(j.errors || j)}`);
    return j.result;
  });

const kv = (await api('/storage/kv/namespaces?per_page=100')).find((n) => n.title === KV_NAME);
if (!kv) throw new Error(`KV namespace ${KV_NAME} not found: run scripts/deploy-worker.mjs first`);
const sub = await api('/workers/subdomain');
const BASE = process.env.RIVENDO_URL || `https://${NAME}.${sub.subdomain}.workers.dev`;

// 1. Export the iOS bundle (Hermes bytecode + assets) with the cloud address built in.
const out = mkdtempSync(join(tmpdir(), 'rivendo-ios-'));
execFileSync('npx', ['expo', 'export', '--platform', 'ios', '--output-dir', out, '--dump-assetmap'], {
  stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, EXPO_PUBLIC_RIVENDO_URL: BASE },
});
const config = JSON.parse(execFileSync('npx', ['expo', 'config', '--json', '--type', 'public'], { encoding: 'utf8' }));
const metadata = JSON.parse(readFileSync(join(out, 'metadata.json'), 'utf8')).fileMetadata.ios;

const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', ttf: 'font/ttf', otf: 'font/otf', svg: 'image/svg+xml' };
const sha256 = (b) => createHash('sha256').update(b).digest('base64url');
const md5 = (b) => createHash('md5').update(b).digest('hex');

async function upload(key, bytes, contentType) {
  const form = new FormData();
  form.append('value', new Blob([bytes]));
  form.append('metadata', JSON.stringify({ contentType }));
  await api(`/storage/kv/namespaces/${kv.id}/values/${encodeURIComponent(key)}`, { method: 'PUT', body: form });
}

// 2. Upload files (content-addressed by md5, so re-publishing only adds what changed).
const bundle = readFileSync(join(out, metadata.bundle));
const bundleKey = md5(bundle);
await upload(`a/${bundleKey}`, bundle, 'application/javascript');
const assets = [];
for (const a of metadata.assets) {
  const bytes = readFileSync(join(out, a.path));
  const key = a.path.split('/').pop();
  const contentType = TYPES[a.ext] || 'application/octet-stream';
  await upload(`a/${key}`, bytes, contentType);
  assets.push({ key, hash: sha256(bytes), contentType, fileExtension: `.${a.ext}`, url: `${BASE}/expo/a/${key}` });
}

// 3. Manifest (Expo Updates protocol 0, as Expo Go reads it).
const manifest = {
  id: randomUUID(),
  createdAt: new Date().toISOString(),
  runtimeVersion: `exposdk:${config.sdkVersion}`,
  launchAsset: { key: bundleKey, hash: sha256(bundle), contentType: 'application/javascript', fileExtension: '.bundle', url: `${BASE}/expo/a/${bundleKey}` },
  assets,
  metadata: {},
  extra: {
    expoClient: { ...config, extra: { ...(config.extra || {}) } },
    scopeKey: `@anonymous/${config.slug}-rivendo`,
  },
};
await upload('manifest/ios', JSON.stringify(manifest), 'application/json');
rmSync(out, { recursive: true, force: true });
console.log(`iPhone app published (${(bundle.length / 1e6).toFixed(1)} MB, ${assets.length} assets).`);
console.log(`Open on the iPhone: ${BASE}/app  (Expo Go link: ${BASE.replace(/^https/, 'exps')}/expo)`);
