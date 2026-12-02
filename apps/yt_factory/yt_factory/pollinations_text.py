"""Pollinations come provider di TESTO per freelm: un modello di classe GPT gratis e senza chiave.

Verificato 2026-12: `POST https://text.pollinations.ai/openai` (OpenAI-compatibile) risponde con un modello GPT
("openai" -> gpt-6-luna) nel tier anonimo, molto più capace dei modelli pubblici di Kilo/OVH. Con un token gratuito
(POLLINATIONS_TOKEN, lo stesso delle immagini) i limiti salgono. Vive nell'app, non nella libreria freelm, che deve
restare identica in Python e TypeScript.
"""
from __future__ import annotations

import os
from typing import Any, Dict, List

from freelm._keys import ANONYMOUS
from freelm.providers.base import Provider
from freelm.registry import ModelSpec


class PollinationsText(Provider):
    name = "pollinations"
    base_url = "https://text.pollinations.ai"
    chat_path = "/openai"
    keyless = True
    # anonimo: "1 reply every 45 seconds per IP" (verificato run #15, 2026-12) -> 1 al minuto
    TIERS: Dict[str, Dict[str, Any]] = {"free": {"rpm": 1, "rpd": None}, "token": {"rpm": 6, "rpd": None}}
    DEFAULT_MODELS = [
        ModelSpec("openai", ("chat", "large", "fast", "tools"), ctx=32000, priority=0),
    ]

    def adapt_payload(self, body: Dict[str, Any]) -> Dict[str, Any]:
        body = dict(body)
        body.pop("max_tokens", None)  # il gateway decide da sé: un tetto basso tronca le risposte dei modelli che ragionano
        return body


def pollinations_text_providers() -> List[Provider]:
    if os.environ.get("YTF_NO_POLLINATIONS_TEXT"):
        return []
    token = os.environ.get("POLLINATIONS_TOKEN") or ANONYMOUS
    return [PollinationsText(token, priority=-5, tier="token" if token != ANONYMOUS else "free")]
