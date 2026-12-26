/** Illustrazioni originali generate dal titolo: nessuna immagine di terzi finché non c'è una licenza.
 *  Paesaggi a strati con retino da manga; motivo scelto dai generi, tutto il resto dal seme. Deterministico. */
type Rnd = () => number;
export function seeded(s: string): Rnd {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}
// cielo alto, cielo basso, astro, strato lontano, strato vicino, accento
const PALETTES: [string, string, string, string, string, string][] = [
  ["#0f2d3a", "#e8785a", "#ffe2b0", "#7b3b4e", "#14202e", "#ffd166"], ["#142850", "#6aa5c9", "#f7f3e3", "#2f5d86", "#0b1836", "#ff6b6b"],
  ["#3a1c4a", "#f29f8f", "#fff0d9", "#8a4468", "#1f0f2c", "#7be0c8"], ["#0c3b3a", "#a9d8a0", "#fdf6d8", "#2e7a68", "#07211f", "#ff7f50"],
  ["#1c1c38", "#c65b7c", "#ffd9c7", "#5d2e5c", "#0e0d1f", "#8de4ff"], ["#7a1f2b", "#f0b67f", "#fff3d6", "#4d1520", "#1f080d", "#f4efe3"],
  ["#0d2b1f", "#e3c567", "#fffbe6", "#3f6b3a", "#07170f", "#ff5a6e"], ["#26335c", "#f7c6c7", "#ffffff", "#6e7bb3", "#121935", "#ff8fa3"],
  ["#10242b", "#5fb3b3", "#eafff5", "#1f5560", "#081317", "#f5c86b"], ["#432818", "#ffb563", "#fff1d0", "#8f4a22", "#1c0f08", "#61d4c5"],
];
type Motif = "city" | "sea" | "petals" | "torii" | "peaks" | "track" | "stars";
const MOTIFS: [RegExp, Motif][] = [
  [/horror|thriller|vampir|mister|mystery|psicologico|psychological|dark/i, "torii"], [/mecha|cyberpunk|milita/i, "city"], [/fantascienza|sci-fi|viaggi nel tempo|time travel/i, "stars"], [/sport/i, "track"],
  [/sentimentale|romance|scolastico|school|slice|mah|magical|yuri|boys|musi[ck]/i, "petals"], [/avventura|adventure|storico|historical/i, "sea"], [/fantasy|isekai|azione|action/i, "peaks"],
];
const f = (n: number) => Math.round(n * 10) / 10;

