"""Construye la versión pública (GitHub Pages) del cuadro de mando «Momentum Bot Monitor».

Usa la misma página que el cuadro de claude.ai (``deploy/dashboard.html``) con un pequeño
adaptador que lee los JSON de ``dashboard-data`` del propio sitio. Así se actualiza solo
cada día desde GitHub Actions, sin depender de nadie.

    python deploy/site/build_site.py --data state/dashboard --out _site
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import time

HERE = os.path.dirname(os.path.abspath(__file__))
FILES = {"paper": "paper.json", "radar": "radar.json", "card_hist": "scorecard_history.json",
         "card_live": "scorecard_live.json", "backtest": "backtest.json", "strategies": "strategies.json"}

HEAD = """<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Momentum Bot Monitor</title>
<meta name="description" content="Prueba en papel del bot de momentum cripto: capital, señales y validación.">
<style>
:root{--color-fg:#1d2128;--color-fg-muted:#5f6672;--color-bg:#f7f7f5;--color-panel:#fff;--color-border-line:#e3e3df;
--color-ok:#1f8a52;--color-warn:#b7700f;--color-bad:#c0392b;--cds-chart-muted:#a5abb4;--cds-chart-status-critical:#d9534f;
--cds-chart-grid:#ececea;--cds-chart-axis:#cfd2d6;--cds-chart-reference:#9ba1aa;--cds-text-secondary:#5f6672;
--cds-surface-popover:#fff;--cds-border:#dcdcd8;--cds-shadow-popover:0 4px 14px rgba(0,0,0,.12);
--font-anthropic-sans:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--font-anthropic-serif:Georgia,"Times New Roman",serif;
--cds-font-size-caption:12.5px;--cds-font-size-body:15px;--cds-font-size-heading:18px;--cds-font-size-title:30px;--cds-font-weight-medium:600;
--cds-gap-xs:4px;--cds-gap-sm:8px;--cds-gap-md:12px;--cds-gap-lg:16px;--cds-gap-xl:24px;--cds-pad-md:12px;--cds-pad-lg:16px;--cds-radius:10px}
@media (prefers-color-scheme:dark){:root{--color-fg:#e8eaef;--color-fg-muted:#9aa1ad;--color-bg:#121419;--color-panel:#1b1e25;
--color-border-line:#2c3039;--color-ok:#4bb37a;--color-warn:#e0a53a;--color-bad:#e5675f;--cds-chart-muted:#5d636e;--cds-chart-grid:#262a32;
--cds-chart-axis:#3a3f49;--cds-chart-reference:#555b66;--cds-text-secondary:#a3a9b4;--cds-surface-popover:#20232b;--cds-border:#353a44;color-scheme:dark}}
body{margin:0;background:var(--color-bg);color:var(--color-fg)}
#dash-root{max-width:1040px;margin:0 auto;padding:24px max(16px,env(safe-area-inset-right,0px)) 48px max(16px,env(safe-area-inset-left,0px))}
.foot{color:var(--color-fg-muted);font:12.5px system-ui,sans-serif;margin-top:28px}
</style>
<script src="https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js"></script>
<script>
// adaptador mínimo de la API «dash» del cuadro de claude.ai: lee los JSON publicados junto a la página
(function(){
  const FILES = __FILES__; const DATA = {}; const draws = {}, calcs = {}, onDatas = [];
  let ready = false;
  function data(id){
    if (calcs[id]) { const c = calcs[id]; if (!ready) return {status:"loading", data:null};
      return {status:"ok", data:c.fn(...c.inputs.map(i => DATA[i] || []))}; }
    if (!ready) return {status:"loading", data:[]};
    return DATA[id] ? {status:"ok", data:DATA[id]} : {status:"error", data:[]};
  }
  function runAll(){ onDatas.forEach(f => f()); Object.keys(draws).forEach(n =>
    document.querySelectorAll('[data-draw="' + n + '"]').forEach(el => { try { draws[n](el); } catch (e) { console.error(n, e); } })); }
  window.dash = { colors: ["#3b6fd9", "#d9822b"], data, calc(id, o){ calcs[id] = o; }, onData(f){ onDatas.push(f); },
    draw(n, f){ if (f) { draws[n] = f; } else { document.querySelectorAll('[data-draw="' + n + '"]').forEach(el => draws[n](el)); } } };
  window.addEventListener("load", () => {
    Promise.all(Object.entries(FILES).map(([id, f]) => fetch("data/" + f, {cache: "no-store"}).then(r => r.ok ? r.json() : null)
      .then(j => { if (j) DATA[id] = j; }).catch(() => {}))).then(() => { ready = true; runAll(); });
    runAll();
    let w = window.innerWidth; window.addEventListener("resize", () => { if (Math.abs(window.innerWidth - w) > 20) { w = window.innerWidth; runAll(); } });
  });
})();
</script></head><body><div id="dash-root">"""


def build(data_dir: str, out: str, page: str) -> None:
    os.makedirs(os.path.join(out, "data"), exist_ok=True)
    for f in FILES.values():
        src = os.path.join(data_dir, f)
        if os.path.exists(src):
            shutil.copy(src, os.path.join(out, "data", f))
    with open(page, encoding="utf-8") as fh:
        body = fh.read()
    stamp = time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime())
    html = (HEAD.replace("__FILES__", json.dumps(FILES)) + body +
            f'<p class="foot">Actualizado {stamp} por GitHub Actions · datos de la rama momentum-state · '
            'solo papel, nunca dinero real.</p></div></body></html>')
    with open(os.path.join(out, "index.html"), "w", encoding="utf-8") as fh:
        fh.write(html)
    open(os.path.join(out, ".nojekyll"), "w").close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--page", default=os.path.join(HERE, "..", "dashboard.html"))
    a = ap.parse_args()
    build(a.data, a.out, a.page)
    print(os.path.join(a.out, "index.html"))
