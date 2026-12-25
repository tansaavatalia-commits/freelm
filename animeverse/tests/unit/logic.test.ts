import { describe, expect, it } from "vitest";
import { mergeIntent, parseIntent, intentSchema } from "@/server/ai/intent";
import { cosine, rank, similarity, streak, type Features } from "@/server/recommend";
import { fill, partnerFor, type Partner } from "@/server/revenue";
import { isCompleted } from "@/server/library";
import { livePosition, partyCode } from "@/server/party";
import { spamReason } from "@/server/community";
import { popularity, tidy } from "@/server/importers/wikidata";
import { clip, localPath, seasonOf, slugify } from "@/lib/text";
import { publicError, AppError } from "@/server/errors";

describe("ricerca conversazionale a regole", () => {
  it("capisce l'esempio del progetto", () => {
    const i = parseIntent("Voglio un anime simile a Solo Leveling, con combattimenti spettacolari, atmosfera dark fantasy e almeno 24 episodi.");
    expect(i.similarTo).toBe("Solo Leveling");
    expect(i.genres).toEqual(expect.arrayContaining(["azione", "dark-fantasy"]));
    expect(i.minEpisodes).toBe(24);
    expect(i.maxEpisodes).toBeNull();
  });
  it("separa ciò che si vuole da ciò che si evita", () => {
    const i = parseIntent("una commedia scolastica senza harem");
    expect(i.genres).toEqual(expect.arrayContaining(["commedia", "scolastico"]));
    expect(i.exclude).toEqual(["harem"]);
    expect(i.genres).not.toContain("harem");
  });
  it("legge decenni, durata, stato e formato", () => {
    expect(parseIntent("mecha anni 90")).toMatchObject({ genres: ["mecha"], yearFrom: 1990, yearTo: 1999 });
    expect(parseIntent("una serie breve e conclusa")).toMatchObject({ maxEpisodes: 13, status: "FINISHED", format: "TV" });
    expect(parseIntent("film romantici recenti", 2026)).toMatchObject({ format: "MOVIE", yearFrom: 2024, genres: ["romance"] });
  });
  it("non inventa filtri da una frase vuota di indizi", () => {
    expect(parseIntent("ciao")).toMatchObject({ similarTo: null, genres: [], exclude: [], minEpisodes: null, yearFrom: null, status: null });
  });
  it("i numeri dell'utente vincono sull'AI e i generi inventati spariscono", () => {
    const ai = intentSchema.parse({ genres: ["azione", "genere-inventato"], minEpisodes: 5, yearFrom: "boh", format: "PODCAST" });
    expect(ai.genres).toEqual(["azione"]);
    expect(ai.format).toBeNull();
    expect(mergeIntent(parseIntent("almeno 24 episodi"), ai)).toMatchObject({ minEpisodes: 24, genres: ["azione"] });
  });
});

describe("consigli", () => {
  const f = (id: number, genres: number[], x: Partial<Features> = {}): Features => ({ id, genres, studios: [], popularity: 10, format: "TV", ...x });
  it("mette davanti i titoli affini e spiega il perché", () => {
    const r = rank([{ ...f(1, [1, 2]), weight: 1, title: "Alfa" }], [f(1, [1, 2]), f(2, [1, 2]), f(3, [9]), f(4, [2, 9])], new Map(), 10);
    expect(r.map((x) => x.id)).toEqual([2, 4, 3]);
    expect(r[0]!.because).toBe("Alfa");
  });
  it("non ripropone ciò che è già in lista e penalizza ciò che non è piaciuto", () => {
    const r = rank([{ ...f(1, [1]), weight: 1, title: "Sì" }, { ...f(2, [5]), weight: -0.8, title: "No" }], [f(1, [1]), f(2, [5]), f(3, [1]), f(4, [1, 5])], new Map(), 10);
    expect(r.map((x) => x.id)).toEqual([3, 4]);
  });
  it("usa anche i gusti di utenti affini", () => {
    const r = rank([{ ...f(1, [1]), weight: 1, title: "A" }], [f(2, [1]), f(3, [1])], new Map([[3, 5]]), 10);
    expect(r[0]!.id).toBe(3);
  });
  it("similarità e coseno restano nei limiti", () => {
    expect(similarity(f(1, [1]), f(2, [1], { studios: [1] }), new Map())).toBeCloseTo(0.9);
    expect(similarity(f(1, []), f(2, []), new Map())).toBeCloseTo(0.05);
    expect(cosine([1, 0], [0, 1])).toBe(0);
    expect(cosine([1, 2], [1])).toBe(0);
  });
  it("la serie di giorni regge fino al giorno dopo", () => {
    expect(streak(["2026-03-02", "2026-03-01", "2026-02-28"], "2026-03-02")).toBe(3);
    expect(streak(["2026-03-01", "2026-02-28"], "2026-03-02")).toBe(2);
    expect(streak(["2026-02-27"], "2026-03-02")).toBe(0);
    expect(streak([], "2026-03-02")).toBe(0);
  });
});