function ridge(r: Rnd, w: number, y: number, amp: number, h: number, steps: number, sharp: boolean) {
  const pts = Array.from({ length: steps + 1 }, (_, i) => [f((i / steps) * w), f(y - amp * (sharp ? (i % 2 ? 0.45 + r() * 0.55 : r() * 0.35) : r()))] as const);
  let d = `M0 ${h}L0 ${pts[0]![1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [px, py] = pts[i - 1]!, [x, yy] = pts[i]!, mx = f((px + x) / 2);
    d += sharp ? `L${x} ${yy}` : `C${mx} ${py} ${mx} ${yy} ${x} ${yy}`;
  }
  return `${d}L${w} ${h}Z`;
}
export function artSvg(slug: string, genres: string[], kind: "poster" | "banner"): string {
  const r = seeded(slug), [w, h] = kind === "poster" ? [600, 900] : [1920, 1080];
  const [top, low, orb, far, near, accent] = PALETTES[Math.floor(r() * PALETTES.length)]!;
  const fit = genres.flatMap((g) => MOTIFS.filter(([re]) => re.test(g)).map(([, m]) => m)), pool = fit.length ? fit : (["peaks", "sea", "petals", "stars", "city"] as const), motif = pool[Math.floor(r() * pool.length)]!, sky = motif === "stars" || motif === "track" ? 0 : r();
  const u = Math.min(w, h), ox = f(w * (kind === "poster" ? 0.25 + r() * 0.5 : 0.6 + r() * 0.22)), low0 = sky > 0.72, oy = f(h * (low0 ? 0.56 : 0.24 + r() * 0.18)), R = f(u * (low0 ? 0.36 + r() * 0.08 : sky > 0.5 ? 0.13 + r() * 0.05 : 0.18 + r() * 0.12));
  const dots = (id: string, c: string, s: number) => `<pattern id="${id}" width="${s}" height="${s}" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><circle cx="${s / 2}" cy="${s / 2}" r="${f(s * 0.24)}" fill="${c}"/></pattern>`;
  const horizon = h * 0.66;
  let mid = "";
  if (motif === "peaks") mid = `<path d="${ridge(r, w, horizon, h * 0.3, h, 7, true)}" fill="${far}"/><path d="${ridge(r, w, horizon, h * 0.3, h, 9, true)}" fill="url(#tone)" opacity=".5"/><path d="${ridge(r, w, h * 0.8, h * 0.16, h, 6, false)}" fill="${near}"/>`;
  if (motif === "sea") {
    mid = `<path d="${ridge(r, w, horizon, h * 0.12, h, 5, false)}" fill="${far}"/>`;
    const s = u * 0.17;
    for (let row = 0; row * s * 0.42 < h * 0.4; row++) for (let x = -s; x < w + s; x += s) {
      const cx = f(x + (row % 2 ? s / 2 : 0)), cy = f(h * 0.74 + row * s * 0.42);
      mid += `<g fill="${near}" stroke="${row % 3 ? far : low}" stroke-width="${f(u * 0.004)}"><circle cx="${cx}" cy="${cy}" r="${f(s / 2)}"/><circle cx="${cx}" cy="${cy}" r="${f(s * 0.34)}"/><circle cx="${cx}" cy="${cy}" r="${f(s * 0.18)}"/></g>`;
    }
  }
  if (motif === "city") {
    for (const [c, base, max] of [[far, 0.62, 0.34], [near, 0.8, 0.36]] as const) for (let x = -10; x < w; ) {
      const bw = u * (0.06 + r() * 0.1), bh = h * max * (0.35 + r() * 0.65), y = h * base - bh * 0.6;
      mid += `<rect x="${f(x)}" y="${f(y)}" width="${f(bw + 1)}" height="${f(h - y)}" fill="${c}"/>`;
      if (c === near) for (let k = 0; k < 7; k++) if (r() > 0.4) mid += `<rect x="${f(x + bw * (0.15 + 0.3 * Math.floor(r() * 3)))}" y="${f(y + u * 0.04 * (k + 1))}" width="${f(bw * 0.16)}" height="${f(u * 0.014)}" fill="${r() > 0.75 ? accent : orb}" opacity=".85"/>`;
      x += bw;
    }
  }
  if (motif === "petals") {
    mid = `<path d="${ridge(r, w, h * 0.72, h * 0.12, h, 4, false)}" fill="${far}"/><path d="${ridge(r, w, h * 0.86, h * 0.1, h, 5, false)}" fill="${near}"/>`;
    const px = f(w * (0.12 + r() * 0.15)), t = f(u * 0.012);
    mid += `<g stroke="${near}" stroke-width="${t}" fill="none"><path d="M${px} ${h}V${f(h * 0.3)}M${f(px - u * 0.09)} ${f(h * 0.36)}h${f(u * 0.18)}M${f(px - u * 0.07)} ${f(h * 0.41)}h${f(u * 0.14)}"/><path stroke-width="${f(t / 4)}" d="M${f(px - u * 0.08)} ${f(h * 0.36)}Q${f(w * 0.5)} ${f(h * 0.5)} ${w} ${f(h * 0.33)}M${f(px + u * 0.08)} ${f(h * 0.36)}Q${f(w * 0.6)} ${f(h * 0.47)} ${w} ${f(h * 0.3)}"/></g>`;
    for (let i = 0; i < 26; i++) { const s = u * (0.012 + r() * 0.022); mid += `<ellipse cx="${f(r() * w)}" cy="${f(r() * h * 0.92)}" rx="${f(s)}" ry="${f(s * 0.55)}" fill="${r() > 0.5 ? accent : orb}" opacity="${f(0.5 + r() * 0.5)}" transform="rotate(${Math.floor(r() * 180)} ${f(w / 2)} ${f(h / 2)})"/>`; }
  }
  if (motif === "torii") {
    mid = `<path d="${ridge(r, w, h * 0.7, h * 0.16, h, 8, true)}" fill="${far}"/>`;
    const s = u * 0.62, x = f(ox - s / 2), y = f(h * 0.46);
    mid += `<g fill="${near}"><path d="M${f(x - s * 0.1)} ${y}q${f(s * 0.6)} ${f(s * 0.09)} ${f(s * 1.2)} 0l${f(-s * 0.04)} ${f(s * 0.12)}q${f(-s * 0.56)} ${f(s * 0.07)} ${f(-s * 1.12)} 0z"/><rect x="${f(x + s * 0.02)}" y="${f(y + s * 0.26)}" width="${f(s * 0.96)}" height="${f(s * 0.075)}"/><path d="M${f(x + s * 0.14)} ${f(y + s * 0.1)}h${f(s * 0.1)}l${f(-s * 0.03)} ${h}h${f(-s * 0.12)}zM${f(x + s * 0.76)} ${f(y + s * 0.1)}h${f(s * 0.1)}l${f(s * 0.05)} ${h}h${f(-s * 0.12)}z"/></g><path d="${ridge(r, w, h * 0.9, h * 0.06, h, 6, false)}" fill="${near}"/>`;
  }
  if (motif === "track") {
    for (let i = 0; i < 8; i++) mid += `<path d="M${f(ox - w * 0.02 * i)} ${f(h * 0.58)}L${f(-w * 0.5 + i * w * 0.32)} ${h}h${f(w * 0.17)}z" fill="${i % 2 ? far : near}"/>`;
    for (let i = 0; i < 16; i++) { const a = r() * 6.28, a2 = a + 0.05; mid += `<path d="M${f(ox + Math.cos(a) * R * 1.3)} ${f(oy + Math.sin(a) * R * 1.3)}L${f(ox + Math.cos(a) * w * 1.4)} ${f(oy + Math.sin(a) * w * 1.4)}L${f(ox + Math.cos(a2) * w * 1.4)} ${f(oy + Math.sin(a2) * w * 1.4)}z" fill="${orb}" opacity=".14"/>`; }
  }
  if (motif === "stars") {
    for (let i = 0; i < 60; i++) mid += `<circle cx="${f(r() * w)}" cy="${f(r() * h * 0.7)}" r="${f(u * (0.0015 + r() * 0.004))}" fill="${orb}"/>`;
    mid += `<g fill="none" stroke="${accent}" stroke-width="${f(u * 0.008)}" transform="rotate(-18 ${ox} ${oy})"><ellipse cx="${ox}" cy="${oy}" rx="${f(R * 1.8)}" ry="${f(R * 0.42)}"/><ellipse cx="${ox}" cy="${oy}" rx="${f(R * 2.1)}" ry="${f(R * 0.52)}" opacity=".4"/></g><path d="${ridge(r, w, h * 0.84, h * 0.1, h, 6, false)}" fill="${far}"/><path d="${ridge(r, w, h * 0.92, h * 0.08, h, 9, true)}" fill="${near}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset=".72" stop-color="${low}"/></linearGradient>${dots("tone", near, f(u * 0.014))}${dots("tone2", orb, f(u * 0.02))}<linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset=".15" stop-color="#fff" stop-opacity=".55"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="m"><rect width="${w}" height="${h}" fill="url(#fade)"/></mask><mask id="c"><rect width="${w}" height="${h}" fill="#fff"/><circle cx="${f(ox + R * 0.42)}" cy="${f(oy - R * 0.2)}" r="${f(R * 0.86)}" fill="#000"/></mask></defs><rect width="${w}" height="${h}" fill="url(#sky)"/><rect width="${w}" height="${h}" fill="url(#tone2)" opacity=".22" mask="url(#m)"/><circle cx="${ox}" cy="${oy}" r="${R}" fill="${orb}"${sky > 0.5 && !low0 ? ' mask="url(#c)"' : ""}/>${mid}</svg>`;
}
