import type { CardDetail, CardList, Listing, SellResult, Todo } from "@lcdc/shared";
import { describe, expect, it, vi } from "vitest";
import app from "../src/index";
import { api, createCard, env, expectError, jpeg, photoForm, useCleanStorage } from "./helpers";

useCleanStorage();

type PlatformName = Listing["platform"];
const link = (platform: string) => `https://www.${platform}.example/1`;
const text = { language: "fr", title: "Évoli 133/165", description: "Carte", price_cents: 500 };

async function draft(cardId: string, platform: PlatformName): Promise<Listing> {
  const res = await api("POST", `/cards/${cardId}/listings`, { ...text, platform });
  expect(res.status).toBe(201);
  return res.json();
}
async function publish(cardId: string, platform: PlatformName): Promise<Listing> {
  const { id } = await draft(cardId, platform);
  const res = await api("PATCH", `/listings/${id}`, { status: "live", url: link(platform) });
  expect(res.status).toBe(200);
  return res.json();
}
const getCard = async (id: string): Promise<CardDetail> => (await api("GET", `/cards/${id}`)).json();
const getTodo = async (): Promise<Todo> => (await api("GET", "/todo")).json();
const sell = (id: string, platform: PlatformName = "vinted") =>
  api("POST", `/cards/${id}/sell`, { platform, price_cents: 450 });
const statuses = (card: CardDetail) =>
  Object.fromEntries(card.listings.map((l) => [l.platform, l.status]));

describe("accettazione della Fase 2", () => {
  it("venduta su una di 3 piattaforme lascia 2 ritiri; la seconda vendita è rifiutata", async () => {
    const { id } = await createCard();
    for (const p of ["vinted", "cardmarket", "delcampe"] as const) await publish(id, p);

    const res = await sell(id, "vinted");
    expect(res.status).toBe(201);
    const result: SellResult = await res.json();
    expect(result.to_remove.map((l) => [l.platform, l.url])).toEqual([
      ["cardmarket", link("cardmarket")],
      ["delcampe", link("delcampe")],
    ]);
    expect(result.sale).toMatchObject({ card_id: id, platform: "vinted", price_cents: 450 });

    const after = await getCard(id);
    expect(after.status).toBe("sold");
    expect(statuses(after)).toEqual({
      vinted: "removed",
      cardmarket: "to_remove",
      delcampe: "to_remove",
    });

    await expectError(await sell(id, "delcampe"), 409, "already_sold");
    expect(await getCard(id)).toEqual({ ...after, updated_at: after.updated_at });
  });
});

describe("vendita", () => {
  it("di 5 vendite contemporanee ne passa una sola", async () => {
    const { id } = await createCard();
    await publish(id, "vinted");
    await publish(id, "delcampe");
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) => sell(id, i % 2 ? "vinted" : "delcampe")),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
    const { n } = (await env.DB.prepare("SELECT count(*) AS n FROM sales").first<{ n: number }>())!;
    expect(n).toBe(1);
  });

  it("se un passo fallisce non cambia niente", async () => {
    const { id } = await createCard();
    await publish(id, "vinted");
    await publish(id, "delcampe");
    const before = await getCard(id);
    vi.spyOn(console, "error").mockImplementation(() => {});
    await env.DB.prepare(
      "CREATE TRIGGER guasto BEFORE UPDATE ON listings BEGIN SELECT RAISE(ABORT, 'guasto'); END",
    ).run();
    await expectError(await sell(id), 500, "internal_error");
    expect(await getCard(id)).toEqual(before);
  });

  it("vende una carta riservata, non una bozza né una inesistente", async () => {
    const { id } = await createCard();
    await expectError(await sell(id), 409, "card_is_draft");
    await expectError(await sell("LC-999999"), 404, "card_not_found");
    await api("PATCH", `/cards/${id}`, { status: "reserved" });
    const result: SellResult = await (await sell(id)).json();
    expect(result.to_remove).toEqual([]);
  });

  it("non tocca le altre carte né gli annunci mai pubblicati", async () => {
    const a = await createCard();
    const b = await createCard();
    await publish(a.id, "vinted");
    await draft(a.id, "delcampe");
    await publish(b.id, "cardmarket");
    await sell(a.id);
    expect(statuses(await getCard(a.id))).toEqual({ vinted: "removed", delcampe: "draft" });
    expect(statuses(await getCard(b.id))).toEqual({ cardmarket: "live" });
  });

  it("rifiuta input non valido", async () => {
    const { id } = await createCard();
    for (const body of [
      {},
      { platform: "ebay", price_cents: 1 },
      { platform: "vinted", price_cents: -1 },
      { platform: "vinted", price_cents: 1, sold_at: "ieri" },
      { platform: "vinted", price_cents: 1, buyer: "Mario" },
    ]) {
      await expectError(await api("POST", `/cards/${id}/sell`, body), 400, "invalid_input");
    }
  });
});

