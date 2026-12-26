// Pagina di attesa mentre prova.sh prepara il sito: si ricarica da sola e poi lascia il posto al sito vero.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
const log = process.env.PROVA_LOG ?? "";
createServer((_, res) => {
  let step = "1/5 Database", bad = false;
  try { const t = readFileSync(log, "utf8"); step = t.match(/▶ (.+?)\x1b/g)?.at(-1)?.slice(2, -1) ?? step; bad = t.includes("✖"); } catch { /* registro non ancora creato */ }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(`<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="4"><title>ANIMENITROX si prepara</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;background:#06141a;color:#f4efe4;font:18px/1.5 system-ui;text-align:center"><h1>ANIMENITROX</h1><p>${bad ? "La preparazione si è fermata al passo:" : "Sto preparando il sito. Qualche minuto e si apre da solo."}</p><p style="color:#7fe0c4">${step}</p></body></html>`);
}).listen(Number(process.env.PORT ?? 3000), "0.0.0.0");
