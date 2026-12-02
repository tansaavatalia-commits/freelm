"""Resumen semanal escrito por una IA GRATUITA (vía freelm), sin intervención humana ni de Claude.

Junta los hechos de la prueba (capital en papel, cesta, caída, señales de hoy, aciertos
en vivo y, si existe, el libro de la testnet) y pide a un modelo gratuito (Gemini, Groq,
OpenRouter… lo que freelm tenga disponible) que los cuente en 6-8 líneas en el idioma
pedido. La IA solo redacta: todas las cifras salen de los datos y se le prohíbe
inventar o recomendar dinero real. Si no hay ningún modelo disponible, se usa un
resumen fijo hecho con las mismas cifras, así que el informe nunca falta.
"""
from __future__ import annotations

import json
import os
from typing import Any, Dict, List, Optional

import momentum_paper as mp
import signals as sg

LANGS = {"it": "italiano", "es": "español", "en": "English"}


def _load_jsonl(path: str) -> List[dict]:
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as fh:
        return [json.loads(x) for x in fh if x.strip()]


def facts(state_dir: str) -> Dict[str, Any]:
    st: Dict[str, Any] = {}
    sp = os.path.join(state_dir, "momentum_state.json")
    if os.path.exists(sp):
        with open(sp, encoding="utf-8") as fh:
            st = json.load(fh)
    track = _load_jsonl(os.path.join(state_dir, "momentum_track.jsonl"))
    sm = mp.summary(st, track) if st else {}
    out: Dict[str, Any] = {
        "dia_de_prueba": st.get("days", 0), "dias_totales": mp.PAPER_DAYS,
        "capital_papel_eur": round(st.get("equity", 100.0), 2), "capital_inicial_eur": st.get("cash0", 100.0),
        "rendimiento_bot": round(sm.get("return", 0.0), 4), "rendimiento_cesta": round(sm.get("basket", 0.0), 4),
        "caida_maxima": round(sm.get("max_drawdown", 0.0), 4), "detenido": bool(st.get("halted")),
        "posiciones": {s.replace("USDT", ""): round(w, 3) for s, w in st.get("weights", {}).items()},
    }
    if len(track) >= 8:
        out["rendimiento_bot_7d"] = round(track[-1]["equity"] / track[-8]["equity"] - 1, 4)
    recs = [r for r in sg.load(os.path.join(state_dir, "senales.jsonl")) if r["day"] >= st.get("start_day", 0)]
    if recs:
        last = recs[-1]
        out["senales_hoy"] = {s.replace("USDT", ""): sum(s in v for v in last["signals"].values())
                              for s in last["prices"] if any(s in v for v in last["signals"].values())}
        card = sg.score_records(recs)
        c = card.get("conjunto", {})
        out["aciertos_en_vivo"] = {f"{h}d": {"senales": r["n"], "acierto": round(r["hit"], 3), "base": round(r["base"], 3),
                                             "ventaja": round(r["edge"], 4)} for h, r in c.items() if r["n"]}
    book = st.get("book")
    if book:
        xt = _load_jsonl(os.path.join(state_dir, "momentum_exchange_track.jsonl"))
        eq = xt[-1]["equity"] if xt else book["cash"]
        out["testnet"] = {"capital_usdt": round(eq, 2), "inicial_usdt": book["cash0"],
                          "rendimiento": round(eq / book["cash0"] - 1, 4)}
    return out


def fallback(f: Dict[str, Any], lang: str = "it") -> str:
    """Resumen fijo (sin IA) con las mismas cifras."""
    pos = ", ".join(f"{s} {w:.0%}" for s, w in f["posiciones"].items()) or ("liquidità" if lang == "it" else "liquidez")
    sen = ", ".join(f"{s} ({n}/10)" for s, n in f.get("senales_hoy", {}).items()) or "—"
    if lang == "it":
        lines = [f"Giorno {f['dia_de_prueba']}/{f['dias_totales']} della prova in carta.",
                 f"Capitale: {f['capital_papel_eur']:.2f} € ({f['rendimiento_bot']:+.2%}); paniere {f['rendimiento_cesta']:+.2%}; "
                 f"caduta massima {f['caida_maxima']:.1%}.",
                 f"Posizioni: {pos}. Segnali di oggi: {sen}."]
        if "testnet" in f:
            t = f["testnet"]
            lines.append(f"Testnet: {t['capital_usdt']:.2f} USDT ({t['rendimiento']:+.2%}).")
        lines.append("Solo carta e testnet: nessun denaro reale.")
    else:
        lines = [f"Día {f['dia_de_prueba']}/{f['dias_totales']} de la prueba en papel.",
                 f"Capital: {f['capital_papel_eur']:.2f} € ({f['rendimiento_bot']:+.2%}); cesta {f['rendimiento_cesta']:+.2%}; "
                 f"caída máxima {f['caida_maxima']:.1%}.",
                 f"Posiciones: {pos}. Señales de hoy: {sen}."]
        if "testnet" in f:
            t = f["testnet"]
            lines.append(f"Testnet: {t['capital_usdt']:.2f} USDT ({t['rendimiento']:+.2%}).")
        lines.append("Solo papel y testnet: nada de dinero real.")
    return "\n".join(lines)


def prompt(f: Dict[str, Any], lang: str = "it") -> str:
    return (
        f"Escribe en {LANGS.get(lang, lang)} un resumen semanal de 6-8 líneas, claro y directo, para el dueño de un "
        "bot de trading de criptomonedas que está en PRUEBA (papel y testnet, dinero ficticio). Usa SOLO las cifras "
        "de estos datos, sin inventar ninguna, sin predecir precios y sin recomendar invertir dinero real. Explica: "
        "cómo va el capital frente a la cesta, la caída máxima frente al límite del 10 %, qué señales hay hoy, y qué "
        "dicen los aciertos en vivo (si hay pocas señales, dilo). Termina con una línea sobre qué vigilar la próxima "
        "semana. Datos (JSON):\n" + json.dumps(f, ensure_ascii=False)
    )


def write(f: Dict[str, Any], lang: str = "it", llm: Optional[Any] = None, model: str = "chat:fast") -> Dict[str, str]:
    """Devuelve {"text", "source"}: la redacción de la IA gratuita o, si falla, el resumen fijo."""
    if llm is not None:
        try:
            r = llm.chat([{"role": "user", "content": prompt(f, lang)}], model=model, temperature=0.3, max_tokens=500)
            text = (r.text or "").strip()
            if len(text) > 40:
                return {"text": text, "source": f"IA gratuita ({getattr(r, 'provider', '?')})"}
        except Exception as e:  # noqa: BLE001 - la IA es opcional
            return {"text": fallback(f, lang), "source": f"resumen fijo (IA no disponible: {type(e).__name__})"}
    return {"text": fallback(f, lang), "source": "resumen fijo"}
