import type { CardDetail, CardList } from "@lcdc/shared";
import { describe, expect, it } from "vitest";
import app from "../src/index";
import { api, createCard, env, expectError, useCleanStorage } from "./helpers";

useCleanStorage();

const search = async (query: string) => {
  const res = await api("GET", `/cards?${query}`);
  expect(res.status).toBe(200);
  const list: CardList = await res.json();
  return { ids: list.cards.map((c) => c.id).sort(), total: list.total };
};

describe("token di accesso", () => {
  it.each([undefined, "Bearer sbagliato", "Bearer ", `Basic ${"x".repeat(40)}`])(
    "rifiuta %s su ogni rotta",
    async (authorization) => {
      const headers: Record<string, string> = authorization ? { Authorization: authorization } : {};
      for (const [method, path] of [
        ["GET", "/cards"],
        ["POST", "/cards"],
        ["GET", "/cards/LC-000001"],
        ["PATCH", "/cards/LC-000001"],
        ["POST", "/cards/LC-000001/photos"],
        ["DELETE", "/photos/x"],
      ] as const) {
        const res = await app.request(path, { method, headers }, env);
        await expectError(res, 401, "unauthorized");
      }
    },
  );

  it("blocca tutto se il secret manca o è troppo corto", async () => {
    for (const API_TOKEN of [undefined as unknown as string, "", "corto"]) {
      await expectError(
        await api("GET", "/cards", undefined, { ...env, API_TOKEN }),
        500,
        "misconfigured",
      );
    }
  });
});

describe("creare e leggere", () => {
  it("crea una bozza con id progressivo e la restituisce completa", async () => {
    const first = await createCard({
      name_fr: "Évoli",
      name_en: "Eevee",
      number: "133/165",
      min_price_cents: 250,
      notes: "  ",
    });
    expect(first).toMatchObject({
      id: "LC-000001",
      name_fr: "Évoli",
      status: "draft",
      game: "pokemon",
      min_price_cents: 250,
      notes: null,
      photos: [],
      listings: [],
      sale: null,
    });
    expect((await createCard()).id).toBe("LC-000002");

    const res = await api("GET", "/cards/LC-000001");
    expect(await res.json()).toEqual(first);
  });

  it("dà id diversi a creazioni contemporanee", async () => {
    const cards = await Promise.all(Array.from({ length: 10 }, () => createCard()));
    expect(new Set(cards.map((c) => c.id)).size).toBe(10);
  });

  it("rifiuta input non valido", async () => {
    const valid = { language: "fr", condition: "mint" };
    for (const body of [
      {},
      { ...valid, condition: "perfetta" },
      { ...valid, language: "Francese" },
      { ...valid, min_price_cents: 2.5 },
      { ...valid, min_price_cents: -1 },
      { ...valid, status: "available" },
      { ...valid, prezzo: 100 },
      { ...valid, "id) VALUES ('x') --": "x" },
    ]) {
      await expectError(await api("POST", "/cards", body), 400, "invalid_input");
    }
    const headers = { Authorization: `Bearer ${env.API_TOKEN}` };
    const res = await app.request("/cards", { method: "POST", headers, body: "{" }, env);
    await expectError(res, 400, "invalid_json");
  });

  it("risponde 404 nel formato di errore comune", async () => {
    await expectError(await api("GET", "/cards/LC-999999"), 404, "card_not_found");
    await expectError(await api("GET", "/niente"), 404, "not_found");
  });
});

describe("modificare", () => {
  it("cambia solo i campi inviati", async () => {
    const card = await createCard({ name_fr: "Pikachu", defects: "angolo piegato" });
    const res = await api("PATCH", `/cards/${card.id}`, { status: "available", defects: null });
    expect(res.status).toBe(200);
    const updated: CardDetail = await res.json();
    expect(updated).toEqual({
      ...card,
      status: "available",
      defects: null,
      updated_at: updated.updated_at,
    });
    expect(updated.updated_at >= card.updated_at).toBe(true);
  });

  it("non permette di segnare venduta a mano, né patch vuote o campi ignoti", async () => {
    const { id } = await createCard();
    for (const body of [{ status: "sold" }, { status: "shipped" }, {}, { id: "LC-000009" }]) {
      await expectError(await api("PATCH", `/cards/${id}`, body), 400, "invalid_input");
    }
    await expectError(await api("PATCH", "/cards/LC-999999", { notes: "x" }), 404, "card_not_found");
  });

  it("non rimette in vendita una carta venduta, ma lascia modificare le note", async () => {
    const { id } = await createCard();
    for (const status of ["sold", "shipped"]) {
      await env.DB.prepare("UPDATE cards SET status = ? WHERE id = ?").bind(status, id).run();
      await expectError(await api("PATCH", `/cards/${id}`, { status: "available" }), 409, "already_sold");
      const res = await api("PATCH", `/cards/${id}`, { notes: "spedire lunedì" });
      expect(await res.json()).toMatchObject({ status, notes: "spedire lunedì" });
    }
  });
});

describe("elenco e ricerca", () => {
  it("cerca su nome, set e numero senza badare a maiuscole e accenti", async () => {
    const evoli = (await createCard({ name_fr: "Évoli", name_en: "Eevee", number: "133/165" })).id;
    const zard = (await createCard({ name_original: "リザードン", set_code: "SV2a", number: "6" })).id;
    const pct = (await createCard({ name_fr: "100% Énergie", set_name: "Écarlate et Violet" })).id;

    for (const q of ["evoli", "ÉVOLI", "e\u0301voli", "eevee", "133/", "voli 133"]) {
      expect((await search(`q=${encodeURIComponent(q)}`)).ids, q).toEqual([evoli]);
    }
    for (const q of ["リザードン", "sv2A"]) {
      expect((await search(`q=${encodeURIComponent(q)}`)).ids, q).toEqual([zard]);
    }
    expect((await search("q=ecarlate")).ids).toEqual([pct]);
    expect((await search("q=%25")).ids).toEqual([pct]); // % è testo, non un jolly
    expect((await search("q=evoli+sv2a")).ids).toEqual([]);
    expect((await search("status=&q=")).ids).toEqual([evoli, zard, pct]);
  });

  it("filtra per stato, e insieme alla ricerca", async () => {
    const a = (await createCard({ name_fr: "Mew" })).id;
    await createCard({ name_fr: "Mew" });
    await api("PATCH", `/cards/${a}`, { status: "available" });
    expect((await search("status=available&q=mew")).ids).toEqual([a]);
    expect((await search("status=sold")).ids).toEqual([]);
    await expectError(await api("GET", "/cards?status=boh"), 400, "invalid_input");
  });

  it("pagina e dice il totale", async () => {
    for (let i = 0; i < 3; i++) await createCard();
    const page = await search("limit=2");
    expect(page).toEqual({ ids: ["LC-000002", "LC-000003"], total: 3 });
    expect(await search("limit=2&offset=2")).toEqual({ ids: ["LC-000001"], total: 3 });
  });
});
