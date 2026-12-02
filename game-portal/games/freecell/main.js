import { sdk, stopwatch } from "../sdk/sdk.js";
import { RANKS, SUITS, isRed, spoken } from "../sdk/cards.js";
import { autoPlay, clone, deal, isWon, move, pick, toFoundation, toFreeCell } from "./logic.js";

/** @typedef {import("./logic.js").State} State @typedef {import("./logic.js").Loc} Loc @typedef {import("../sdk/cards.js").Card} Card */

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const msgEl = $("message");
const undoEl = /** @type {HTMLButtonElement} */ ($("undo"));
const timer = stopwatch();

/** @type {State} */ let s = deal(Math.random);
/** @type {State[]} */ let history = [];
/** @type {Loc | null} */ let sel = null;
let done = false;
/** @type {number | undefined} */ let tick;
const fmt = (/** @type {number} */ x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, "0")}`;

function newGame() {
  s = deal(Math.random);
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
  autoPlay(s);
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

/** @param {Card} c @param {boolean} selected @param {Loc} loc */
function cardEl(c, selected, loc) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `card${isRed(c) ? " red" : ""}${selected ? " sel" : ""}`;
  b.innerHTML = `<span aria-hidden="true">${RANKS[c.rank]}${SUITS[c.suit]}</span><span class="big" aria-hidden="true">${SUITS[c.suit]}</span><span class="sr-only">${spoken(c)}</span>`;
  b.dataset.loc = JSON.stringify(loc);
  return b;
}

const same = (/** @type {Loc | null} */ a, /** @type {Loc} */ b) => !!a && a.type === b.type && a.index === b.index;

function render() {
  document.querySelectorAll(".cell").forEach((el) => {
    const i = Number(/** @type {HTMLElement} */ (el).dataset.c);
    const c = s.cells[i];
    /** @type {HTMLElement} */ (el).dataset.drop = JSON.stringify({ type: "cell", index: i });
    el.replaceChildren(...(c ? [cardEl(c, same(sel, { type: "cell", index: i }), { type: "cell", index: i })] : []));
  });
  document.querySelectorAll(".foundation").forEach((el) => {
    const f = Number(/** @type {HTMLElement} */ (el).dataset.f);
    const pile = s.foundations[f] ?? [];
    const t = pile[pile.length - 1];
    /** @type {HTMLElement} */ (el).dataset.drop = JSON.stringify({ type: "foundation", index: f });
    const kids = [];
    if (t) {
      const c = cardEl(t, false, { type: "foundation", index: f });
      c.tabIndex = -1;
      kids.push(c);
    }
    el.replaceChildren(...kids);
  });
  $("tableau").replaceChildren(
    ...s.tableau.map((col, ci) => {
      const div = document.createElement("div");
      div.className = col.length ? "col" : "col empty";
      div.dataset.drop = JSON.stringify({ type: "tableau", index: ci });
      col.forEach((c, k) => {
        const selected = sel?.type === "tableau" && sel.index === ci && (sel.card ?? col.length - 1) <= k;
        const el = cardEl(c, selected, { type: "tableau", index: ci, card: k });
        el.style.top = `calc(${k} * var(--peek))`;
        div.append(el);
      });
      div.style.height = col.length ? `calc(var(--ch) + ${col.length - 1} * var(--peek))` : "";
      return div;
    }),
  );
  $("moves").textContent = `${s.moves} moves`;
  undoEl.disabled = history.length === 0 || done;
}

/** @param {HTMLElement} el @returns {Loc | null} */
const locOf = (el) => {
  const raw = el.closest("[data-loc]")?.getAttribute("data-loc");
  return raw ? /** @type {Loc} */ (JSON.parse(raw)) : null;
};
/** @param {HTMLElement} el @returns {Loc | null} */
const dropOf = (el) => {
  const loc = locOf(el);
  if (loc) return loc.type === "tableau" ? { type: "tableau", index: loc.index } : loc;
  const raw = el.closest("[data-drop]")?.getAttribute("data-drop");
  return raw ? /** @type {Loc} */ (JSON.parse(raw)) : null;
};

$("table").addEventListener("click", (e) => {
  const target = /** @type {HTMLElement} */ (e.target);
  const loc = locOf(target);
  if (sel) {
    const dest = dropOf(target);
    const from = sel;
    if (dest && !same(from, dest) && act((st) => move(st, from, dest))) return;
    sel = loc && loc.type !== "foundation" && pick(s, loc).length ? loc : null;
    render();
    return;
  }
  if (loc && loc.type !== "foundation" && pick(s, loc).length) {
    sel = loc;
    render();
  }
});

$("table").addEventListener("dblclick", (e) => {
  const loc = locOf(/** @type {HTMLElement} */ (e.target));
  if (!loc || loc.type === "foundation") return;
  const from = loc.type === "tableau" ? { type: /** @type {const} */ ("tableau"), index: loc.index } : loc;
  sel = null;
  if (!act((st) => toFoundation(st, from))) act((st) => from.type === "tableau" && toFreeCell(st, from));
});

undoEl.addEventListener("click", () => {
  const prev = history.pop();
  if (!prev) return;
  s = prev;
  sel = null;
  render();
});
$("new").addEventListener("click", newGame);
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.preventDefault(); undoEl.click(); }
  if (e.key === "Escape") { sel = null; render(); }
});

newGame();
sdk.ready();
