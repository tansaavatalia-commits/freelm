"""Reparto art: procura un'immagine/clip per ogni scena.

Ordine di preferenza per ogni inquadratura:
1. FOTO REALE del soggetto citato (luogo, reperto, documento) con licenza libera CC0 / pubblico dominio / CC BY,
   da Openverse (Wikimedia Commons, Flickr...): lo spettatore vede la cosa vera; i crediti CC BY finiscono in descrizione;
2. clip video stock Pexels (gratis con PEXELS_API_KEY), alternate alle immagini per varietà;
3. immagine AI originale dal prompt dell'Art Director (Pollinations, gratis, senza chiave);
4. grafica astratta generata localmente (non fallisce mai).
"""
from __future__ import annotations

import asyncio
import hashlib
import io
import os
import random
import re
import time
import urllib.parse
from pathlib import Path
from typing import Any, Dict, Optional, Sequence, Tuple

import httpx
from PIL import Image, ImageDraw, ImageFilter

SIZES = {"short": (1080, 1920), "long": (1920, 1080)}
_WOMAN = re.compile(r"\b(wom[ae]n|girls?|lady|ladies|female|secretary|actress|wife|mother|daughter|she|her)\b", re.I)
_RISKY = re.compile(r"\b(young|youthful|teen(age|ager)?s?|sexy|seductive|sensual|alluring|beautiful|gorgeous|attractive|"
                    r"slim|lingerie|underwear|bikini|swimsuit|bra|nude|naked|topless|model)\b", re.I)


def safe_prompt(prompt: str) -> str:
    """Toglie le parole che spingono Flux verso immagini provocanti e veste esplicitamente le donne (il solo
    "modest clothing" in coda non bastava: Esther, "segretaria ventunenne", è uscita in biancheria)."""
    p = re.sub(r"\s{2,}", " ", _RISKY.sub("", prompt)).strip(" ,")
    # niente bambini nelle immagini AI (un bimbo in spiaggia per "una giornata al mare"): sempre adulti
    p = _CHILD.sub("adult", p)
    p = re.sub(r"\bgirls?\b", "woman", p, flags=re.I)
    if _WOMAN.search(p):
        p = f"{p}, she wears a high-necked long-sleeved blouse buttoned to the collar and a long skirt, fully covered"
    if _WOMAN.search(p) or _PERSON.search(p):  # niente ragazze-modella che fissano l'obiettivo: adulti colti sul fatto
        p = (f"{p}, ordinary-looking adults aged 35 to 60 with weathered faces, not models, candid documentary "
             "photo, not posing, not looking at the camera, everyone fully dressed in shirts and jackets")
    return p


_CHILD = re.compile(r"\b(child(ren)?|kids?|toddlers?|bab(y|ies)|little (boy|girl)s?|boys?|schoolchildren|"
                    r"minors?|teenagers?)\b", re.I)
_PERSON = re.compile(r"\b(m[ae]n|person|people|students?|crowd|adults?|he|his|workers?|scientists?|psychologists?|"
                     r"participants?|subjects?|audience|group)\b", re.I)


async def video_frame(clip: Path, out: Path) -> Optional[Path]:
    """Un fotogramma (al secondo 1) di una clip, per farla vedere al controllo visivo."""
    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        proc = await asyncio.create_subprocess_exec("ffmpeg", "-loglevel", "error", "-y", "-ss", "1", "-i", str(clip),
                                                    "-frames:v", "1", str(out), stdout=asyncio.subprocess.DEVNULL,
                                                    stderr=asyncio.subprocess.DEVNULL)
        await asyncio.wait_for(proc.wait(), timeout=60)
    except (OSError, asyncio.TimeoutError):
        return None
    return out if out.exists() and out.stat().st_size else None


_POLL_SEM: Optional[asyncio.Semaphore] = None  # il tier anonimo accetta una richiesta alla volta