describe("annunci manuali", () => {
  it("uno per piattaforma, mai sotto il prezzo minimo", async () => {
    const { id } = await createCard({ min_price_cents: 400 });
    const path = `/cards/${id}/listings`;
    const cheap = { ...text, platform: "vinted", price_cents: 399 };
    await expectError(await api("POST", path, cheap), 409, "below_min_price");
    const listing = await draft(id, "vinted");
    expect(listing).toMatchObject({ status: "draft", url: null, price_cents: 500 });
    await expectError(await api("POST", path, { ...text, platform: "vinted" }), 409, "listing_exists");
    const patch = { price_cents: 399 };
    await expectError(await api("PATCH", `/listings/${listing.id}`, patch), 409, "below_min_price");
  });

  it("si segna pubblicato solo con il link, e la bozza diventa disponibile", async () => {
    const { id } = await createCard();
    const { id: listingId } = await draft(id, "vinted");
    const path = `/listings/${listingId}`;
    await expectError(await api("PATCH", path, { status: "live" }), 400, "url_required");
    for (const url of ["ciao", "javascript:alert(1)", "http://x.example"]) {
      await expectError(await api("PATCH", path, { status: "live", url }), 400, "invalid_input");
    }
    expect((await getCard(id)).status).toBe("draft");

    const live: Listing = await (
      await api("PATCH", path, { status: "live", url: link("vinted") })
    ).json();
    expect(live).toMatchObject({ status: "live", url: link("vinted"), removed_at: null });
    expect(live.published_at).not.toBeNull();
    expect((await getCard(id)).status).toBe("available");

    const list: CardList = await (await api("GET", "/cards")).json();
    expect(list.cards[0]!.live_platforms).toEqual(["vinted"]);
    await expectError(await api("PATCH", `/cards/${id}`, { status: "draft" }), 409, "card_is_live");
  });

  it("una carta venduta non si pubblica più", async () => {
    const { id } = await createCard();
    await publish(id, "vinted");
    const late = await draft(id, "delcampe");
    await sell(id);
    const live = { status: "live", url: link("delcampe") };
    await expectError(await api("PATCH", `/listings/${late.id}`, live), 409, "already_sold");
    const other = { ...text, platform: "cardmarket" };
    await expectError(await api("POST", `/cards/${id}/listings`, other), 409, "already_sold");
  });

  it("si ritira anche senza vendita e si può ripubblicare", async () => {
    const { id } = await createCard();
    const live = await publish(id, "vinted");
    const path = `/listings/${live.id}`;
    const removed: Listing = await (await api("POST", `${path}/removed`)).json();
    expect(removed.status).toBe("removed");
    expect(await (await api("POST", `${path}/removed`)).json()).toEqual(removed);
    const again: Listing = await (await api("PATCH", path, { status: "live" })).json();
    expect(again).toMatchObject({ status: "live", removed_at: null });

    const unpublished = await draft(id, "delcampe");
    await expectError(await api("POST", `/listings/${unpublished.id}/removed`), 409, "not_published");
    await expectError(await api("POST", "/listings/x/removed"), 404, "listing_not_found");
    await expectError(await api("PATCH", "/listings/x", { title: "x" }), 404, "listing_not_found");
  });
});

describe("scheda Oggi e spedizione", () => {
  it("mostra ritiri, spedizioni e bozze finché non sono chiusi", async () => {
    const { id } = await createCard({ name_fr: "Évoli" });
    await api("POST", `/cards/${id}/photos`, photoForm(jpeg()));
    await publish(id, "vinted");
    const other = await publish(id, "delcampe");
    const pending = await createCard();
    const unpublished = await draft(pending.id, "vinted");
    await sell(id);

    let todo = await getTodo();
    expect(todo.to_remove.map((t) => [t.listing.id, t.card.name_fr])).toEqual([[other.id, "Évoli"]]);
    expect(todo.to_remove[0]!.card.cover_url).toContain("/photos/");
    expect(todo.to_ship.map((t) => [t.card.id, t.sale.shipping_status])).toEqual([[id, "to_ship"]]);
    expect(todo.drafts.map((t) => t.listing.id)).toEqual([unpublished.id]);

    await api("POST", `/listings/${other.id}/removed`);
    const shipped = await api("PATCH", `/cards/${id}/sale`, {
      shipping_status: "shipped",
      tracking: "HR123",
    });
    expect(await shipped.json()).toMatchObject({ shipping_status: "shipped", tracking: "HR123" });
    expect((await getCard(id)).status).toBe("shipped");
    todo = await getTodo();
    expect([todo.to_remove, todo.to_ship]).toEqual([[], []]);
  });

  it("la spedizione va solo avanti", async () => {
    const { id } = await createCard();
    const path = `/cards/${id}/sale`;
    await expectError(await api("PATCH", path, { shipping_status: "shipped" }), 404, "sale_not_found");
    await publish(id, "vinted");
    await sell(id);
    await api("PATCH", path, { tracking: "HR1" });
    expect((await getCard(id)).status).toBe("sold"); // il solo tracking non è una spedizione
    await api("PATCH", path, { shipping_status: "delivered" });
    await expectError(await api("PATCH", path, { shipping_status: "shipped" }), 409, "already_delivered");
    expect((await getCard(id)).sale).toMatchObject({ shipping_status: "delivered", tracking: "HR1" });
  });

  it("chiede il token anche sulle rotte nuove", async () => {
    for (const [method, path] of [
      ["GET", "/todo"],
      ["PATCH", "/listings/x"],
      ["POST", "/listings/x/removed"],
      ["POST", "/cards/x/sell"],
      ["PATCH", "/cards/x/sale"],
      ["POST", "/cards/x/listings"],
    ] as const) {
      await expectError(await app.request(path, { method }, env), 401, "unauthorized");
    }
  });
});
