import type { CardDetail, CardList, Photo } from "@lcdc/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../src/index";
import { api, createCard, env, expectError, jpeg, photoForm, useCleanStorage } from "./helpers";

useCleanStorage();
afterEach(() => vi.useRealTimers());

const upload = async (id: string, ...files: Uint8Array<ArrayBuffer>[]): Promise<Photo[]> => {
  const res = await api("POST", `/cards/${id}/photos`, photoForm(...files));
  expect(res.status).toBe(201);
  return (await res.json<{ photos: Photo[] }>()).photos;
};
/** Come fa l'app con un tag immagine: senza header Authorization. */
const open = (url: string) => app.request(url, {}, env);
const storedKeys = async () => (await env.PHOTOS.list()).objects.map((o) => o.key).sort();

describe("accettazione della Fase 1", () => {
  it("una carta creata con 2 foto si ritrova con GET /cards/:id", async () => {
    const { id } = await createCard({ name_fr: "Dracaufeu" });
    await upload(id, jpeg(1), jpeg(2));

    const card: CardDetail = await (await api("GET", `/cards/${id}`)).json();
    expect(card.name_fr).toBe("Dracaufeu");
    expect(card.photos.map((p) => p.position)).toEqual([0, 1]);
    for (const [i, photo] of card.photos.entries()) {
      const res = await open(photo.url);
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("image/jpeg");
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(jpeg(i + 1));
    }
    expect(await storedKeys()).toEqual(card.photos.map((p) => `cards/${id}/${p.id}.jpg`).sort());
  });
});

describe("upload", () => {
  it("continua la numerazione e usa la prima foto come copertina", async () => {
    const { id } = await createCard();
    const empty: CardList = await (await api("GET", "/cards")).json();
    expect(empty.cards[0]!.cover_url).toBeNull();

    const [first] = await upload(id, jpeg());
    const [second] = await upload(id, jpeg());
    expect([first!.position, second!.position]).toEqual([0, 1]);
    const list: CardList = await (await api("GET", "/cards")).json();
    expect(list.cards[0]!.cover_url).toContain(first!.id);
  });

  it("se una foto non va bene non ne salva nessuna", async () => {
    const { id } = await createCard();
    const path = `/cards/${id}/photos`;
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const huge = new Uint8Array(10 * 1024 * 1024 + 1);
    huge.set(jpeg());

    await expectError(await api("POST", path, photoForm(jpeg(), png)), 415, "not_jpeg");
    await expectError(await api("POST", path, photoForm(new Uint8Array())), 415, "not_jpeg");
    await expectError(await api("POST", path, photoForm(huge)), 413, "photo_too_large");
    await expectError(await api("POST", path, photoForm()), 400, "invalid_form");
    await expectError(await api("POST", path, { photo: "x" }), 400, "invalid_form");
    const eleven = photoForm(...Array.from({ length: 11 }, () => jpeg()));
    await expectError(await api("POST", path, eleven), 400, "too_many_photos");
    await expectError(
      await api("POST", "/cards/LC-999999/photos", photoForm(jpeg())),
      404,
      "card_not_found",
    );
    expect(await storedKeys()).toEqual([]);
  });

  it("se il database fallisce ripulisce R2", async () => {
    const { id } = await createCard();
    vi.spyOn(console, "error").mockImplementation(() => {});
    await env.DB.prepare(
      "CREATE TRIGGER guasto BEFORE INSERT ON photos BEGIN SELECT RAISE(ABORT, 'guasto'); END",
    ).run();
    await expectError(
      await api("POST", `/cards/${id}/photos`, photoForm(jpeg())),
      500,
      "internal_error",
    );
    expect(await storedKeys()).toEqual([]);
  });
});

describe("URL firmati", () => {
  it("rifiuta firme mancanti, alterate o usate per un'altra foto", async () => {
    const { id } = await createCard();
    const [a, b] = await upload(id, jpeg(1), jpeg(2));
    const url = new URL(a!.url);
    const altered = (change: (u: URL) => void) => {
      const copy = new URL(url);
      change(copy);
      return copy.href;
    };
    for (const bad of [
      altered((u) => (u.search = "")),
      altered((u) => u.searchParams.set("sig", "0".repeat(64))),
      altered((u) => u.searchParams.set("exp", String(Number(u.searchParams.get("exp")) + 900))),
      altered((u) => (u.pathname = `/photos/${b!.id}/file`)),
    ]) {
      await expectError(await open(bad), 403, "invalid_signature");
    }
  });

  it("scade entro 30 minuti", async () => {
    const { id } = await createCard();
    const [photo] = await upload(id, jpeg());
    const now = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now + 14 * 60_000);
    expect((await open(photo!.url)).status).toBe(200);
    vi.setSystemTime(now + 31 * 60_000);
    await expectError(await open(photo!.url), 403, "invalid_signature");
  });
});

describe("eliminare", () => {
  it("toglie la foto dalla carta e da R2, lasciando le altre", async () => {
    const { id } = await createCard();
    const [a, b] = await upload(id, jpeg(1), jpeg(2));
    expect((await api("DELETE", `/photos/${a!.id}`)).status).toBe(204);

    const card: CardDetail = await (await api("GET", `/cards/${id}`)).json();
    expect(card.photos.map((p) => p.id)).toEqual([b!.id]);
    expect(await storedKeys()).toEqual([`cards/${id}/${b!.id}.jpg`]);
    await expectError(await open(a!.url), 404, "photo_not_found");
    await expectError(await api("DELETE", `/photos/${a!.id}`), 404, "photo_not_found");
  });
});
