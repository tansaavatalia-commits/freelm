"""Reparto grafica animata: card Remotion (numeri che contano, confronti, elenchi, linee del tempo, citazioni).

Il Motion Designer propone le card; qui si VALIDANO in modo deterministico (ogni numero e ogni voce devono comparire
nel testo parlato di quella scena: niente dati inventati nemmeno nelle grafiche) e si rendono con Node + Remotion
(cartella motion/). Se Node o Remotion mancano, il video si fa comunque, senza grafiche.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
from pathlib import Path
from typing import Any, Dict, List, Optional

from .config import APP_DIR

MOTION_DIR = APP_DIR / "motion"
KINDS = {"stat", "compare", "list", "timeline", "quote"}


def available() -> bool:
    if os.environ.get("YTF_NO_MOTION"):
        return False
    return bool(shutil.which("node")) and (MOTION_DIR / "node_modules" / "@remotion" / "renderer").exists()


def _norm(t: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w%$€£¢ ]+", " ", str(t).lower())).strip()


def _numbers(t: str) -> List[str]:
    return re.findall(r"\d+(?:[.,]\d+)*", str(t))


def _numbers_ok(values: List[str], scene: str) -> bool:
    """Ogni numero della card deve comparire (cifra per cifra) nel testo parlato della scena."""
    spoken = {n.replace(",", "").replace(".", "") for n in _numbers(scene)}
    return all(n.replace(",", "").replace(".", "") in spoken for v in values for n in _numbers(v))


def _words_ok(text: str, scene: str, need: float = 0.5) -> bool:
    words = [w for w in _norm(text).split() if len(w) > 3]
    if not words:
        return True
    hay = _norm(scene)
    return sum(w in hay for w in words) / len(words) >= need


def _cut(t: str, n: int) -> str:
    """Accorcia al confine di parola: mai "80 millimeters per secon" troncato a metà."""
    t = str(t).strip()
    if len(t) <= n:
        return t
    return t[:n + 1].rsplit(" ", 1)[0].rstrip(" ,.;:-") or t[:n]


def validate(card: Dict[str, Any], scene_text: str) -> Optional[Dict[str, Any]]:
    """Card pulita e verificata, oppure None se usa dati che la scena non contiene."""
    kind = str(card.get("kind", ""))
    if kind not in KINDS:
        return None
    c: Dict[str, Any] = {"kind": kind, "title": str(card.get("title") or "")[:40]}
    if kind == "stat":
        value = str(card.get("value") or "")
        if not _numbers(value) or not _numbers_ok([value, str(card.get("sub") or "")], scene_text):
            return None
        if len(value.strip()) > 24:  # troppo lungo per la cifra grande: meglio nessuna card che "per secon"
            return None
        if re.search(r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|genn|febbr|magg|giu|lug|ago|sett|ott|"
                     r"dic)[a-z]*\.?\s+\d|\d\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|genn|febbr|magg|giu|"
                     r"lug|ago|sett|ott|dic)", value, re.I):  # una data non "conta" (November 1... 6, 1978)
            return None
        if re.fullmatch(r"\s*(1[0-9]|20)\d\d\s*", value):  # un anno non è una cifra da far "contare" (143... 2009)
            return None
        # etichetta e sottotitolo descrivono la FRASE in cui compare la cifra ("5 secondi" + "in gruppo" era il
        # contrario di quanto detto: "Lo noti in 5 secondi. In gruppo?")
        num = _numbers(value)[0].replace(",", "").replace(".", "")
        sents = [x for x in re.split(r"(?<=[.!?…])\s+", scene_text)
                 if num in {n.replace(",", "").replace(".", "") for n in _numbers(x)}]
        desc = f"{card.get('label') or ''} {card.get('sub') or ''}"
        if sents and not any(_words_ok(desc, x) for x in sents):
            return None
        c.update(value=_cut(value, 24), label=_cut(card.get("label") or "", 50), sub=_cut(card.get("sub") or "", 60))
    elif kind == "compare":
        a, b = card.get("a") or {}, card.get("b") or {}
        vals = [str(a.get("value") or ""), str(b.get("value") or "")]
        if not all(_numbers(v) for v in vals) or not _numbers_ok(vals, scene_text):
            return None
        c.update(a={"value": _cut(vals[0], 20), "label": _cut(a.get("label") or "", 30)},
                 b={"value": _cut(vals[1], 20), "label": _cut(b.get("label") or "", 30)})
    elif kind == "list":
        items = [_cut(i, 40) for i in card.get("items") or [] if str(i).strip()][:4]
        if len(items) < 2 or not all(_words_ok(i, scene_text) for i in items) or not _numbers_ok(items, scene_text):
            return None
        c["items"] = items
    elif kind == "timeline":
        pts = [p for p in card.get("points") or [] if isinstance(p, dict) and p.get("year")][:4]
        if len(pts) < 2 or not _numbers_ok([str(p["year"]) for p in pts], scene_text):
            return None
        c["points"] = [{"year": str(p["year"])[:12], "label": _cut(p.get("label") or "", 40)} for p in pts]
    elif kind == "quote":
        text = str(card.get("text") or "")
        author = str(card.get("author") or "").strip()
        # solo una vera citazione: la scena la riporta tra virgolette e nomina chi l'ha detta (niente "— Olala")
        if not text or not _words_ok(text, scene_text, 0.8) or not re.search('["\u201c\u201d\u00ab\u00bb]', scene_text):
            return None
        if not author or not _words_ok(author, scene_text, 1.0):
            return None
        c.update(text=_cut(text, 140), author=_cut(author, 50))
    if not _numbers_ok([c["title"]], scene_text):
        c["title"] = ""
    return c


async def render_cards(jobs: List[Dict[str, Any]], public_dir: Path, workdir: Path) -> Dict[str, bool]:
    """Rende tutte le card di un video in un solo processo Node. Ritorna {percorso_mp4: riuscita}."""
    if not jobs or not available():
        return {}
    spec = workdir / "motion_jobs.json"
    spec.write_text(json.dumps({"publicDir": str(public_dir), "jobs": jobs}), encoding="utf-8")
    proc = await asyncio.create_subprocess_exec("node", str(MOTION_DIR / "render.mjs"), str(spec), cwd=str(MOTION_DIR),
                                                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), timeout=600)
    except asyncio.TimeoutError:
        proc.kill()
        return {}
    done: Dict[str, bool] = {}
    for line in out.decode(errors="replace").splitlines():
        if line.startswith("{"):
            try:
                r = json.loads(line)
                done[r["out"]] = bool(r.get("ok")) and Path(r["out"]).exists()
            except (ValueError, KeyError):
                continue
    return done
