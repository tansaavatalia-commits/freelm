import { describe, expect, it } from "vitest";
import { mergeIntent, parseIntent, intentSchema } from "@/server/ai/intent";
import { cosine, rank, similarity, streak, type Features } from "@/server/recommend";
import { isCompleted } from "@/server/library";
import { livePosition, partyCode } from "@/server/party";
import { spamReason } from "@/server/community";
import { popularity, tidy } from "@/server/importers/wikidata";
import { clip, localPath, seasonOf, slugify } from "@/lib/text";
import { makeTr } from "@/i18n/core";
import enClient from "@/i18n/en-client.json";
import enServer from "@/i18n/en.json";
import { readable } from "@/server/importers/english";
import { adSpot, blocks, GUIDES, slugsIn, spans, TOPICS, words } from "@/content/guides";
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

describe("due lingue", () => {
  const en = makeTr("en", { "Salvato.": "Saved.", "{0} episodi": "{0} episodes", "{0}: è uscito l'episodio {1}": "{0}: episode {1} is out", "Hai raggiunto il limite di {0} liste{1}.": "You've reached the limit of {0} lists{1}." }), it_ = makeTr("it", {});
  it("traduce i testi, riempie i valori e lascia intatto ciò che non conosce", () => {
    expect(en("Salvato.")).toBe("Saved."); expect(en("{0} episodi", 12)).toBe("12 episodes"); expect(en("Naruto")).toBe("Naruto");
    expect(it_("{0} episodi", 12)).toBe("12 episodi"); expect(en.lang).toBe("en");
  });
  it("riconosce anche i messaggi già composti, con caratteri speciali nei titoli", () => {
    expect(en("Re:Zero (TV): è uscito l'episodio 3")).toBe("Re:Zero (TV): episode 3 is out");
    expect(en("Hai raggiunto il limite di 5 liste.")).toBe("You've reached the limit of 5 lists.");
  });
  it("ogni traduzione usa gli stessi valori dell'originale", () => {
    const holes = (x: string) => [...new Set(x.match(/\{\d\}/g))].sort().join();
    for (const [k, v] of Object.entries<string>({ ...enClient, ...enServer })) { expect(v.trim(), k).not.toBe(""); expect(holes(v), k).toBe(holes(k)); }
  });
  it("le trame inglesi restano leggibili", () => {
    expect(readable("Gachiakuta ( gah-chee-AHK-tah) (Japanese: ガチアクタ; rgh. 'Legit Trash') is a manga (2022) by Kei Urana.")).toBe("Gachiakuta is a manga (2022) by Kei Urana.");
    expect(readable("My Dress-Up Darling (Japanese: その着せ替え人形（ビスク・ドール）は恋をする, Hepburn: Sono (x) Koi) is good.")).toBe("My Dress-Up Darling is good.");
  });
  it("capisce le richieste in inglese", () => {
    const i = parseIntent("An anime like Solo Leveling, with great fights and at least 24 episodes");
    expect(i).toMatchObject({ similarTo: "Solo Leveling", genres: ["azione"], minEpisodes: 24 });
    expect(parseIntent("a funny school show without harem from the 90s")).toMatchObject({ genres: expect.arrayContaining(["commedia", "scolastico"]), exclude: ["harem"], yearFrom: 1990, yearTo: 1999 });
    expect(parseIntent("I would like a short scary movie I can watch now")).toMatchObject({ similarTo: null, genres: ["horror"], format: "MOVIE", watchable: true });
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

describe("guide", () => {
  it("hanno indirizzi unici, testi veri e descrizioni adatte a Google", () => {
    expect(new Set(GUIDES.map((g) => g.slug)).size).toBe(GUIDES.length);
    for (const g of GUIDES) {
      expect(g.slug).toMatch(/^[a-z0-9-]+$/); expect(TOPICS).toContain(g.topic); expect(words(g), g.slug).toBeGreaterThan(300);
      expect(g.description.length, g.slug).toBeLessThan(175); expect(blocks(g.body).filter((b) => b.kind === "h2").length, g.slug).toBeGreaterThan(2);
    }
  });
  it("i collegamenti interni portano a pagine che esistono e i titoli citati sono nell'elenco dei video", async () => {
    const pages = ["/legale/fonti", "/guarda?vista=intere", "/catalogo", "/ai"], m = (await import("../../db/official-videos.json")).default;
    for (const g of GUIDES) for (const b of blocks(g.body)) for (const t of "text" in b ? [b.text] : "items" in b ? b.items : []) for (const s of spans(t)) {
      expect(s.text, g.slug).not.toMatch(/\*\*|\]\(|^@/);
      if (s.href) expect(pages.includes(s.href) || GUIDES.some((x) => `/guides/${x.slug}` === s.href), `${g.slug}: ${s.href}`).toBe(true);
    }
    expect(Object.keys(m.titles).length).toBeGreaterThan(200);
    expect(GUIDES.flatMap(slugsIn).length).toBeGreaterThan(60);
  });
  it("l'annuncio non tocca mai le schede da guardare", () => {
    for (const g of GUIDES) { const b = blocks(g.body), i = adSpot(b); expect(i, g.slug).toBeGreaterThan(2); expect([b[i - 1]!.kind, b[i]?.kind], g.slug).not.toContain("watch"); }
  });
  it("il testo semplice diventa blocchi", () => {
    expect(blocks("## A\n\nuno\ndue\n\n- x\n- y\n\n1. z\n\n@a-b c")).toEqual([{ kind: "h2", text: "A" }, { kind: "p", text: "uno due" }, { kind: "ul", items: ["x", "y"] }, { kind: "ol", items: ["z"] }, { kind: "watch", slugs: ["a-b", "c"] }]);
    expect(spans("un **b** e *c* [d](/e)")).toEqual([{ text: "un " }, { text: "b", bold: true }, { text: " e " }, { text: "c", em: true }, { text: " " }, { text: "d", href: "/e" }]);
  });
});
