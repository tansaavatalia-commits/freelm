// Builds the installable web version (PWA) into dist/: `npm run build:web`.
// Safari → Condividi → "Aggiungi alla schermata Home" opens it full screen.
import { execSync } from 'node:child_process';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

execSync('npx expo export --platform web --output-dir dist', { stdio: 'inherit' });

copyFileSync('assets/images/icon.png', 'dist/apple-touch-icon.png');
copyFileSync('assets/images/icon.png', 'dist/icon-1024.png');
writeFileSync(
  'dist/manifest.webmanifest',
  JSON.stringify(
    {
      name: 'Rivendo',
      short_name: 'Rivendo',
      description: 'Vendi su Wallapop, Vinted, Milanuncios e altre piattaforme scattando una foto.',
      start_url: '/',
      display: 'standalone',
      background_color: '#F4F3F8',
      theme_color: '#5B3DF5',
      lang: 'it',
      icons: [{ src: '/icon-1024.png', sizes: '1024x1024', type: 'image/png', purpose: 'any' }],
    },
    null,
    2,
  ),
);

const head = [
  '<link rel="manifest" href="/manifest.webmanifest">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-title" content="Rivendo">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
  '<meta name="theme-color" content="#5B3DF5">',
].join('\n    ');
let html = readFileSync('dist/index.html', 'utf8');
html = html
  .replace(/<meta name="viewport"[^>]*>/, '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">')
  .replace('</head>', `    ${head}\n  </head>`);
writeFileSync('dist/index.html', html);
console.log('PWA ready in dist/');
