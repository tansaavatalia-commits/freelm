import { describe, expect, it } from "vitest";
import { parseHeadersFile, resolvePath, serveStatic, type StaticBundle } from "../src/static-serve";

const b64 = (s: string) => btoa(s);
const bundle = (notFound: "spa" | "404"): StaticBundle => ({
  files: {
    "index.html": { type: "text/html; charset=utf-8", body: b64("<h1>home</h1>") },
    "play/mines.html": { type: "text/html; charset=utf-8", body: b64("<h1>mines</h1>") },
    "mines/index.html": { type: "text/html; charset=utf-8", body: b64("<h1>gioco</h1>") },
    "assets/app-123.js": { type: "text/javascript", body: b64("console.log(1)") },
  },
  headers: { all: [["Content-Security-Policy", "default-src 'self'"]], assets: [["Cache-Control", "public, max-age=31536000, immutable"]] },
  notFound,
});

describe("resolvePath", () => {
  const files = bundle("spa").files;
  it("radice, file esatti, .html e cartelle", () => {
    expect(resolvePath(files, "/")).toBe("index.html");
    expect(resolvePath(files, "/assets/app-123.js")).toBe("assets/app-123.js");
    expect(resolvePath(files, "/play/mines")).toBe("play/mines.html");
    expect(resolvePath(files, "/mines/")).toBe("mines/index.html");
    expect(resolvePath(files, "/mines/index.html")).toBe("mines/index.html");
  });
  it("rifiuta path traversal e percorsi malformati", () => {
    expect(resolvePath(files, "/../secret")).toBeNull();
    expect(resolvePath(files, "/%2e%2e/secret")).toBeNull();
    expect(resolvePath(files, "/%E0%A4%A")).toBeNull();
  });
});

describe("serveStatic", () => {
  it("serve i file con content-type e header di sicurezza", async () => {
    const r = serveStatic(bundle("spa"), new Request("https://x/play/mines"));
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("<h1>mines</h1>");
    expect(r.headers.get("content-type")).toContain("text/html");
    expect(r.headers.get("content-security-policy")).toBe("default-src 'self'");
  });
  it("asset con hash: cache lunga; pagine: sempre riconvalidate", () => {
    expect(serveStatic(bundle("spa"), new Request("https://x/assets/app-123.js")).headers.get("cache-control")).toContain("immutable");
    expect(serveStatic(bundle("spa"), new Request("https://x/")).headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
  });
  it("SPA: rotta sconosciuta -> index.html; file sconosciuto -> 404", async () => {
    const r = serveStatic(bundle("spa"), new Request("https://x/search?q=a"));
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("<h1>home</h1>");
    expect(serveStatic(bundle("spa"), new Request("https://x/nope.js")).status).toBe(404);
  });
  it("modalità 404 (giochi): niente fallback", () => {
    expect(serveStatic(bundle("404"), new Request("https://x/qualcosa")).status).toBe(404);
  });
  it("solo GET e HEAD", async () => {
    expect(serveStatic(bundle("spa"), new Request("https://x/", { method: "POST" })).status).toBe(405);
    const head = serveStatic(bundle("spa"), new Request("https://x/", { method: "HEAD" }));
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
  });
});

describe("parseHeadersFile", () => {
  it("legge le regole /* e /assets/*", () => {
    const h = parseHeadersFile("/*\n  X-A: 1\n  Content-Security-Policy: default-src 'self'; img-src 'self' data:\n/assets/*\n  Cache-Control: immutable\n/altro\n  X-B: 2\n");
    expect(h.all).toEqual([["X-A", "1"], ["Content-Security-Policy", "default-src 'self'; img-src 'self' data:"]]);
    expect(h.assets).toEqual([["Cache-Control", "immutable"]]);
  });
});
