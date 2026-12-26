// Prepara i video dimostrativi: scarica gli open movie Blender (CC BY), genera il segnale di prova e li converte in HLS.
// Richiede ffmpeg e unzip. npm run media:demo -- [--only=test|open]
import { spawn } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import type { ReadableStream } from "node:stream/web";
import { withSystem, pool } from "@/server/db";
import { env } from "@/server/env";

const { values } = parseArgs({ options: { only: { type: "string" } } });
const MEDIA = path.resolve(env().DATA_DIR, "media"), SRC = path.resolve(env().DATA_DIR, "source");
const run = (cmd: string, args: string[]) => new Promise<string>((ok, ko) => {
  const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] }); let out = "", err = "";
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err = (err + d).slice(-1500)));
  p.on("error", ko); p.on("close", (c) => (c ? ko(new Error(`${cmd} ${c}: ${err}`)) : ok(out)));
});
type Audio = { lang: string; name: string };
/** HLS con 3 qualità, tracce audio separate e sottotitoli WebVTT. Scrive in una cartella temporanea e la rinomina alla fine. */
async function hls(asset: string, input: string[], video: string, audio: Audio[], subs: { lang: string; name: string; vtt: string }[] = []) {
  const out = path.join(MEDIA, asset), tmp = `${out}.tmp`;
  if (existsSync(path.join(out, "master.m3u8"))) return out;
  await rm(tmp, { recursive: true, force: true }); await mkdir(tmp, { recursive: true });
  const q = [[360, 700], [540, 1600], [720, 3000]] as const;
  const filter = `[0:v]${video}split=3[a][b][c];` + q.map(([h], i) => `[${"abc"[i]}]scale=-2:${h},format=yuv420p[v${i}]`).join(";");
  await run("ffmpeg", ["-y", "-loglevel", "error", ...input, "-filter_complex", filter,
    ...q.flatMap(([, k], i) => ["-map", `[v${i}]`, `-c:v:${i}`, "libx264", `-b:v:${i}`, `${k}k`, `-maxrate:v:${i}`, `${k * 1.2}k`, `-bufsize:v:${i}`, `${k * 2}k`]),
    "-preset", "veryfast", "-force_key_frames", "expr:gte(t,n_forced*4)", "-sc_threshold", "0",
    ...audio.flatMap((_, i) => ["-map", audio.length > 1 ? `${i + 1}:a` : "0:a:0"]), "-c:a", "aac", "-b:a", "128k", "-ac", "2",
    "-f", "hls", "-hls_time", "4", "-hls_playlist_type", "vod", "-hls_flags", "independent_segments", "-hls_segment_filename", path.join(tmp, "s%v_%04d.ts"), "-master_pl_name", "master.m3u8",
    "-var_stream_map", [...q.map((_, i) => `v:${i},agroup:aud`), ...audio.map((a, i) => `a:${i},agroup:aud,language:${a.lang},name:audio_${a.lang}${i ? "" : ",default:yes"}`)].join(" "), path.join(tmp, "p%v.m3u8")]);
  const dur = Number(await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(tmp, "p0.m3u8")]));
  let master = await readFile(path.join(tmp, "master.m3u8"), "utf8");
  for (const a of audio) master = master.replace(new RegExp(`NAME="[^"]*"(?=[^\\n]*LANGUAGE="${a.lang}")`), `NAME="${a.name}"`);
  for (const s of subs) {
    await writeFile(path.join(tmp, `sub_${s.lang}.vtt`), s.vtt);
    await writeFile(path.join(tmp, `sub_${s.lang}.m3u8`), `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:${Math.ceil(dur)}\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXTINF:${dur.toFixed(3)},\nsub_${s.lang}.vtt\n#EXT-X-ENDLIST\n`);
  }
  if (subs.length) master = master.replace(/(#EXT-X-STREAM-INF:[^\n]*)/g, '$1,SUBTITLES="subs"').replace("#EXT-X-VERSION:", `${subs.map((s) => `#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="${s.name}",LANGUAGE="${s.lang}",DEFAULT=NO,AUTOSELECT=YES,URI="sub_${s.lang}.m3u8"`).join("\n")}\n#EXT-X-VERSION:`);
  await writeFile(path.join(tmp, "master.m3u8"), master);
  await rm(out, { recursive: true, force: true }); await rename(tmp, out);
  return out;
}
async function attach(slug: string, number: number, asset: string, licenseName: string) {
  const dur = Math.round(Number(await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(MEDIA, asset, "p0.m3u8")])));
  await withSystem(async (tx) => {
    const e = await tx.one<{ id: number }>("select e.id from episodes e join anime a on a.id=e.anime_id where a.slug=$1 and e.number=$2", [slug, number]);
    const l = await tx.one<{ id: number }>("select id from licenses where name=$1", [licenseName]);
    if (!e || !l) throw new Error("Esegui prima: npm run db:seed");
    await tx.run("update episodes set duration_sec=$2 where id=$1", [e.id, dur]);
    await tx.run("insert into video_sources (episode_id,license_id,provider,ref) values ($1,$2,'LOCAL_HLS',$3) on conflict do nothing", [e.id, l.id, asset]);
  });
  console.log(`✓ ${slug} ep. ${number} (${dur}s)`);
}
async function test(n: number) {
  const t = (s: number) => new Date(s * 1000).toISOString().slice(11, 23);
  const cues = (f: (i: number) => string) => "WEBVTT\n\n" + Array.from({ length: 18 }, (_, i) => `${t(i * 5)} --> ${t(i * 5 + 4.5)}\n${f(i + 1)}\n`).join("\n");
  const [c0, c1, hz] = [["0x0B3B46", "0xFF5A6E", 220], ["0x1B2A5C", "0x7BE0C8", 262], ["0x3B1746", "0xF5C86B", 330]][n - 1]!;
  const sine = (f: number) => ["-f", "lavfi", "-i", `sine=frequency=${f}:duration=90,volume=0.15`];
  await hls(`prova-tecnica-${n}`, ["-f", "lavfi", "-i", `gradients=s=1280x720:c0=${c0}:c1=${c1}:n=2:speed=0.02:d=90:r=24`, ...sine(Number(hz)), ...sine(Number(hz) * 1.5)],
    `drawtext=text='PROVA TECNICA ${n}':fontcolor=white:fontsize=64:x=80:y=80,drawtext=text='%{pts\\:hms}':fontcolor=white:fontsize=120:x=80:y=h-200,`,
    [{ lang: "ja", name: "Giapponese" }, { lang: "it", name: "Italiano" }], [{ lang: "it", name: "Italiano", vtt: cues((i) => `Sottotitolo di prova numero ${i}`) }, { lang: "en", name: "English", vtt: cues((i) => `Test subtitle number ${i}`) }]);
  await attach("prova-tecnica", n, `prova-tecnica-${n}`, "Contenuti originali ANIMENITROX");
}
async function open(n: number, asset: string, url: string, lic: string) {
  const file = path.join(SRC, path.basename(url));
  if (!existsSync(file) && !existsSync(path.join(MEDIA, asset))) {
    await mkdir(SRC, { recursive: true });
    const r = await fetch(url); if (!r.ok || !r.body) throw new Error(`${url}: HTTP ${r.status}`);
    await pipeline(Readable.fromWeb(r.body as ReadableStream), createWriteStream(`${file}.part`)); await rename(`${file}.part`, file);
  }
  let input = file;
  if (file.endsWith(".zip") && !existsSync(path.join(MEDIA, asset))) { // archivio con un solo video: estratto in una cartella dedicata
    const dir = path.join(SRC, asset);
    await mkdir(dir, { recursive: true });
    await run("unzip", ["-o", "-j", "-q", file, "-d", dir]);
    const video = (await readdir(dir)).find((f) => /\.(mov|mp4|avi|mkv)$/i.test(f));
    if (!video) throw new Error(`${path.basename(file)}: nessun video`);
    input = path.join(dir, video);
  }
  await hls(asset, ["-i", input], "", [{ lang: "en", name: "Inglese" }]);
  await attach("cinema-aperto-blender", n, asset, lic);
}
const B = "https://download.blender.org";
const done = await Promise.allSettled([
  ...(values.only === "open" ? [] : [1, 2, 3].map(test)),
  ...(values.only === "test" ? [] : [
    open(1, "elephants-dream", `${B}/ED/elephantsdream-720-h264-st-aac.mov`, "Elephants Dream (CC BY)"),
    open(2, "big-buck-bunny", `${B}/peach/bigbuckbunny_movies/big_buck_bunny_480p_h264.mov.zip`, "Big Buck Bunny (CC BY)"),
    open(3, "sintel-trailer", `${B}/durian/trailer/sintel_trailer-720p.mp4`, "Sintel (trailer) (CC BY)"),
  ]),
]);
await pool().end();
for (const d of done) if (d.status === "rejected") { console.error("✗", (d.reason as Error).message); process.exitCode = 1; }