def _rgb(hex_color: str) -> Tuple[int, int, int]:
    h = hex_color.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def generated_background(fmt: str, palette: Sequence[str], seed: str, out: Path) -> Path:
    """Grafica astratta (gradiente + forme sfocate), un po' più grande del video per il movimento."""
    w, h = SIZES[fmt]
    W, H = int(w * 1.15), int(h * 1.15)
    rnd = random.Random(seed)
    c1, c2, acc = (_rgb(c) for c in (palette[0], palette[1 % len(palette)], palette[-1]))
    img = Image.new("RGB", (W, H), c1)
    d = ImageDraw.Draw(img)
    for y in range(H):
        k = y / H
        d.line([(0, y), (W, y)], fill=tuple(int(c1[i] * (1 - k) + c2[i] * k) for i in range(3)))
    blobs = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    bd = ImageDraw.Draw(blobs)
    for _ in range(6):
        r = rnd.randint(W // 8, W // 3)
        x, y = rnd.randint(0, W), rnd.randint(0, H)
        col = acc if rnd.random() < 0.4 else c2
        bd.ellipse([x - r, y - r, x + r, y + r], fill=(*col, rnd.randint(40, 110)))
    blobs = blobs.filter(ImageFilter.GaussianBlur(W // 12))
    Image.alpha_composite(img.convert("RGBA"), blobs).convert("RGB").save(out, quality=92)
    return out


_HUMAN = re.compile(r"\b(wom[ae]n|girls?|lady|m[ae]n|boys?|person|people|child(ren)?|kids?|crowd|figures?|"
                    r"keepers?|workers?|students?|soldiers?|sailors?|crew|hands?|face|portrait|astronomers?|"
                    r"scientists?|investigators?|priests?|monks?|pope|king|queen)\b", re.I)
_NEG = re.compile(r",?\s*\b(?:no|without|not any|never)\s+([^,.;]+)", re.I)


def positive_prompt(prompt: str) -> tuple:
    """Toglie le clausole negative ("no people, no text"), che un modello di diffusione legge al contrario.
    Ritorna (prompt, chiedeva_nessuna_persona)."""
    empty = False
    for m in _NEG.finditer(prompt):
        if _HUMAN.search(m.group(1)) or re.search(r"\b(humans?|faces?|bodies|body)\b", m.group(1), re.I):
            empty = True
    out = re.sub(r"\s{2,}", " ", _NEG.sub("", prompt)).strip(" ,")
    if empty:  # "the object or place only, no people": via anche i sostantivi-persona rimasti
        out = re.sub(r"\s{2,}", " ", _HUMAN.sub("", out)).strip(" ,")
    return out, empty


async def ai_image(http: httpx.AsyncClient, prompt: str, style: str, fmt: str, seed: int, cache: Path) -> Optional[Path]:
    """Immagine originale da Pollinations (modello Flux). Ritaglia la filigrana in basso e porta alla risoluzione video."""
    global _POLL_SEM
    if not prompt or os.environ.get("YTF_NO_AI_IMAGES"):
        return None
    cache.mkdir(parents=True, exist_ok=True)
    head, empty = positive_prompt(safe_prompt(prompt))
    # Flux non capisce le negazioni: "no people" gli fa disegnare persone, "no text" scritte. Si descrive solo ciò che
    # c'è; la clausola sui vestiti solo se nel prompt c'è davvero una persona (prima la chiedeva per ogni tazza)
    safe = ("deserted, unoccupied, still life" if empty or not _HUMAN.search(head)
            else "fully clothed in modest everyday clothing")
    # "unbranded": una scarpa da ginnastica usciva con lo swoosh Nike (marchio altrui in un video monetizzato)
    tail = f", {safe}, generic unbranded objects, {'vertical' if fmt == 'short' else 'wide cinematic'} composition"
    # la clausola di sicurezza non deve mai cadere col taglio a 600 caratteri: si accorcia lo stile, poi il soggetto
    head = head[:420]
    full = f"{head}, {style}"[:600 - len(tail)] + tail
    out = cache / f"ai_{hashlib.sha1(f'{fmt}:{seed}:{full}'.encode()).hexdigest()[:16]}.jpg"
    if out.exists():
        return out
    gw, gh = (768, 1408) if fmt == "short" else (1408, 768)
    url = "https://image.pollinations.ai/prompt/" + urllib.parse.quote(full)
    params = {"width": gw, "height": gh + 64, "seed": seed, "model": "flux", "nologo": "true", "safe": "true"}
    if os.environ.get("POLLINATIONS_TOKEN"):  # opzionale: token gratuito = limiti più alti, niente filigrana
        params["token"] = os.environ["POLLINATIONS_TOKEN"]
    _POLL_SEM = _POLL_SEM or asyncio.Semaphore(int(os.environ.get("YTF_IMAGE_CONCURRENCY", "1")))
    # senza token il tier anonimo accetta ~1 richiesta ogni 15 s: le richieste si mettono in fila a livello di studio
    gap = float(os.environ.get("YTF_IMAGE_GAP") or (3.0 if os.environ.get("POLLINATIONS_TOKEN") else 15.0))
    delays = [10, 20, 40, 60]
    async with _POLL_SEM:
        for attempt in range(len(delays) + 1):
            wait = _LAST_CALL[0] + gap - time.monotonic()
            if wait > 0:
                await asyncio.sleep(wait)
            _LAST_CALL[0] = time.monotonic()
            try:
                r = await http.get(url, params=params, timeout=120)
            except httpx.HTTPError:
                r = None
            if r is not None and r.status_code == 200 and r.headers.get("content-type", "").startswith("image"):
                img = Image.open(io.BytesIO(r.content)).convert("RGB")
                img = img.crop((0, 0, img.width, img.height - int(img.height * 0.045)))  # via la filigrana
                w, h = SIZES[fmt]
                scale = max(w * 1.15 / img.width, h * 1.15 / img.height)
                img = img.resize((int(img.width * scale), int(img.height * scale)), Image.LANCZOS)
                img.save(out, quality=93)
                return out
            if attempt == len(delays):
                break
            retry_after = r.headers.get("retry-after", "") if r is not None else ""
            await asyncio.sleep(float(retry_after) if retry_after.replace(".", "").isdigit() else delays[attempt])
            if attempt == 1:  # prompt più corto: alcuni prompt lunghi vengono rifiutati
                url = "https://image.pollinations.ai/prompt/" + urllib.parse.quote(f"{prompt[:160]}, {style[:80]}")
    return None


_LAST_CALL = [0.0]


OPENVERSE = "https://api.openverse.org/v1/images/"
# niente CC BY-SA/NC/ND: un video monetizzato non può rispettarle
SAFE_LICENSES = "cc0,pdm,by"


async def real_photo(http: httpx.AsyncClient, query: str, fmt: str, cache: Path, pick: int = 0,
                     min_match: int = 2, exclude: Optional[set] = None) -> Optional[Dict[str, str]]:
    """Foto reale con licenza libera. Restituisce {"path", "credit"} (credit vuoto per CC0/pubblico dominio)."""
    if not query or os.environ.get("YTF_OFFLINE"):
        return None
    cache.mkdir(parents=True, exist_ok=True)
    words = query.split()
    results: list = []
    for n in dict.fromkeys([len(words), 4, 3, 2]):  # query troppo specifica = 0 risultati: si accorcia (mai a 1 parola)
        if n > len(words) or n < min(2, len(words)):
            continue
        r = await http.get(OPENVERSE, params={"q": " ".join(words[:n]), "license": SAFE_LICENSES, "page_size": 8,
                                              "mature": "false"}, headers={"User-Agent": "yt-factory/0.3"})
        if r.status_code == 200 and r.json().get("results"):
            results = r.json()["results"]
            break
    w, h = SIZES[fmt]
    key = [x.lower() for x in words if len(x) > 3]
    need = min(min_match, len(key))

    def relevant(x: Dict[str, Any]) -> bool:
        """La foto deve parlare del soggetto: almeno 2 parole chiave nel TITOLO (i tag sono troppo larghi:
        "Woolpit Steam Rally, Vintage Tractors" ha il tag Suffolk ma non c'entra coi bambini verdi)."""
        text = str(x.get("title", "")).lower()
        return sum(k in text for k in key) >= need

    good = [x for x in results if relevant(x)]
    good = [x for x in good
            if (x.get("width") or 0) >= 1000 and (x.get("height") or 0) >= 650
            and (x.get("width") or 1) / (x.get("height") or 1) < 4]  # niente banner panoramici
    for item in good[pick % max(len(good), 1):] + good[: pick % max(len(good), 1)]:
        if exclude and item["url"] in exclude:
            continue
        out = cache / f"photo_{hashlib.sha1(item['url'].encode()).hexdigest()[:16]}.jpg"
        if not out.exists():
            try:
                img_r = await http.get(item["url"], headers={"User-Agent": "yt-factory/0.3"}, timeout=60)
                if img_r.status_code != 200 or not img_r.headers.get("content-type", "").startswith("image"):
                    continue
                img = Image.open(io.BytesIO(img_r.content)).convert("RGB")
            except (httpx.HTTPError, OSError):
                continue
            scale = max(w * 1.15 / img.width, h * 1.15 / img.height)
            if scale > 1:  # foto piccola: ingrandisci (meglio un po' morbida che la grafica astratta)
                img = img.resize((int(img.width * scale) + 1, int(img.height * scale) + 1), Image.LANCZOS)
            img.save(out, quality=93)
        lic = str(item.get("license", "")).lower()
        credit = "" if lic in ("cc0", "pdm") else (
            f"\"{item.get('title', 'photo')}\" by {item.get('creator') or 'unknown'}, CC BY "
            f"{item.get('license_version', '')} ({item.get('foreign_landing_url') or item['url']})")
        if exclude is not None:
            exclude.add(item["url"])
        return {"path": str(out), "credit": credit}
    return None


async def pexels_clip(http: httpx.AsyncClient, query: str, fmt: str, cache: Path, pick: int = 0) -> Optional[Path]:
    key = os.environ.get("PEXELS_API_KEY")
    if not key or not query:
        return None
    cache.mkdir(parents=True, exist_ok=True)
    tag = hashlib.sha1(f"{fmt}:{query}".encode()).hexdigest()[:12]
    hits = sorted(cache.glob(f"{tag}_*.mp4"))
    if not hits:
        orient = "portrait" if fmt == "short" else "landscape"
        r = await http.get("https://api.pexels.com/videos/search", headers={"Authorization": key},
                           params={"query": query, "orientation": orient, "size": "medium", "per_page": 6})
        if r.status_code != 200:
            return None
        target = SIZES[fmt][1]
        for i, v in enumerate(r.json().get("videos", [])[:3]):
            files = [f for f in v.get("video_files", []) if f.get("file_type") == "video/mp4" and f.get("height")]
            if not files:
                continue
            best = min(files, key=lambda f: abs(f["height"] - target))
            p = cache / f"{tag}_{i}.mp4"
            async with http.stream("GET", best["link"]) as resp:
                if resp.status_code != 200:
                    continue
                with open(p, "wb") as fh:
                    async for chunk in resp.aiter_bytes():
                        fh.write(chunk)
            hits.append(p)
    return hits[pick % len(hits)] if hits else None
