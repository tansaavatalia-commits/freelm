"""Il "cervello" condiviso da tutti gli agenti: freelm (LLM gratuiti con failover) + output JSON robusto."""
from __future__ import annotations

import asyncio
import base64
import io
import json
import os
import re
from pathlib import Path
from typing import Any, Dict, Optional

from freelm import AsyncFreeLLM
from freelm.config import providers_from_env
from freelm.errors import NoProvidersAvailable
from PIL import Image

from .ghmodels import github_models_providers
from .kilo_models import curate
from .pollinations_text import pollinations_text_providers


def extract_json(text: str) -> Any:
    """Estrae il primo oggetto/array JSON da una risposta (anche dentro ```json ... ```)."""
    if not text:
        raise ValueError("risposta vuota")
    fence = re.search(r"```(?:json)?\s*(.+?)```", text, re.S)
    if fence:
        text = fence.group(1)
    start = min((i for i in (text.find("{"), text.find("[")) if i >= 0), default=-1)
    if start < 0:
        raise ValueError("nessun JSON nella risposta")
    opener = text[start]
    closer = "}" if opener == "{" else "]"
    depth, in_str, esc = 0, False, False
    for i in range(start, len(text)):
        ch = text[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
        elif ch == '"':
            in_str = True
        elif ch == opener:
            depth += 1
        elif ch == closer:
            depth -= 1
            if depth == 0:
                return json.loads(text[start : i + 1])
    raise ValueError("JSON troncato")


def _chain(model: str) -> Any:
    """"openai|chat" -> ["openai", "chat"]: catena di ripiego per una singola chiamata (freelm accetta liste)."""
    return [m.strip() for m in model.split("|") if m.strip()] if "|" in model else model


def _is_pace_limit(e: Any) -> bool:
    return getattr(e, "status", None) == 402 and "FREE_LIMIT" in str(getattr(e, "error", ""))


class Brain:
    """Un solo client freelm per tutto il sistema (sicuro su un unico event loop)."""

    def __init__(self, model: str = "chat", concurrency: int = 4, log: Optional[Any] = None):
        self.model = model
        self.log = log or (lambda *a: None)
        # timeout lungo: i modelli "reasoning" gratuiti possono pensare più di un minuto;
        # wait=True: se tutti i provider sono in raffreddamento, freelm aspetta invece di fallire
        # provider forti: Pollinations testo (GPT, gratis e senza chiave) + GitHub Models se il controllo del workflow
        # ha verificato che risponde davvero (da questo repository restituiva "OK" invece del JSON del modello)
        strong = pollinations_text_providers()
        if os.environ.get("GITHUB_MODELS_OK") == "1":
            strong += github_models_providers()
        providers = curate(providers_from_env("auto")) + strong
        self.providers = providers
        if strong:  # i modelli pubblici di Kilo/OVH sono molto più deboli: solo riserva
            for p in providers:
                if getattr(p, "keyless", False) and p not in strong:
                    p.priority = 10
        self.usage: Dict[str, int] = {}  # quale provider/modello ha risposto: diagnosi della qualità

        self.errors: Dict[str, int] = {}

        def on_event(e: Any) -> None:
            kind = getattr(e, "kind", None)
            if kind == "success":
                k = f"{getattr(e, 'provider', '?')}/{getattr(e, 'model', '?')}"
                self.usage[k] = self.usage.get(k, 0) + 1
            elif kind == "error":  # perché un provider non risponde: il primo errore di ogni tipo finisce nel log
                if _is_pace_limit(e):  # Pollinations: "1 reply every 45 seconds per IP" arriva come 402
                    self._pause(getattr(e, "provider", ""), 50.0)
                k = f"{getattr(e, 'provider', '?')} {getattr(e, 'status', '')}: {str(getattr(e, 'error', ''))[:160]}"
                if k not in self.errors:
                    self.log(f"errore provider {k}")
                self.errors[k] = self.errors.get(k, 0) + 1

        self.llm = AsyncFreeLLM(providers, timeout=240.0, wait=True, max_wait=90.0, on_event=on_event)
        self.log(f"provider LLM: {', '.join(p.name for p in providers)}")
        self.sem = asyncio.Semaphore(concurrency)  # non saturare i tier gratuiti
        self.calls = 0

    def _pause(self, provider: str, seconds: float) -> None:
        """freelm tratta ogni 402 come credito esaurito e spegne la chiave per sempre: per un limite di ritmo
        la riaccende con una pausa breve."""
        import time
        for p in self.providers:
            if p.name == provider:
                for k in p.keys:
                    k.disabled = False
                    k.model_until.clear()
                    k.cooldown_until = max(k.cooldown_until, time.monotonic() + seconds)

    async def ask(self, system: str, user: str, *, max_tokens: int = 6000, temperature: float = 0.8,
                  model: Optional[str] = None) -> str:
        """I modelli gratuiti "reasoning" spendono token a pensare: se la risposta esce vuota o troncata,
        si riprova con un budget doppio."""
        msgs = [{"role": "system", "content": system}, {"role": "user", "content": user}]
        budget = max_tokens
        async with self.sem:
            for attempt in range(3):
                self.calls += 1
                r = await self._chat_patiently(msgs, _chain(model or self.model), budget, temperature)
                choice = r.choices[0]
                out = (choice.message.content or "").strip()
                if out and choice.finish_reason != "length":
                    return out
                self.log(f"risposta {'troncata' if out else 'vuota'} ({r.model}), riprovo con piu' token")
                budget = min(budget * 2, 16000)
        if out:
            return out
        raise RuntimeError("nessuna risposta dai provider gratuiti")

    async def ask_vision(self, prompt: str, image: Path, *, schema: str, max_tokens: int = 3000) -> Optional[Dict[str, Any]]:
        """Domanda su un'immagine a un modello che vede (alias freelm "vision": GPT-4.1 / GPT-4o-mini su GitHub Models).
        None se nessun provider con vista risponde: chi chiama tratta l'immagine come non verificata."""
        try:
            with Image.open(image) as im:
                im = im.convert("RGB")
                im.thumbnail((512, 512))
                buf = io.BytesIO()
                im.save(buf, "JPEG", quality=80)
        except OSError:
            return None
        url = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
        msgs = [{"role": "user", "content": [
            {"type": "text", "text": f"{prompt}\n\nAnswer ONLY with JSON shaped like: {schema}"},
            {"type": "image_url", "image_url": {"url": url, "detail": "low"}}]}]
        async with self.sem:
            self.calls += 1
            try:
                for budget in (max_tokens, max_tokens * 2):  # risposta vuota = ha finito i token ragionando
                    r = await self._chat_patiently(msgs, "vision", budget, 0.1)
                    out = r.choices[0].message.content or ""
                    if out.strip():
                        return extract_json(out)
                return None
            except Exception:
                return None

    async def _chat_patiently(self, msgs: Any, model: str, max_tokens: int, temperature: float) -> Any:
        """Provider tutti saturi o lenti (capita sui tier gratuiti): attesa crescente e nuovo giro, fino a ~4 minuti."""
        delays = [10, 30, 60, 120]
        for i in range(len(delays) + 1):
            try:
                return await self.llm.chat(msgs, model=model, max_tokens=max_tokens, temperature=temperature)
            except NoProvidersAvailable as e:
                if i == len(delays) or "BadRequest" in str(e) and "Transient" not in str(e):
                    raise
                self.log(f"provider saturi, riprovo fra {delays[i]}s")
                await asyncio.sleep(delays[i])
        raise RuntimeError("unreachable")

    async def ask_json(self, system: str, user: str, *, schema: str, max_tokens: int = 6000,
                       model: Optional[str] = None, temperature: float = 0.8) -> Dict[str, Any]:
        """Chiede JSON; se non è valido, rimanda l'errore al modello e riprova."""
        sys_prompt = f"{system}\n\nAnswer ONLY with valid JSON (no text outside the JSON) shaped like this:\n{schema}"
        prompt, last_err = user, None
        for _ in range(3):
            raw = await self.ask(sys_prompt, prompt, max_tokens=max_tokens, model=model, temperature=temperature)
            try:
                data = extract_json(raw)
                if isinstance(data, dict):
                    return data
                return {"items": data}
            except (ValueError, json.JSONDecodeError) as e:
                last_err = e
                prompt = f"{user}\n\nYour previous answer was not valid JSON ({e}). Reply with the JSON only, shorter."
        raise RuntimeError(f"JSON non valido dopo 3 tentativi: {last_err}")

    async def aclose(self) -> None:
        await self.llm.aclose()
