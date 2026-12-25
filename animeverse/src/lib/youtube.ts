/** ID di un video YouTube da un indirizzo o dall'ID stesso. */
export function youtubeId(s: string): string | null {
  const t = s.trim();
  return /^[\w-]{11}$/.test(t) ? t : (t.match(/^https:\/\/(?:(?:www|m)\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/)?.[1] ?? null);
}
export const youtubeUrl = (id: string, start = 0) => `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}s` : ""}`;
/** Anteprima ufficiale del video. Passa dal nostro server: il browser del visitatore non contatta YouTube. */
export const youtubeThumb = (id: string, size: "mq" | "hq720" = "mq") => `https://i.ytimg.com/vi/${id}/${size === "mq" ? "mqdefault" : "hq720"}.jpg`;
