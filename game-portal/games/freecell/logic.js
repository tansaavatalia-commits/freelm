// FreeCell: logica pura. 4 celle libere, 4 fondazioni, 8 colonne; tutte le carte scoperte.
// Mosse di sequenze limitate da (celle libere + 1) * 2^(colonne vuote) (regola standard).
import { clone, isRed, newDeck } from "../sdk/cards.js";
import { shuffle } from "../sdk/random.js";

/**
 * @typedef {import("../sdk/cards.js").Card} Card
 * @typedef {{ cells: (Card | null)[], foundations: Card[][], tableau: Card[][], moves: number }} State
 * @typedef {{ type: "cell", index: number } | { type: "foundation", index: number } | { type: "tableau", index: number, card?: number }} Loc
 */

/** @template T @param {T[]} a @returns {T | undefined} */
const top = (a) => a[a.length - 1];

/** @param {() => number} rng @returns {State} */
export function deal(rng) {
  const deck = shuffle(newDeck(), rng).map((c) => ({ ...c, up: true }));
  /** @type {Card[][]} */
  const tableau = Array.from({ length: 8 }, () => []);
  deck.forEach((c, i) => {
    tableau[i % 8]?.push(c);
  });
  return { cells: [null, null, null, null], foundations: [[], [], [], []], tableau, moves: 0 };
}

/** @param {Card} c @param {Card | undefined} onto */
export function canStack(c, onto) {
  return !onto || (isRed(onto) !== isRed(c) && onto.rank === c.rank + 1);
}

/** @param {Card} c @param {Card[]} pile */
export function canFound(c, pile) {
  const t = top(pile);
  return t ? t.suit === c.suit && t.rank + 1 === c.rank : c.rank === 1;
}

/** Quante carte si possono spostare insieme verso una destinazione. @param {State} s @param {boolean} toEmptyColumn */
export function maxRun(s, toEmptyColumn) {
  const freeCells = s.cells.filter((c) => c === null).length;
  const emptyCols = s.tableau.filter((c) => c.length === 0).length - (toEmptyColumn ? 1 : 0);
  return (freeCells + 1) * 2 ** Math.max(0, emptyCols);
}

/** @param {State} s @param {Loc} from @returns {Card[]} */
export function pick(s, from) {
  if (from.type === "cell") {
    const c = s.cells[from.index];
    return c ? [c] : [];
  }
  if (from.type === "foundation") return []; // in FreeCell non si riprendono carte dalle fondazioni
  const col = s.tableau[from.index];
  if (!col || col.length === 0) return [];
  const run = col.slice(from.card ?? col.length - 1);
  for (let k = 1; k < run.length; k++) if (!canStack(/** @type {Card} */ (run[k]), run[k - 1])) return [];
  return run;
}

/** @param {State} s @param {Loc} from @param {Loc} to */
export function move(s, from, to) {
  if (from.type === to.type && from.index === to.index) return false;
  const cards = pick(s, from);
  const first = cards[0];
  if (!first) return false;
  if (to.type === "cell") {
    if (cards.length !== 1 || s.cells[to.index] !== null || to.index < 0 || to.index > 3) return false;
  } else if (to.type === "foundation") {
    const pile = s.foundations[to.index];
    if (!pile || cards.length !== 1 || !canFound(first, pile)) return false;
  } else {
    const col = s.tableau[to.index];
    if (!col || !canStack(first, top(col))) return false;
    if (cards.length > maxRun(s, col.length === 0)) return false;
  }
  if (from.type === "cell") s.cells[from.index] = null;
  else /** @type {Card[]} */ (s.tableau[from.index]).splice(-cards.length, cards.length);
  if (to.type === "cell") s.cells[to.index] = first;
  else if (to.type === "foundation") /** @type {Card[]} */ (s.foundations[to.index]).push(first);
  else /** @type {Card[]} */ (s.tableau[to.index]).push(...cards);
  s.moves++;
  return true;
}

/** @param {State} s @param {Loc} from */
export function toFoundation(s, from) {
  for (let f = 0; f < 4; f++) if (move(s, from, { type: "foundation", index: f })) return true;
  return false;
}

/** Prima cella libera (per il doppio clic). @param {State} s @param {Loc} from */
export function toFreeCell(s, from) {
  const i = s.cells.indexOf(null);
  return i >= 0 && move(s, from, { type: "cell", index: i });
}

/**
 * Mosse automatiche sicure verso le fondazioni: una carta va su solo se le carte di colore
 * opposto di valore inferiore di 1 sono già in fondazione (non servono più nel tableau).
 * @param {State} s @returns {number}
 */
export function autoPlay(s) {
  const rankOf = (/** @type {number} */ suit) => s.foundations.find((p) => p[0]?.suit === suit)?.length ?? 0;
  const safe = (/** @type {Card} */ c) => {
    if (c.rank <= 2) return true;
    const opp = isRed(c) ? [0, 3] : [1, 2];
    return opp.every((suit) => rankOf(suit) >= c.rank - 1);
  };
  let n = 0;
  let moved = true;
  while (moved) {
    moved = false;
    for (let i = 0; i < 4 && !moved; i++) {
      const c = s.cells[i];
      if (c && safe(c) && toFoundation(s, { type: "cell", index: i })) moved = true;
    }
    for (let i = 0; i < 8 && !moved; i++) {
      const c = top(/** @type {Card[]} */ (s.tableau[i]));
      if (c && safe(c) && toFoundation(s, { type: "tableau", index: i })) moved = true;
    }
    if (moved) n++;
  }
  return n;
}

/** @param {State} s */
export function isWon(s) {
  return s.foundations.every((p) => p.length === 13);
}

export { clone };
