// npm run i18n → elenca i testi del sito senza traduzione inglese (src/i18n/en*.json) e quelli tradotti ma non più usati.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import ts from "typescript";

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${d}/${e.name}`] : []));
const ADMIN = /\/admin|importers\/|i18n\/|server\/env\.ts|server\/ai\/(client|intent)/;
const client = new Set(), server = new Set();
/** Costanti di modulo i cui valori passano da tr(): vanno tradotte anche se non compaiono dentro una chiamata. */
const TABLES = /^(LINKS|FOOT|WHY|NAMES|VERB|IDEAS|DISCLOSURE|FORMAT|STATUS|SEASON|LIST|SORT|REASON|REQUEST|WATCH_VIEWS)$/;
for (const f of walk("src").filter((f) => !ADMIN.test(f))) {
  const src = readFileSync(f, "utf8"), sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const to = f.startsWith("src/components/") || f === "src/lib/labels.ts" ? client : server;
  const text = (n) => (ts.isStringLiteralLike(n) ? n.text : ts.isTemplateExpression(n) ? n.head.text + n.templateSpans.map((s, i) => `{${i}}${s.literal.text}`).join("") : null);
  const all = (n, add) => { const t = text(n); if (t !== null) add(t); ts.forEachChild(n, (c) => all(c, add)); };
  const put = (t) => { if (/\p{L}/u.test(t) && !/_/.test(t.replace(/ _\.| _$/g, ""))) to.add(t); };
  (function visit(n) {
    if (ts.isCallExpression(n)) {
      const name = n.expression.getText();
      if (name === "tr") for (const a of n.arguments.slice(0, 1)) { const t = text(a); if (t !== null) put(t); }
      // Messaggi del server: errori, regole di validazione, avvisi.
      if (/\.(min|max|regex|refine|email|length|url|int|enum|string)$|^z\.\w+$/.test(name)) for (const a of n.arguments) { const t = text(a); if (t !== null && /\s/.test(t)) server.add(t); }
      if (name === "notFound" && f.startsWith("src/server") || name === "notFound" && f.startsWith("src/actions")) for (const a of n.arguments) { const t = text(a); if (t) server.add(`${t} non trovato.`); }
      if (/formAction$/.test(name)) (function r(x) { if (ts.isReturnStatement(x) && x.expression) all(x.expression, (t) => /[.!]$/.test(t) && server.add(t)); ts.forEachChild(x, r); })(n);
    }
    if (ts.isNewExpression(n) && /AppError/.test(n.expression.getText())) for (const a of n.arguments ?? []) all(a, (t) => /\p{L}{3}/u.test(t) && server.add(t));
    if (ts.isPropertyAssignment(n) && n.name.getText() === "message" && f.startsWith("src/server/errors")) all(n.initializer, (t) => /\s/.test(t) && server.add(t));
    if (ts.isVariableDeclaration(n) && TABLES.test(n.name.getText()) && n.initializer) (function r(x) { if (ts.isPropertyAssignment(x)) return r(x.initializer); const t = text(x); if (t !== null) return t.startsWith("/") || /^[A-Z]{4,}$/.test(t) ? null : put(t); ts.forEachChild(x, r); })(n.initializer);
    ts.forEachChild(n, visit);
  })(sf);
}
for (const t of JSON.parse(existsSync("src/i18n/altri.json") ? readFileSync("src/i18n/altri.json", "utf8") : "[]")) server.add(t);
for (const t of client) server.delete(t);
let missing = 0;
for (const [file, keys] of [["src/i18n/en-client.json", client], ["src/i18n/en.json", server]]) {
  const have = JSON.parse(readFileSync(file, "utf8")), lost = [...keys].filter((k) => !(k in have)), old = Object.keys(have).filter((k) => !keys.has(k));
  missing += lost.length;
  if (process.argv.includes("--json")) writeFileSync(`${file}.manca`, JSON.stringify(lost, null, 0));
  console.log(`${file}: ${keys.size} testi, ${lost.length} da tradurre, ${old.length} non più usati`);
  if (process.argv.includes("--elenco")) for (const k of lost) console.log("  -", k);
  if (process.argv.includes("--vecchi")) for (const k of old) console.log("  x", k);
}
process.exitCode = missing ? 1 : 0;