describe("ricavi", () => {
  const p = (x: Partial<Partner>): Partner => ({ id: 1, name: "P", kind: "STREAMING", label: "", host: "crunchyroll.com", url_template: "", position: 0, is_active: true, ...x });
  it("riconosce il partner dal dominio vero, non da uno simile", () => {
    expect(partnerFor("https://www.crunchyroll.com/series/X", [p({})])?.name).toBe("P");
    expect(partnerFor("https://notcrunchyroll.com/x", [p({})])).toBeUndefined();
    expect(partnerFor("https://crunchyroll.com.evil.example/x", [p({})])).toBeUndefined();
    expect(partnerFor("https://crunchyroll.com/x", [p({ kind: "SHOP" })])).toBeUndefined();
  });
  it("codifica il valore dentro il link del partner", () => {
    expect(fill("https://t.example/c?u={url}", "url", "https://a.it/?x=1&y=2")).toBe("https://t.example/c?u=https%3A%2F%2Fa.it%2F%3Fx%3D1%26y%3D2");
    expect(fill("https://s.example/?k={title}&tag=me", "title", "K-On! & co")).toBe("https://s.example/?k=K-On!%20%26%20co&tag=me");
  });
});

describe("regole varie", () => {
  it("episodio completato al 92% o ai titoli di coda", () => {
    expect(isCompleted(91, 100)).toBe(false);
    expect(isCompleted(92, 100)).toBe(true);
    expect(isCompleted(80, 100, 78)).toBe(true);
    expect(isCompleted(20, 100, 10)).toBe(false); // una fine sigla assurda non conta
  });
  it("posizione della stanza", () => {
    expect(livePosition(10, true, 1000, 4000)).toBe(13);
    expect(livePosition(10, false, 1000, 4000)).toBe(10);
    expect(livePosition(10, true, 4000, 1000)).toBe(10);
    expect(partyCode()).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  });
  it("antispam", () => {
    expect(spamReason("http://a http://b www.c")).toMatch(/link/);
    expect(spamReason("a".repeat(20))).toMatch(/ripetizioni/);
    expect(spamReason("QUESTO È UN MESSAGGIO URLATO SENZA MOTIVO ALCUNO")).toMatch(/maiuscolo/);
    expect(spamReason("Episodio bellissimo, guardatelo su https://example.com")).toBeNull();
    expect(spamReason("これはとても長い日本語のコメントですがまったく問題はありませんよねそうですよね")).toBeNull();
  });
  it("la fama del manga vale solo per la serie", () => {
    expect(popularity("TV", { own: 40, source: 80 })).toBe(120);
    expect(popularity("MOVIE", { own: 9, source: 80 })).toBe(9);
    expect(popularity("TV", undefined)).toBe(0);
  });
  it("testi", () => {
    expect(tidy("Naruto (ナルト?, Naruto) è vero?")).toBe("Naruto (ナルト, Naruto) è vero?");
    expect(slugify("L'attacco dei Giganti: Città")).toBe("l-attacco-dei-giganti-citta");
    expect(clip("Una frase lunga. Un'altra frase molto più lunga.", 20).length).toBeLessThanOrEqual(21);
    expect([1, 4, 7, 10].map(seasonOf)).toEqual(["WINTER", "SPRING", "SUMMER", "FALL"]);
  });
  it("dopo l'accesso si torna solo dentro il sito", () => {
    expect(localPath("/guarda/3?x=1#c")).toBe("/guarda/3?x=1#c");
    for (const bad of ["//evil.example", "/\\evil.example", "/\t/evil.example", "https://evil.example", "javascript:x", "", undefined]) expect(localPath(bad)).toBe("/");
  });
  it("gli errori interni non escono verso l'utente", () => {
    const log = console.error; console.error = () => {};
    expect(publicError(new Error("password=segreta"))).toMatchObject({ status: 500, message: expect.not.stringContaining("segreta") });
    console.error = log;
    expect(publicError(new AppError("No", 403))).toEqual({ message: "No", status: 403 });
    expect(publicError({ code: "42501" }).status).toBe(403);
  });
});

describe("titoli importati", () => {
  it("toglie il prefisso delle pagine-elenco, non tocca gli altri", async () => {
    const { seriesTitle } = await import("@/server/importers/wikidata");
    expect(seriesTitle("episodi di Shaman King (2021)")).toBe("Shaman King (2021)");
    expect(seriesTitle("One Piece")).toBe("One Piece");
  });
});
