"""Kilo Gateway (keyless) with a hand-picked model list instead of live discovery.

Discovery (run #15, 2026-12) put `scaledown/toolcall:free` under the "chat" alias: that model only answers with
a tool call, so every request failed with 400 and the whole studio stayed blocked. Here only the free models
verified 2026-12 to answer prose well, strongest first. nemotron-3.5-super-vl also sees images (visual QA).
"""
from __future__ import annotations

from typing import List

from freelm.providers.base import Provider
from freelm.providers.kilo import Kilo
from freelm.registry import ModelSpec

KILO_MODELS = [
    ModelSpec("nvidia/nemotron-3-ultra-550b-a55b:free", ("chat", "large", "tools"), ctx=1000000, priority=0, free=True),
    ModelSpec("baidu/ernie-5.5-flash-preview:free", ("chat", "large", "fast"), ctx=1024000, priority=1, free=True),
    ModelSpec("kilo-auto/free", ("chat", "fast"), ctx=256000, priority=2, free=True),
    ModelSpec("nvidia/nemotron-3.5-super-vl:free", ("chat", "vision"), ctx=1000000, priority=3, free=True),
    ModelSpec("nvidia/nemotron-3.5-lightning:free", ("fast",), ctx=1000000, priority=4, free=True),
]


def curate(providers: List[Provider]) -> List[Provider]:
    """Replaces the auto-discovered Kilo with the curated list (same priority)."""
    out: List[Provider] = []
    for p in providers:
        if isinstance(p, Kilo):
            p = Kilo(models=KILO_MODELS, priority=p.priority)
        out.append(p)
    return out
