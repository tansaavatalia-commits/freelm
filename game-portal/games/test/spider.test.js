import { describe, expect, it } from "vitest";
import { mulberry32 } from "../sdk/random.js";
import * as sp from "../spider/logic.js";

/** @param {number} suit @param {number} rank @param {boolean} [up] */
const c = (suit, rank, up = true) => ({ suit, rank, up });
/** @returns {import("../spider/logic.js").State} */
const empty = () => ({ tableau: Array.from({ length: 10 }, () => []), stock: [], completed: [], suits: 1, moves: 0 });
const total = (/** @type {import("../spider/logic.js").State} */ s) => s.tableau.flat().length + s.stock.length + s.completed.length * 13;

describe("spider: mazzo e distribuzione", () => {
  for (const suits of /** @type {const} */ ([1, 2, 4])) {
    it(`${suits} semi: 104 carte, 8 serie complete`, () => {
      const d = sp.spiderDeck(suits);
      expect(d).toHaveLength(104);
      const bySuit = new Map();
      for (const x of d) bySuit.set(x.suit, (bySuit.get(x.suit) ?? 0) + 1);
      expect(bySuit.size).toBe(suits);
      for (const n of bySuit.values()) expect(n).toBe(104 / suits);
    });
  }
  it("54 carte nel tableau (6,6,6,6,5…), 50 nel mazzo, solo l'ultima scoperta", () => {
    const s = sp.deal(mulberry32(1), 2);
    expect(s.tableau.map((p) => p.length)).toEqual([6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
    expect(s.stock).toHaveLength(50);
    expect(s.tableau.every((p) => p.every((x, i) => x.up === (i === p.length - 1)))).toBe(true);
  });
});

describe("spider: mosse", () => {
  it("sposta solo sequenze dello stesso seme su una carta di valore +1", () => {
    const s = empty();
    s.tableau[0] = [c(0, 9, false), c(0, 8), c(0, 7)];
    s.tableau[1] = [c(1, 9)];
    expect(sp.move(s, 0, 1, 1)).toBe(true); // 8♠7♠ su 9♥: semi diversi ammessi come base
    expect(s.tableau[1]?.map((x) => x.rank)).toEqual([9, 8, 7]);
    expect(s.tableau[0]?.[0]?.up).toBe(true); // carta scoperta
  });
  it("rifiuta sequenze miste, carte coperte, valori sbagliati e stessa colonna", () => {
    const s = empty();
    s.tableau[0] = [c(0, 8), c(1, 7)];
    s.tableau[1] = [c(0, 9, false)];
    s.tableau[2] = [c(0, 5)];
    expect(sp.pick(s, 0, 0)).toEqual([]); // semi misti non si spostano insieme
    expect(sp.move(s, 0, 1, 1)).toBe(false); // 7 su 9: valore sbagliato
    expect(sp.move(s, 0, 1, 2)).toBe(false); // 7 su 5
    expect(sp.move(s, 0, 1, 0)).toBe(false);
  });
  it("su colonna vuota va qualsiasi sequenza valida", () => {
    const s = empty();
    s.tableau[0] = [c(0, 4), c(0, 3)];
    expect(sp.move(s, 0, 0, 5)).toBe(true);
    expect(s.tableau[5]).toHaveLength(2);
  });
  it("una scala K→A dello stesso seme va in fondazione e scopre la carta sotto", () => {
    const s = empty();
    s.tableau[0] = [c(1, 5, false), ...Array.from({ length: 12 }, (_, i) => c(0, 13 - i))]; // K..2
    s.tableau[1] = [c(0, 1)];
    expect(sp.move(s, 1, 0, 0)).toBe(true);
    expect(s.completed).toEqual([0]);
    expect(s.tableau[0]).toEqual([c(1, 5, true)]);
  });
  it("runStart trova l'inizio della sequenza spostabile", () => {
    const s = empty();
    s.tableau[0] = [c(0, 10, false), c(1, 9), c(0, 8), c(0, 7), c(0, 6)];
    expect(sp.runStart(s, 0)).toBe(2);
  });
});

describe("spider: mazzo di riserva", () => {
  it("distribuisce 10 carte scoperte, ma non con colonne vuote", () => {
    const s = sp.deal(mulberry32(3), 1);
    expect(sp.dealBlocker(s)).toBeNull();
    expect(sp.dealRow(s)).toBe(true);
    expect(s.stock).toHaveLength(40);
    expect(s.tableau.every((p) => p[p.length - 1]?.up)).toBe(true);
    s.tableau[3] = [];
    expect(sp.dealBlocker(s)).toMatch(/empty column/);
    expect(sp.dealRow(s)).toBe(false);
  });
  it("partita casuale lunga: le carte non si perdono e le fondazioni sono scale complete", () => {
    const s = sp.deal(mulberry32(11), 1);
    const rng = mulberry32(5);
    for (let i = 0; i < 4000; i++) {
      if (rng() < 0.05) sp.dealRow(s);
      const from = Math.floor(rng() * 10);
      const to = Math.floor(rng() * 10);
      sp.move(s, from, sp.runStart(s, from), to);
      expect(total(s)).toBe(104);
    }
    expect(s.completed.every((suit) => suit === 0)).toBe(true);
  });
});
