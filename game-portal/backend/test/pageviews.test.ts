import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/index";
import type { Env } from "../src/env";
import { classifySource, normalizePath } from "../src/pageviews";
import { today } from "../src/util";
import { createTestDb } from "./d1-shim";

describe("normalizePath", () => {
  it("accetta le rotte note e normalizza query e slash", () => {
    expect(normalizePath("/")).toBe("/");
    expect(normalizePath("/search?q=segreto")).toBe("/search");
    expect(normalizePath("/play/klondike/")).toBe("/play/klondike");
    expect(normalizePath("/c/logic")).toBe("/c/logic");
  });
  it("raggruppa il resto e rifiuta l'input non valido", () => {
    expect(normalizePath("/play/inesistente")).toBe("/(other)");
    expect(normalizePath("/c/casino")).toBe("/(other)");
    expect(normalizePath("/qualunque/cosa")).toBe("/(other)");
    expect(normalizePath("https://evil/")).toBeNull();
    expect(normalizePath(42)).toBeNull();
    expect(normalizePath(`/${"x".repeat(300)}`)).toBeNull();
  });
});

describe("classifySource", () => {
  const site = "tabluo.example";
  it("motori di ricerca, social, interno, diretto", () => {
    expect(classifySource("www.google.com", site)).toBe("search");
    expect(classifySource("www.google.co.uk", site)).toBe("search");
    expect(classifySource("duckduckgo.com", site)).toBe("search");
    expect(classifySource("old.reddit.com", site)).toBe("social");
    expect(classifySource("t.co", site)).toBe("social");
    expect(classifySource("tabluo.example", site)).toBe("internal");
    expect(classifySource("", site)).toBe("direct");
    expect(classifySource(undefined, site)).toBe("direct");
    expect(classifySource("blog.example.org", site)).toBe("other");
  });
  it("non si lascia ingannare da host simili", () => {
    expect(classifySource("google.com.evil.net", site)).toBe("other");
    expect(classifySource("notgoogle.com", site)).toBe("other");
    expect(classifySource("https://www.google.com/search?q=x", site)).toBe("other");
    expect(classifySource("yahoo.com.attacker.io", site)).toBe("other");
    expect(classifySource("www.google.it", site)).toBe("search");
    expect(classifySource("www.google.com.br", site)).toBe("search");
  });
});

describe("POST /api/v1/pv", () => {
  let env: Env;
  beforeEach(() => {
    env = { DB: createTestDb(), ADMIN_TOKEN: "t".repeat(40), AD_NETWORK: "off" };
  });
  const pv = (body: unknown) =>
    app.request("https://tabluo.example/api/v1/pv", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, env);

  it("aggrega le visite per giorno, pagina e provenienza", async () => {
    expect((await pv({ path: "/play/klondike", ref: "www.google.com" })).status).toBe(204);
    expect((await pv({ path: "/play/klondike", ref: "www.bing.com" })).status).toBe(204);
    expect((await pv({ path: "/", ref: "" })).status).toBe(204);
    expect((await pv({ path: "/search?q=privato", ref: "tabluo.example" })).status).toBe(204);
    const r = await app.request("/admin-api/stats/pageviews", { headers: { Authorization: `Bearer ${"t".repeat(40)}` } }, env);
    const { rows } = (await r.json()) as { rows: unknown[] };
    expect(rows).toEqual([
      { day: today(), path: "/", source: "direct", views: 1 },
      { day: today(), path: "/play/klondike", source: "search", views: 2 },
      { day: today(), path: "/search", source: "internal", views: 1 },
    ]);
  });
  it("rifiuta input non valido", async () => {
    expect((await pv({ path: "nope" })).status).toBe(400);
    expect((await pv({})).status).toBe(400);
  });
});
