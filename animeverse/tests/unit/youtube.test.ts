import { afterEach, describe, expect, it, vi } from "vitest";
import { youtubeId, youtubeUrl } from "@/lib/youtube";
import { oembed, sameChannel } from "@/server/youtube";
import { pickVersion, versionName } from "@/components/youtube-player";

afterEach(() => vi.unstubAllGlobals());
const v = (audio: string, subs: string[] = []) => ({ id: 1, video: "aaaaaaaaaaa", start: 0, end: null, audio: [audio], subs, channel: "C", channelUrl: null });
describe("YouTube", () => {
  it("riconosce gli indirizzi veri e rifiuta gli altri", () => {
    for (const u of ["D261aPLKOuk", "https://www.youtube.com/watch?v=D261aPLKOuk&t=3s", "https://www.youtube.com/watch?list=x&v=D261aPLKOuk", "https://youtu.be/D261aPLKOuk?si=x", "https://www.youtube-nocookie.com/embed/D261aPLKOuk"]) expect(youtubeId(u), u).toBe("D261aPLKOuk");
    for (const u of ["", "http://youtu.be/D261aPLKOuk", "https://youtube.com.evil.example/watch?v=D261aPLKOuk", "https://evil.example/?u=https://youtu.be/D261aPLKOuk", "D261aPLKOuk1", "javascript:alert(1)"]) expect(youtubeId(u), u).toBeNull();
    expect(youtubeUrl("D261aPLKOuk", 90)).toBe("https://www.youtube.com/watch?v=D261aPLKOuk&t=90s");
    expect(sameChannel("https://www.youtube.com/@Crunchyroll", "https://www.youtube.com/@crunchyroll/")).toBe(true);
  });
  it("traduce le risposte di oEmbed", async () => {
    const reply = (status: number, body: object = {}) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
    reply(200, { title: "T", author_url: "https://www.youtube.com/@x" }); expect(await oembed("aaaaaaaaaaa")).toEqual({ state: "ok", title: "T", channel: "https://www.youtube.com/@x" });
    reply(404); expect((await oembed("aaaaaaaaaaa")).state).toBe("gone");
    reply(401); expect((await oembed("aaaaaaaaaaa")).state).toBe("blocked");
  });
  it("sceglie e descrive la versione", () => {
    const vs = [v("it"), v("ja", ["it", "en"]), v("en")];
    expect([pickVersion(vs, "it", "it"), pickVersion(vs, "ja", "it"), pickVersion(vs, "en", "off"), pickVersion([v("en"), v("ja", ["en"])], "it", "it")]).toEqual([0, 1, 2, 0]);
    expect(vs.map(versionName)).toEqual(["Doppiato in italiano", "Sottotitoli in italiano", "Doppiato in inglese"]);
    expect(versionName(v("ja", ["en"]))).toBe("Giapponese, sottotitoli in inglese");
  });
});
