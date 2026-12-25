import type { Metadata } from "next";
import Link from "next/link";
import { getViewer } from "@/server/auth";
import { joinParty, partyEpisode, partyState } from "@/server/party";
import { getPlaybackEpisode, resolvePlayback } from "@/server/playback";
import { clientCountry, rateLimit } from "@/server/request";
import { publicError } from "@/server/errors";
import { PartyRoom } from "@/components/party-room";
import { artUrl, Empty } from "@/components/ui";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "Visione di gruppo", robots: { index: false } };
const Stop = ({ title, children }: { title: string; children?: React.ReactNode }) => <div className="wrap py-16"><Empty title={title}>{children}</Empty></div>;
export default async function PartyPage({ params }: PageProps<"/party/[code]">) {
  const { code } = await params, v = await getViewer();
  if (!v) { const e = /^[a-z0-9]{8}$/i.test(code) ? await partyEpisode(code) : null; return <Stop title={e ? `Ti hanno invitato a guardare ${e.title}, episodio ${e.number}` : "Visione di gruppo"}><Link className="btn btn-koi mt-3" href={`/accedi?next=/party/${encodeURIComponent(code)}`}>Accedi per entrare</Link></Stop>; }
  let room: { id: string; episodeId: number };
  try { await rateLimit(`join:${v.id}`, 20, 300); room = await joinParty(v, code); } catch (e) { return <Stop title={publicError(e).message}><Link className="link" href="/catalogo?guardabili=1">Scegli un video</Link> e apri una nuova stanza.</Stop>; }
  // ogni partecipante passa dagli stessi controlli di licenza di chi guarda da solo
  const [play, e, state] = await Promise.all([resolvePlayback(v, room.episodeId, await clientCountry()), getPlaybackEpisode(room.episodeId), partyState(v, room.id)]);
  if (!play.ok || !e || play.kind === "youtube" || !play.partyAllowed) return <Stop title="Non puoi vedere questo video">{!play.ok && (play.reason === "PREMIUM" || play.reason === "LOGIN") ? <>Serve <Link className="link" href="/premium">Premium</Link>: ogni partecipante ha bisogno del proprio accesso.</> : "La licenza non lo consente nel tuo caso."}</Stop>;
  return <PartyRoom initial={state} me={v.id} link={`${env().APP_URL}/party/${state.code}`} player={{ episodeId: e.id, src: play.url, kind: play.kind, title: e.anime_title, subtitle: `Episodio ${e.number}${e.title ? `: ${e.title}` : ""}`, art: artUrl(e.slug, e.genres, "banner"), startAt: 0, signedIn: true, prefs: { audio: v.prefs.audio, subtitles: v.prefs.subtitles, autoplay: false, autoSkip: false }, intro: e.intro_start !== null && e.intro_end !== null ? [e.intro_start, e.intro_end] : null, outro: null, prevHref: null, nextHref: null }} />;
}
