// Spider Solitaire: logica pura. 104 carte (2 mazzi), 10 colonne, difficoltà 1/2/4 semi.
// Si spostano sequenze decrescenti dello STESSO seme; si posa su una carta di valore +1 (qualsiasi
// seme) o su una colonna vuota. Una scala completa K→A dello stesso seme va in fondazione.
// Dal mazzo si distribuisce una carta per colonna, solo se nessuna colonna è vuota (regola classica).
import { clone } from "../sdk/cards.js";
import { shuffle } from "../sdk/random.js";

/**
 * @typedef {import("../sdk/cards.js").Card} Card
 * @typedef {{ tableau: Card[][], stock: Card[], completed: number[], suits: 1 | 2 | 4, moves: number }} State
 */

/** @template T @param {T[]} a @returns {T | undefined} */
const top = (a) => a[a.length - 1];

/** 104 carte: 8 serie da 13, con 1, 2 o 4 semi. @param {1 | 2 | 4} suits @returns {Card[]} */
export function spiderDeck(suits) {
  const order = suits === 1 ? [0] : suits === 2 ? [0, 1] : [0, 1, 2, 3];
  /** @type {Card[]} */
  const deck = [];
  for (let set = 0; set < 8; set++) {
    const suit = /** @type {number} */ (order[set % order.length]);
    for (let rank = 1; rank <= 13; rank++) deck.push({ suit, rank, up: false });
  }
  return deck;
}

/** @param {() => number} rng @param {1 | 2 | 4} suits @returns {State} */
export function deal(rng, suits = 1) {
  const deck = shuffle(spiderDeck(suits), rng);
  /** @type {Card[][]} */
  const tableau = [];
  for (let col = 0; col < 10; col++) {
    const pile = deck.splice(0, col < 4 ? 6 : 5);
    const last = top(pile);
    if (last) last.up = true;
    tableau.push(pile);
  }
  return { tableau, stock: deck, completed: [], suits, moves: 0 };
}

/** Sequenza spostabile a partire da `index` (stesso seme, decrescente, tutte scoperte). @param {State} s @param {number} col @param {number} index */
export function pick(s, col, index) {
  const pile = s.tableau[col];
  if (!pile || index < 0 || index >= pile.length) return [];
  const run = pile.slice(index);
  if (!run.every((c) => c.up)) return [];
  for (let k = 1; k < run.length; k++) {
    const a = /** @type {Card} */ (run[k - 1]);
    const b = /** @type {Card} */ (run[k]);
    if (b.suit !== a.suit || b.rank !== a.rank - 1) return [];
  }
  return run;
}

/** @param {Card} c @param {Card | undefined} onto */
export const canPlace = (c, onto) => !onto || onto.rank === c.rank + 1;

/** Toglie le scale complete K→A dello stesso seme e scopre la carta sotto. @param {State} s @param {number} col */
function collect(s, col) {
  const pile = /** @type {Card[]} */ (s.tableau[col]);
  if (pile.length >= 13) {
    const run = pile.slice(-13);
    const suit = /** @type {Card} */ (run[0]).suit;
    if (run.every((c, i) => c.up && c.suit === suit && c.rank === 13 - i)) {
      pile.splice(-13, 13);
      s.completed.push(suit);
    }
  }
  const t = top(pile);
  if (t) t.up = true;
}

/** @param {State} s @param {number} from @param {number} index @param {number} to */
export function move(s, from, index, to) {
  if (from === to) return false;
  const run = pick(s, from, index);
  const dest = s.tableau[to];
  const first = run[0];
  if (!first || !dest || !canPlace(first, top(dest))) return false;
  /** @type {Card[]} */ (s.tableau[from]).splice(index, run.length);
  dest.push(...run);
  collect(s, from);
  collect(s, to);
  s.moves++;
  return true;
}

/** Perché non si può distribuire (o null se si può). @param {State} s */
export function dealBlocker(s) {
  if (s.stock.length === 0) return "The stock is empty.";
  if (s.tableau.some((p) => p.length === 0)) return "Fill every empty column before dealing.";
  return null;
}

/** Distribuisce una carta scoperta su ogni colonna. @param {State} s */
export function dealRow(s) {
  if (dealBlocker(s)) return false;
  for (let col = 0; col < 10; col++) {
    const c = /** @type {Card} */ (s.stock.pop());
    c.up = true;
    /** @type {Card[]} */ (s.tableau[col]).push(c);
  }
  for (let col = 0; col < 10; col++) collect(s, col);
  s.moves++;
  return true;
}

/** Indice da cui parte la sequenza spostabile più lunga in fondo alla colonna. @param {State} s @param {number} col */
export function runStart(s, col) {
  const pile = s.tableau[col] ?? [];
  let i = pile.length - 1;
  while (i > 0 && pick(s, col, i - 1).length) i--;
  return i;
}

/** @param {State} s */
export const isWon = (s) => s.completed.length === 8;

export { clone };
