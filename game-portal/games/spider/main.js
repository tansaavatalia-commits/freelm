import { sdk, stopwatch, store } from "../sdk/sdk.js";
import { RANKS, SUITS, isRed, spoken } from "../sdk/cards.js";
import { canPlace, clone, deal, dealBlocker, dealRow, isWon, move, pick } from "./logic.js";

/** @typedef {import("./logic.js").State} State @typedef {import("../sdk/cards.js").Card} Card */

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const suitsEl = /** @type {HTMLSelectElement} */ ($("suits"));
const undoEl = /** @type {HTMLButtonElement} */ ($("undo"));
const dealEl = /** @type {HTMLButtonElement} */ ($("deal"));
const msgEl = $("message");
const timer = stopwatch();

const saved = store.get("spider.suits");
suitsEl.value = saved === 2 || saved === 4 ? String(saved) : "1";
const suits = () => /** @type {1 | 2 | 4} */ (Number(suitsEl.value));

/** @type {State} */ let s = deal(Math.random, suits());
/** @type {State[]} */ let history = [];
/** @type {{ col: number, index: number } | null} */ let sel = null;
let done = false;
/** @type {number | undefined} */ let tick;
const fmt = (/** @type {number} */ x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, "0")}`;

function newGame() {
  s = deal(Math.random, suits());
  history = [];
  sel = null;
  done = false;
  timer.reset();
  clearInterval(tick);
  $("time").textContent = "0:00";
  msgEl.textContent = "";
  msgEl.className = "message";
  render();
}

/** @param {(st: State) => boolean} fn */
function act(fn) {
  if (done) return false;
  const before = clone(s);
  if (!fn(s)) return false;
  history.push(before);
  if (history.length > 300) history.shift();
  if (!timer.running()) {
    timer.start();
    tick = window.setInterval(() => { $("time").textContent = fmt(timer.seconds()); }, 500);
  }
  sel = null;
  render();
  if (isWon(s)) {
    done = true;
    clearInterval(tick);
    const secs = timer.seconds();
    msgEl.textContent = `You won in ${s.moves} moves and ${fmt(secs)}!`;
    msgEl.className = "message win";
    sdk.complete(true, secs);
  }
  return true;
}

function render() {
  $("tableau").replaceChildren(
    ...s.tableau.map((pile, ci) => {
      const div = document.createElement("div");
      div.className = pile.length ? "col" : "col empty";
      div.dataset.col = String(ci);
      let ups = 0;
      let downs = 0;
      pile.forEach((c, k) => {
        const b = document.createElement("button");
        b.type = "button";
        const selected = sel?.col === ci && sel.index <= k;
        b.className = `card${c.up ? (isRed(c) ? " red" : "") : " down"}${selected ? " sel" : ""}`;
        if (c.up) {
          b.innerHTML = `<span aria-hidden="true">${RANKS[c.rank]}${SUITS[c.suit]}</span><span class="big" aria-hidden="true">${SUITS[c.suit]}</span><span class="sr-only">${spoken(c)}</span>`;
          b.dataset.index = String(k);
        } else {
          b.setAttribute("aria-label", "Face-down card");
          b.tabIndex = -1;
        }
        b.style.top = `calc(${ups} * var(--peek) + ${downs} * var(--peek-down))`;
        if (c.up) ups++;
        else downs++;
        div.append(b);
      });
      div.style.height = pile.length ? `calc(var(--ch) + ${Math.max(0, ups - 1)} * var(--peek) + ${downs} * var(--peek-down))` : "";
      return div;
    }),
  );
  const deals = s.stock.length / 10;
  $("deals").textContent = String(deals);
  dealEl.disabled = done || deals === 0;
  dealEl.title = dealBlocker(s) ?? "Deal one card to every column";
  $("done").textContent = `${s.completed.length}/8`;
  $("moves").textContent = `${s.moves} moves`;
  undoEl.disabled = history.length === 0 || done;
}

/** Colonna migliore per una sequenza: prima una carta dello stesso seme, poi qualsiasi, poi vuota. @param {number} col @param {number} index */
function bestTarget(col, index) {
  const first = pick(s, col, index)[0];
  if (!first) return -1;
  const cols = s.tableau.map((p, i) => ({ i, top: p[p.length - 1] })).filter((x) => x.i !== col && canPlace(first, x.top));
  return (cols.find((x) => x.top && x.top.suit === first.suit) ?? cols.find((x) => x.top) ?? cols[0])?.i ?? -1;
}

$("table").addEventListener("click", (e) => {
  const target = /** @type {HTMLElement} */ (e.target);
  const colEl = target.closest("[data-col]");
  if (!colEl) return;
  const col = Number(/** @type {HTMLElement} */ (colEl).dataset.col);
  const idxAttr = target.closest("[data-index]")?.getAttribute("data-index");
  if (sel) {
    const from = sel;
    if (col !== from.col && act((st) => move(st, from.col, from.index, col))) return;
    sel = null;
  }
  if (idxAttr !== null && idxAttr !== undefined) {
    const index = Number(idxAttr);
    if (pick(s, col, index).length) sel = { col, index };
    else msgEl.textContent = "Only cards of the same suit in order can be moved together.";
  }
  render();
});

$("table").addEventListener("dblclick", (e) => {
  const target = /** @type {HTMLElement} */ (e.target);
  const colEl = target.closest("[data-col]");
  const idxAttr = target.closest("[data-index]")?.getAttribute("data-index");
  if (!colEl || idxAttr === null || idxAttr === undefined) return;
  const col = Number(/** @type {HTMLElement} */ (colEl).dataset.col);
  const index = Number(idxAttr);
  const to = bestTarget(col, index);
  sel = null;
  if (to < 0 || !act((st) => move(st, col, index, to))) render();
});

dealEl.addEventListener("click", () => {
  const why = dealBlocker(s);
  if (why) {
    msgEl.textContent = why;
    msgEl.className = "message";
    return;
  }
  msgEl.textContent = "";
  act((st) => dealRow(st));
});
undoEl.addEventListener("click", () => {
  const prev = history.pop();
  if (!prev) return;
  s = prev;
  sel = null;
  render();
});
suitsEl.addEventListener("change", () => {
  store.set("spider.suits", suits());
  newGame();
});
$("new").addEventListener("click", newGame);
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.preventDefault(); undoEl.click(); }
  if (e.key === "Escape") { sel = null; render(); }
});

newGame();
sdk.ready();
