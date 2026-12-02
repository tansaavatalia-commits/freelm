import { describe, expect, it } from "vitest";
import { label } from "../sdk/cards.js";
import { mulberry32 } from "../sdk/random.js";
import * as f from "../freecell/logic.js";

/** @param {number} suit @param {number} rank */
const c = (suit, rank) => ({ suit, rank, up: true });
/** @returns {import("../freecell/logic.js").State} */
const empty = () => ({ cells: [null, null, null, null], foundations: [[], [], [], []], tableau: Array.from({ length: 8 }, () => []), moves: 0 });
const total = (/** @type {import("../freecell/logic.js").State} */ s) =>
  s.cells.filter(Boolean).length + s.foundations.flat().length + s.tableau.flat().length;

describe("freecell: distribuzione", () => {
  it("52 carte uniche scoperte: 4 colonne da 7 e 4 da 6", () => {
    const s = f.deal(mulberry32(1));
    expect(s.tableau.map((col) => col.length)).toEqual([7, 7, 7, 7, 6, 6, 6, 6]);
    expect(new Set(s.tableau.flat().map(label)).size).toBe(52);
    expect(s.tableau.flat().every((x) => x.up)).toBe(true);
  });
});

describe("freecell: regole", () => {
  it("celle libere: una carta per cella", () => {
    const s = empty();
    s.tableau[0] = [c(0, 5), c(1, 4)];
    expect(f.move(s, { type: "tableau", index: 0 }, { type: "cell", index: 0 })).toBe(true);
    expect(s.cells[0]).toEqual(c(1, 4));
    expect(f.move(s, { type: "tableau", index: 0 }, { type: "cell", index: 0 })).toBe(false); // occupata
    expect(f.move(s, { type: "cell", index: 0 }, { type: "tableau", index: 1 })).toBe(true); // su colonna vuota
  });
  it("le carte in fondazione non si riprendono", () => {
    const s = empty();
    s.foundations[0] = [c(0, 1)];
    expect(f.move(s, { type: "foundation", index: 0 }, { type: "tableau", index: 0 })).toBe(false);
  });
  it("limite delle sequenze: (celle libere + 1) × 2^(colonne vuote)", () => {
    const s = empty();
    s.tableau = [[c(0, 9), c(1, 8), c(0, 7), c(1, 6)], [c(2, 10)], [c(3, 1)], [c(3, 2)], [c(3, 3)], [c(3, 4)], [c(3, 5)], [c(3, 6)]];
    s.cells = [c(2, 1), c(2, 2), c(2, 3), null]; // 1 cella libera, 0 colonne vuote -> max 2
    expect(f.maxRun(s, false)).toBe(2);
    expect(f.move(s, { type: "tableau", index: 0, card: 0 }, { type: "tableau", index: 1 })).toBe(false);
    s.cells = [null, null, null, null]; // 4 celle libere -> max 5
    expect(f.move(s, { type: "tableau", index: 0, card: 0 }, { type: "tableau", index: 1 })).toBe(true);
    expect(s.tableau[1]?.map(label)).toEqual(["10♦", "9♠", "8♥", "7♠", "6♥"]);
  });
  it("una colonna vuota come destinazione non conta nel moltiplicatore", () => {
    const s = empty();
    s.tableau[0] = [c(0, 9), c(1, 8)];
    for (let i = 1; i < 8; i++) s.tableau[i] = i === 1 ? [] : [c(3, i)];
    s.cells = [c(2, 1), c(2, 2), c(2, 3), c(2, 4)]; // 0 celle libere, 1 colonna vuota (la destinazione)
    expect(f.maxRun(s, true)).toBe(1);
    expect(f.move(s, { type: "tableau", index: 0, card: 0 }, { type: "tableau", index: 1 })).toBe(false);
  });
  it("rifiuta sequenze non valide e mosse sulla stessa pila", () => {
    const s = empty();
    s.tableau[0] = [c(0, 9), c(3, 8)]; // stesso colore
    expect(f.pick(s, { type: "tableau", index: 0, card: 0 })).toEqual([]);
    expect(f.move(s, { type: "tableau", index: 0 }, { type: "tableau", index: 0 })).toBe(false);
  });
});

describe("freecell: mosse automatiche", () => {
  it("sposta subito Assi e Due, ma non le carte che possono ancora servire", () => {
    const s = empty();
    s.tableau[0] = [c(1, 3), c(0, 1)];
    s.tableau[1] = [c(0, 2)];
    expect(f.autoPlay(s)).toBe(2); // A♠, 2♠
    expect(s.foundations.find((p) => p.length === 2)?.map(label)).toEqual(["A♠", "2♠"]);
    expect(s.tableau[0]?.map(label)).toEqual(["3♥"]); // 3♥ resta: i neri 2 non sono entrambi in fondazione
  });
  it("vince una partita già pronta", () => {
    const s = empty();
    for (let suit = 0; suit < 4; suit++) s.tableau[suit] = Array.from({ length: 13 }, (_, i) => c(suit, 13 - i));
    // colonne dello stesso seme non sono sequenze valide, ma autoPlay prende solo la carta in cima
    expect(f.autoPlay(s)).toBe(52);
    expect(f.isWon(s)).toBe(true);
  });
  it("una partita casuale di 3.000 tentativi conserva sempre 52 carte e fondazioni ordinate", () => {
    const s = f.deal(mulberry32(42));
    const rng = mulberry32(7);
    /** @returns {import("../freecell/logic.js").Loc} */
    const randLoc = () => {
      const r = rng();
      if (r < 0.2) return { type: "cell", index: Math.floor(rng() * 4) };
      if (r < 0.35) return { type: "foundation", index: Math.floor(rng() * 4) };
      return { type: "tableau", index: Math.floor(rng() * 8) };
    };
    for (let i = 0; i < 3000; i++) {
      f.move(s, randLoc(), randLoc());
      f.autoPlay(s);
      expect(total(s)).toBe(52);
    }
    for (const p of s.foundations) {
      p.forEach((x, i) => {
        expect(x.rank).toBe(i + 1);
        expect(x.suit).toBe(p[0]?.suit);
      });
    }
  });
});
