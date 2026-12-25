/** Genera le icone dell'app dal marchio: `npx tsx scripts/icons.ts`. */
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

const mark = '<circle cx="16" cy="13" r="10" fill="#ff5a6e"/><path d="M1 19q3.750-4 7.500 0t7.500 0 7.500 0 7.500 0v3q-3.750 4-7.500 0t-7.500 0-7.500 0T1 22z" fill="#f4efe3"/><path d="M5 27q2.750-2.500 5.500 0t5.500 0 5.500 0 5.500 0" fill="none" stroke="#7be0c8" stroke-width="2" stroke-linecap="round"/>';
const svg = (pad: number, r: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${32 + pad * 2} ${32 + pad * 2}"><rect x="${-pad}" y="${-pad}" width="100%" height="100%" rx="${r}" fill="#06141a"/>${mark}</svg>`;
await mkdir("public/icons", { recursive: true });
const png = (name: string, size: number, pad: number, r = 0) => sharp(Buffer.from(svg(pad, r)), { density: 1200 }).resize(size, size).png({ compressionLevel: 9 }).toFile(`public/icons/${name}`);
await Promise.all([png("icon-192.png", 192, 5, 8), png("icon-512.png", 512, 5, 8), png("maskable-512.png", 512, 10), png("apple-touch-icon.png", 180, 6), png("badge-96.png", 96, 3)]);
await writeFile("src/app/icon.svg", svg(2, 7));
