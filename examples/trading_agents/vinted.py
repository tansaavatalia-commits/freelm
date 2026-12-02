"""Asistente de compraventa en Vinted: registro de compras y ventas, resumen semanal y anuncios con IA gratuita.

Pensado para funcionar solo, sin Claude: los datos son dos CSV en tu PC y los anuncios
los redacta un modelo gratuito vía freelm (Gemini, Groq, OpenRouter…). Sin modelo
disponible, se usa una plantilla.

    python vinted.py compra --fuente "Subito" --descripcion "lote 10 vaqueros" --piezas 10 --coste 40
    python vinted.py venta --articulo "Levi's 501 W32" --marca Levi's --coste 4 --precio 22 --gastos 0
    python vinted.py semana            # esta semana frente al objetivo y la cuota del 18 % para el bot
    python vinted.py anuncio --articulo "Levi's 501 W32 L32 azul" --estado "muy bueno"
    python vinted.py menu              # menú interactivo (el asistente de Windows lo usa)

Datos en ``<carpeta>/compras.csv`` y ``ventas.csv`` (por defecto ``$FREELM_TRADING_DIR/vinted``).
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import os
import re
import sys
from typing import Any, Dict, List, Optional

TARGET_WEEK = 150.0   # objetivo de ganancia semanal (€)
BOT_SHARE = 0.18      # parte de los ingresos del mes que va al bot
COMPRAS = ["fecha", "fuente", "descripcion", "piezas", "coste"]
VENTAS = ["fecha", "articulo", "marca", "coste", "precio", "gastos"]


def data_dir(arg: Optional[str] = None) -> str:
    base = arg or os.path.join(os.environ.get("FREELM_TRADING_DIR")
                               or os.path.join(os.path.expanduser("~"), "freelm-bot-datos"), "vinted")
    os.makedirs(base, exist_ok=True)
    return base


def _append(path: str, fields: List[str], row: Dict[str, Any]) -> None:
    new = not os.path.exists(path)
    with open(path, "a", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=fields)
        if new:
            w.writeheader()
        w.writerow({k: row.get(k, "") for k in fields})


def _read(path: str) -> List[Dict[str, str]]:
    if not os.path.exists(path):
        return []
    with open(path, newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def _num(x: Any) -> float:
    try:
        return float(str(x).replace(",", ".").replace("€", "").strip() or 0)
    except ValueError:
        return 0.0


def add_purchase(d: str, fuente: str, descripcion: str, piezas: int, coste: float, fecha: Optional[str] = None) -> dict:
    row = {"fecha": fecha or dt.date.today().isoformat(), "fuente": fuente, "descripcion": descripcion,
           "piezas": int(piezas), "coste": round(float(coste), 2)}
    _append(os.path.join(d, "compras.csv"), COMPRAS, row)
    return row


def add_sale(d: str, articulo: str, coste: float, precio: float, gastos: float = 0.0, marca: str = "",
             fecha: Optional[str] = None) -> dict:
    row = {"fecha": fecha or dt.date.today().isoformat(), "articulo": articulo, "marca": marca,
           "coste": round(float(coste), 2), "precio": round(float(precio), 2), "gastos": round(float(gastos), 2)}
    _append(os.path.join(d, "ventas.csv"), VENTAS, row)
    return row


def summary(d: str, today: Optional[dt.date] = None) -> dict:
    today = today or dt.date.today()
    monday = today - dt.timedelta(days=today.weekday())
    month = today.strftime("%Y-%m")
    sales = _read(os.path.join(d, "ventas.csv"))
    buys = _read(os.path.join(d, "compras.csv"))

    def profit(r: dict) -> float:
        return _num(r["precio"]) - _num(r["coste"]) - _num(r.get("gastos"))

    wk = [r for r in sales if monday.isoformat() <= r["fecha"] <= today.isoformat()]
    mo = [r for r in sales if r["fecha"].startswith(month)]
    week_profit = sum(profit(r) for r in wk)
    month_income = sum(_num(r["precio"]) for r in mo)
    days_left = 6 - today.weekday()
    return {"semana_desde": monday.isoformat(), "ventas_semana": len(wk), "ingresos_semana": round(sum(_num(r["precio"]) for r in wk), 2),
            "ganancia_semana": round(week_profit, 2), "objetivo_semana": TARGET_WEEK,
            "faltan_semana": round(max(0.0, TARGET_WEEK - week_profit), 2), "dias_restantes": days_left,
            "mes": month, "ventas_mes": len(mo), "ingresos_mes": round(month_income, 2),
            "ganancia_mes": round(sum(profit(r) for r in mo), 2), "cuota_bot_mes": round(month_income * BOT_SHARE, 2),
            "compras_mes": round(sum(_num(r["coste"]) for r in buys if r["fecha"].startswith(month)), 2),
            "margen_medio": round(week_profit / len(wk), 2) if wk else 0.0}


def summary_text(s: dict) -> str:
    lines = [f"Settimana dal {s['semana_desde']}: {s['ventas_semana']} vendite, guadagno {s['ganancia_semana']:.2f} € "
             f"su {s['objetivo_semana']:.0f} € di obiettivo."]
    if s["faltan_semana"] > 0:
        per = s["faltan_semana"] / max(1, s["dias_restantes"] + 1)
        avg = s["margen_medio"] or 10.0
        lines.append(f"Mancano {s['faltan_semana']:.2f} € ({per:.0f} €/giorno; circa {s['faltan_semana'] / avg:.0f} "
                     f"vendite con margine medio {avg:.2f} €).")
    else:
        lines.append("Obiettivo della settimana raggiunto.")
    lines.append(f"Mese {s['mes']}: incassi {s['ingresos_mes']:.2f} €, guadagno {s['ganancia_mes']:.2f} €, "
                 f"acquisti {s['compras_mes']:.2f} €. Quota per il bot (18 % degli incassi): {s['cuota_bot_mes']:.2f} €.")
    return "\n".join(lines)


_JSON = re.compile(r"\{.*\}", re.S)


def listing(articulo: str, estado: str = "", notas: str = "", coste: float = 0.0, llm: Any = None,
            model: str = "chat:fast", lang: str = "italiano") -> dict:
    """Título, descripción y hashtags para Vinted. El precio NO lo inventa la IA: regla fija desde el coste."""
    precio = {"minimo": round(coste * 2, 2), "sugerido": round(coste * 3, 2)} if coste > 0 else None
    if llm is not None:
        p = (f"Escribe un anuncio para Vinted en {lang} de este artículo de segunda mano. Responde SOLO JSON: "
             '{"titulo": "máx 60 caracteres, con marca, modelo y talla", "descripcion": "4-6 frases, honesta, con '
             'estado y medidas si se dan; no inventes datos", "hashtags": ["5-8 etiquetas sin #"]}. '
             f"Artículo: {articulo}. Estado: {estado or 'no indicado'}. Notas: {notas or 'ninguna'}.")
        try:
            r = llm.chat([{"role": "user", "content": p}], model=model, temperature=0.4, max_tokens=400)
            m = _JSON.search(r.text or "")
            if m:
                d = json.loads(m.group(0))
                return {"titulo": str(d.get("titulo", articulo))[:60], "descripcion": str(d.get("descripcion", "")),
                        "hashtags": [str(h).lstrip("#") for h in d.get("hashtags", [])][:8], "precio": precio,
                        "fuente": f"IA gratuita ({getattr(r, 'provider', '?')})"}
        except Exception:  # noqa: BLE001 - sin IA se usa la plantilla
            pass
    words = [w for w in re.split(r"[^\w']+", articulo.lower()) if len(w) > 2][:6]
    desc = f"{articulo}. Condizioni: {estado or 'buone'}." + (f" {notas}." if notas else "") + \
        " Spedizione rapida, chiedi pure per altre foto o misure."
    return {"titulo": articulo[:60], "descripcion": desc, "hashtags": words, "precio": precio, "fuente": "modello fisso"}


def listing_text(a: dict) -> str:
    lines = [f"TITOLO: {a['titulo']}", f"DESCRIZIONE: {a['descripcion']}",
             "HASHTAG: " + " ".join("#" + h for h in a["hashtags"])]
    if a["precio"]:
        lines.append(f"PREZZO: suggerito {a['precio']['sugerido']:.2f} €, minimo da accettare {a['precio']['minimo']:.2f} € "
                     "(regola: 3× e 2× il costo)")
    lines.append(f"({a['fuente']})")
    return "\n".join(lines)


def _llm() -> Any:
    try:
        from freelm import FreeLLM
        return FreeLLM.from_env(timeout=60, keyless="auto")
    except Exception as e:  # noqa: BLE001
        print(f"[aviso] sin IA gratuita ({type(e).__name__}): se usa la plantilla", file=sys.stderr)
        return None


def _ask(t: str) -> str:
    return input(f"  {t}: ").strip()


def menu(d: str) -> None:
    while True:
        print("\n  VINTED · 1 Acquisto  2 Vendita  3 Settimana  4 Annuncio con IA  0 Esci")
        op = _ask("Scegli")
        try:
            if op == "1":
                r = add_purchase(d, _ask("Dove (Vinted, Subito, mercatino…)"), _ask("Descrizione del lotto"),
                                 int(_ask("Numero di capi") or 1), _num(_ask("Costo totale €")))
                print(f"  Registrato: {r}")
            elif op == "2":
                r = add_sale(d, _ask("Articolo"), _num(_ask("Costo d'acquisto €")), _num(_ask("Prezzo di vendita €")),
                             _num(_ask("Spese (spedizione/imballo) €") or 0), _ask("Marca (facoltativo)"))
                print(f"  Registrato: guadagno {r['precio'] - r['coste'] - r['gastos']:.2f} €")
            elif op == "3":
                print(summary_text(summary(d)))
            elif op == "4":
                print(listing_text(listing(_ask("Articolo (marca, modello, taglia, colore)"), _ask("Condizioni"),
                                           _ask("Note (difetti, misure)"), _num(_ask("Costo d'acquisto € (facoltativo)") or 0),
                                           _llm())))
            elif op == "0":
                return
        except (ValueError, KeyboardInterrupt) as e:
            print(f"  Dato non valido ({type(e).__name__}): riprova.")


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="Asistente de compraventa en Vinted (registro + anuncios con IA gratuita)")
    ap.add_argument("--dir", help="carpeta de datos")
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("compra")
    c.add_argument("--fuente", required=True)
    c.add_argument("--descripcion", required=True)
    c.add_argument("--piezas", type=int, default=1)
    c.add_argument("--coste", type=float, required=True)
    c.add_argument("--fecha")
    v = sub.add_parser("venta")
    v.add_argument("--articulo", required=True)
    v.add_argument("--marca", default="")
    v.add_argument("--coste", type=float, required=True)
    v.add_argument("--precio", type=float, required=True)
    v.add_argument("--gastos", type=float, default=0.0)
    v.add_argument("--fecha")
    s = sub.add_parser("semana")
    s.add_argument("--send", action="store_true", help="enviarlo por Telegram / webhook")
    a = sub.add_parser("anuncio")
    a.add_argument("--articulo", required=True)
    a.add_argument("--estado", default="")
    a.add_argument("--notas", default="")
    a.add_argument("--coste", type=float, default=0.0)
    a.add_argument("--no-llm", action="store_true")
    sub.add_parser("menu")
    args = ap.parse_args(argv)
    d = data_dir(args.dir)
    if args.cmd == "compra":
        print(add_purchase(d, args.fuente, args.descripcion, args.piezas, args.coste, args.fecha))
    elif args.cmd == "venta":
        r = add_sale(d, args.articulo, args.coste, args.precio, args.gastos, args.marca, args.fecha)
        print(f"Registrato: guadagno {r['precio'] - r['coste'] - r['gastos']:.2f} €")
    elif args.cmd == "semana":
        text = summary_text(summary(d))
        print(text)
        if args.send:
            from notify import Notifier
            Notifier().send("Vinted · " + text)
    elif args.cmd == "anuncio":
        print(listing_text(listing(args.articulo, args.estado, args.notas, args.coste, None if args.no_llm else _llm())))
    else:
        menu(d)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
