import { createVerify, generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword, safeEqual } from "@/server/crypto";
import { checkMediaToken, isAllowedHost, mediaFile, mediaToken, sourceUrl } from "@/server/playback";
import { assertSameOrigin } from "@/server/request";
import { resetEnv } from "@/server/env";
import { artSvg } from "@/lib/art";

const svg = (slug: string) => artSvg(slug, ["Fantasy"], "poster");

describe("password e token", () => {
  it("hash con sale e verifica", async () => {
    const [a, b] = await Promise.all([hashPassword("prova-1234"), hashPassword("prova-1234")]);
    expect(a).not.toBe(b);
    expect(a).not.toContain("prova");
    expect(await verifyPassword("prova-1234", a)).toBe(true);
    expect(await verifyPassword("prova-1235", a)).toBe(false);
    expect(await verifyPassword("x", "formato-ignoto")).toBe(false);
  });
  it("confronto a tempo costante", () => { expect(safeEqual("a", "a")).toBe(true); expect(safeEqual("a", "ab")).toBe(false); });
});

describe("video firmati", () => {
  const exp = Math.floor(Date.now() / 1000) + 60;
  it("il token vale solo per quel video e fino alla scadenza", () => {
    const t = mediaToken("film-a", exp);
    expect(checkMediaToken(t, "film-a")).toBe(true);
    expect(checkMediaToken(t, "film-b")).toBe(false);
    expect(checkMediaToken(t, "film-a", exp + 1)).toBe(false);
    expect(checkMediaToken(t.replace(String(exp), String(exp + 9999)), "film-a")).toBe(false);
    expect(checkMediaToken("", "film-a")).toBe(false);
  });
  it("nessuna uscita dalla cartella dei video", () => {
    expect(mediaFile("film-a", ["master.m3u8"])?.type).toBe("application/vnd.apple.mpegurl");
    for (const bad of [["..", "x.ts"], ["a..ts"], [".env"], ["x.sh"], ["%2e%2e", "x.ts"], []]) expect(mediaFile("film-a", bad)).toBeNull();
  });
  it("solo host autorizzati e solo https", () => {
    expect(isAllowedHost("https://media.example.com/a.m3u8")).toBe(true);
    for (const u of ["http://media.example.com/a", "https://evil.example/a", "https://media.example.com.evil.example/a", "javascript:alert(1)", "x"]) expect(isAllowedHost(u)).toBe(false);
    expect(sourceUrl("HLS", "https://evil.example/a.m3u8", 10)).toBeNull();
    expect(sourceUrl("LOCAL_HLS", "../segreto", 10)).toBeNull();
    expect(sourceUrl("SCONOSCIUTO", "x", 10)).toBeNull();
  });
  describe("Mux e Cloudflare Stream", () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const verify = (jwt: string) => { const [h, p, s] = jwt.split("."); return { ok: createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, s!, "base64url"), claims: JSON.parse(Buffer.from(p!, "base64url").toString()) }; };
    afterEach(() => { for (const k of Object.keys(process.env)) if (/^(MUX|CF_STREAM)/.test(k)) delete process.env[k]; resetEnv(); });
    it("senza chiavi la sorgente non parte", () => { expect(sourceUrl("MUX", "abc", 10)).toBeNull(); expect(sourceUrl("CLOUDFLARE", "abc", 10)).toBeNull(); });
    it("firma valida, scadenza limitata", () => {
      Object.assign(process.env, { MUX_SIGNING_KEY_ID: "k1", MUX_SIGNING_PRIVATE_KEY: Buffer.from(pem).toString("base64"), CF_STREAM_CUSTOMER_CODE: "cod", CF_STREAM_KEY_ID: "k2", CF_STREAM_PRIVATE_KEY: pem }); resetEnv();
      const mux = verify(new URL(sourceUrl("MUX", "play1", 1500, 1000)!).searchParams.get("token")!);
      expect(mux).toEqual({ ok: true, claims: { sub: "play1", aud: "v", exp: 1000 + 14400, kid: "k1" } });
      const cf = verify(sourceUrl("CLOUDFLARE", "vid1", 1500, 1000)!.split("/")[3]!);
      expect(cf.ok).toBe(true); expect(cf.claims.sub).toBe("vid1");
    });
  });
});

describe("origine delle richieste", () => {
  const req = (h: Record<string, string>) => new Request("http://localhost:3000/api/x", { method: "POST", headers: h });
  it("accetta solo il nostro sito", () => {
    expect(() => assertSameOrigin(req({ origin: "http://localhost:3000" }))).not.toThrow();
    expect(() => assertSameOrigin(req({ origin: "https://evil.example" }))).toThrow();
    expect(() => assertSameOrigin(req({}))).toThrow();
    expect(() => assertSameOrigin(req({ origin: "null" }))).toThrow();
  });
});

describe("illustrazioni generate", () => {
  it("stesso titolo stessa immagine, nessun testo esterno nel file", () => {
    expect(svg("one-piece")).toBe(svg("one-piece"));
    expect(svg("one-piece")).not.toBe(svg("naruto"));
    expect(svg('"><script>alert(1)</script>')).not.toContain("<script");
  });
});
