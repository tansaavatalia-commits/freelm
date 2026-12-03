"""Orchestratore dello studio: i canali lavorano in parallelo, e dentro ogni canale più video sono in produzione
contemporaneamente. Ogni video attraversa tutti i reparti:

  INSIGHTS   lezioni dai video già pubblicati (cosa ha funzionato)
  RESEARCH   dati live (YouTube più visti + views/ora, RSS concorrenti, Google Trends, autocompletamento YouTube,
             commenti) -> Viral Deconstructor + Audience Researcher (in parallelo)
  CREATIVE   Concept Developer: concetti ORIGINALI che battono i riferimenti virali (mai copie)
             Hook Lab (8 hook) -> Audience Panel: giuria di modelli diversi vota il migliore
             Scriptwriter (Short) | Showrunner + capitoli in parallelo (video lungo)
  QUALITY    Fact Checker con fonti Wikipedia -> Retention Editor & Compliance (voto, riscritture, scarto)
  ART        Art Director -> immagini AI originali + clip stock per scena (in parallelo)
  PACKAGING  3 titoli -> scelta, descrizione, tag, hashtag, testo miniatura, primo commento
  PRODUCTION voce neurale, inquadrature dinamiche, sottotitoli pop, barra, effetti sonori
  PUBLISHING upload programmato, dichiarazione AI, miniatura, commento, controllo quota
  GROWTH     (settimanale) avanzamento monetizzazione + priorità
"""
from __future__ import annotations

import asyncio
import difflib
import json
import os
import re
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

import httpx

from . import agents as A
from . import factcheck, motion, music, notify, qc, render, trends, tts, visuals
from .config import APP_DIR, Channel, Settings
from .db import DB
from .llm import Brain
from .youtube import YouTube, YouTubeError, configured, project_of, ypp_progress


def _log(channel: str, desk: str, msg: str) -> None:
    print(f"{time.strftime('%H:%M:%S')} [{channel:<9}] {desk:<11} {msg}", flush=True)


@dataclass
class RunResult:
    channel: str
    produced: List[Dict[str, Any]] = field(default_factory=list)
    errors: List[str] = field(default_factory=list)


class Factory:
    def __init__(self, settings: Settings, *, dry_run: bool = True, brain: Optional[Brain] = None):
        self.s = settings
        self.dry_run = dry_run
        self.db = DB(settings.data_dir / "factory.sqlite")
        self.brain = brain or Brain(settings.llm_model, concurrency=6, log=lambda m: _log("*", "llm", m))
        self.render_sem = asyncio.Semaphore(settings.max_parallel_renders)
        self.quota_lock = asyncio.Lock()
        self.tz = ZoneInfo(settings.timezone)
        self.http: httpx.AsyncClient

    # ================================================================== entry point
    async def daily(self, channels: List[Channel], *, per_channel: Optional[int] = None,
                    force_long: bool = False) -> List[RunResult]:
        async with httpx.AsyncClient(timeout=60, follow_redirects=True) as self.http:
            results = await asyncio.gather(*(self._channel_day(ch, per_channel, force_long) for ch in channels))
            await notify.daily_report(self.http, list(results), log=lambda m: _log("*", "notify", m))
        _log("*", "studio", f"fatto: {sum(len(r.produced) for r in results)} video, chiamate LLM {self.brain.calls}")
        usage = getattr(self.brain, "usage", {})
        if usage:
            _log("*", "studio", "risposte per modello: " + ", ".join(f"{k} {v}" for k, v in sorted(usage.items(), key=lambda x: -x[1])))
        return list(results)

    async def close(self) -> None:
        await self.brain.aclose()
        self.db.close()

    # ================================================================== un canale
    async def _channel_day(self, ch: Channel, per_channel: Optional[int], force_long: bool) -> RunResult:
        res = RunResult(ch.id)
        today = datetime.now(self.tz).date()
        day = today.isoformat()
        try:
            jobs: List[Dict[str, Any]] = []
            want = per_channel if per_channel is not None else self.s.videos_per_day
            for i in range(self.db.count_day(ch.id, day, "short"), want):
                jobs.append({"format": "short", "slot": self.s.publish_slots[i % len(self.s.publish_slots)]})
            weekly = force_long or (self.s.weekly_long_video and today.weekday() == self.s.long_video_weekday)
            if weekly and self.db.count_day(ch.id, day, "long") == 0:
                jobs.append({"format": "long", "slot": self.s.long_video_slot})
            if not jobs:
                _log(ch.id, "studio", "quota giornaliera già raggiunta, niente da fare")
                return res
            learnings, insights = await asyncio.gather(self.analytics(ch), self.research(ch), return_exceptions=True)
            if isinstance(learnings, BaseException):
                _log(ch.id, "insights", f"saltato: {learnings}")
                learnings = ""
            if isinstance(insights, BaseException):  # senza ricerca si lavora sulla conoscenza della nicchia
                _log(ch.id, "research", f"ricerca non riuscita, proseguo senza dati live: {insights}")
                insights = {}
            concepts = await self.ideate(ch, insights, learnings, len(jobs) + 3)
            queue: asyncio.Queue = asyncio.Queue()
            for c in concepts:
                queue.put_nowait(c)
            sem = asyncio.Semaphore(self.s.max_parallel_videos)
            refill_lock, refills = asyncio.Lock(), [2]

            async def next_concept() -> Optional[Dict[str, Any]]:
                async with refill_lock:
                    if queue.empty() and refills[0] > 0:
                        refills[0] -= 1
                        _log(ch.id, "creative", "concetti finiti: nuovo brainstorming")
                        try:
                            for c in await self.ideate(ch, insights, learnings, 3):
                                queue.put_nowait(c)
                        except Exception as e:
                            _log(ch.id, "creative", f"brainstorming fallito: {e}")
                    return None if queue.empty() else queue.get_nowait()

            async def worker(job: Dict[str, Any]) -> None:
                async with sem:
                    tries = 0
                    # ogni concetto scartato brucia quota gratuita (testo e vista): oltre 6 si rimanda lo slot
                    while tries < 6 and (concept := await next_concept()) is not None:
                        tries += 1
                        try:
                            out = await self.produce(ch, concept, job["format"], job["slot"], day, insights)
                        except factcheck.SourcesUnavailable as e:  # senza fonti non si produce: si rimanda
                            res.errors.append(f"rimandato: {e}")
                            _log(ch.id, "research", f"fonti non raggiungibili, slot {job['slot']} rimandato al prossimo giro")
                            return
                        except Exception as e:  # un video fallito non ferma gli altri
                            res.errors.append(f"{concept.get('topic')}: {e}")
                            _log(ch.id, "studio", f"ERRORE su '{concept.get('topic')}': {e}")
                            continue
                        if out:
                            res.produced.append(out)
                            return
                    res.errors.append(f"concetti esauriti per uno slot {job['format']} {job['slot']}")

            await asyncio.gather(*(worker(j) for j in jobs))
            if weekly:
                await self.growth(ch)
        except Exception as e:
            res.errors.append(str(e))
            _log(ch.id, "studio", f"ERRORE canale: {e}")
        return res

    # ================================================================== insights
    async def analytics(self, ch: Channel) -> str:
        cached = self.db.latest_learning(ch.id)
        if not configured(ch):
            return cached
        vids = [v for v in self.db.videos(ch.id, "uploaded", limit=60) if v.get("youtube_id")]
        if not vids:
            return cached
        try:
            stats = await YouTube(ch, self.http).video_stats([v["youtube_id"] for v in vids])
        except (httpx.HTTPError, YouTubeError) as e:
            _log(ch.id, "insights", f"statistiche non disponibili: {e}")
            return cached
        rows = []
        for v in vids:
            s = stats.get(v["youtube_id"])
            if s:
                self.db.update_video(v["id"], views=s["viewCount"], likes=s["likeCount"],
                                     comments=s["commentCount"], stats_at=time.time())
                rows.append(f"- {s['viewCount']:>8} views {s['likeCount']:>5} likes {s['commentCount']:>4} comments | "
                            f"{v['format']} | {v['title']}")
        if len(rows) < 3:
            return cached
        out = await A.ANALYST.run(self.brain, ch, "Channel video statistics:\n" + "\n".join(rows))
        text = "\n".join(f"- {x}" for x in out.get("lessons", []))
        if text:
            self.db.add_learning(ch.id, text)
            _log(ch.id, "insights", f"{len(out.get('lessons', []))} nuove lezioni dai dati")
        return text or cached

    # ================================================================== research
    async def research(self, ch: Channel) -> Dict[str, Any]:
        report = self.db.latest_json("trends", ch.id, max_age=6 * 3600)
        if report is None:
            log = lambda m: _log(ch.id, "research", m)  # noqa: E731
            report = await trends.collect(ch, self.http, log=log)
            report["audience"] = await trends.audience(ch, self.http, report["videos"], log=log)
            self.db.save_json("trends", ch.id, report)
        aud = report.get("audience", {})
        _log(ch.id, "research", f"{len(report['videos'])} video virali, {len(report['searches'])} ricerche in crescita, "
                                f"{len(aud.get('suggestions', []))} ricerche YouTube, {len(aud.get('comments', []))} commenti")
        blue, audience = await asyncio.gather(
            A.DECONSTRUCTOR.run(self.brain, ch, f"Live trend data today:\n{A.fmt_trends(report)}\n\n"
                                                f"Niche keywords: {', '.join(ch.keywords)}"),
            A.AUDIENCE.run(self.brain, ch, f"Audience signals:\n{A.fmt_audience(aud)}"),
        )
        insights = {**blue, "audience": audience}
        _log(ch.id, "research", f"{len(blue.get('blueprints', []))} blueprint virali, "
                                f"{len(audience.get('gaps', []))} lacune del pubblico da sfruttare")
        return insights

    # ================================================================== creative
    async def ideate(self, ch: Channel, insights: Dict[str, Any], learnings: str, n: int) -> List[Dict[str, Any]]:
        recent = self.db.recent_topics(ch.id)
        task = (f"Develop {n + 2} concepts.\n\nViral blueprints and trends:\n{A.dumps({k: v for k, v in insights.items() if k != 'audience'})}"
                f"\n\nAudience research:\n{A.dumps(insights.get('audience', {}))}\n\n"
                f"Lessons from our own videos:\n{learnings or '(new channel, no data yet)'}\n\n"
                "Topics ALREADY COVERED (forbidden):\n" + "\n".join(f"- {t}" for t in recent[:60]))
        out = await A.CONCEPTS.run(self.brain, ch, task)
        items = out.get("concepts") or out.get("ideas") or out.get("items") or []
        concepts = [c for c in items if isinstance(c, dict) and c.get("topic")]
        for c in concepts:  # alcuni modelli gratuiti mettono ogni parola tra apici: 'The' 'Secret' 'City'
            c["topic"] = re.sub(r"'([^'\s]+)'", r"\1", str(c["topic"])).strip(" '\"")
        vague = [c for c in concepts if _VAGUE.search(str(c["topic"]))]  # "a famous lawsuit": nessuna voce da verificare
        concepts = [c for c in concepts if c not in vague]
        if vague:
            _log(ch.id, "creative", f"scartati {len(vague)} concetti vaghi: {'; '.join(str(c['topic'])[:50] for c in vague)}")
        fresh: List[Dict[str, Any]] = []
        # un tema generico ("The Science Behind Why We Overspend") va in fondo: prima le storie specifiche
        for c in sorted(concepts, key=lambda c: (bool(_BROAD.search(str(c["topic"]))), -_num(c.get("viral_score")))):
            if not any(_similar(c["topic"], t) for t in recent + [f["topic"] for f in fresh]):
                fresh.append(c)
        _log(ch.id, "creative", f"{len(fresh)} concetti originali (scartate {len(concepts) - len(fresh)} ripetizioni)")
        if not fresh:
            raise RuntimeError("nessun concetto nuovo generato")
        return fresh

    async def best_hook(self, ch: Channel, concept: Dict[str, Any], tag: str) -> str:
        """Hook Lab scrive 8 hook; la giuria (un giurato per modello) li vota; vince la media più alta.
        Se nessuno arriva a 6/10, secondo giro: 8 hook nuovi costruiti sulle critiche della giuria."""
        feedback, pool = "", []  # pool: (voto, hook) di tutti i giri
        for round_ in range(2):
            task = (f"Write 8 hooks for this concept:\n{A.dumps(_public(concept))}\n\n"
                    f"Every factual detail in a hook must come from these SOURCE NOTES:\n{_notes(concept)}")
            if feedback:
                task += (f"\n\nThe audience panel rejected the previous hooks: {feedback}\nWrite 8 NEW hooks: shorter "
                         f"(max 10 words), one concrete shocking detail each, a gap the viewer must close.")
            lab = await A.HOOK_LAB.run(self.brain, ch, task)
            hooks = [str(h).strip() for h in (lab.get("hooks") or lab.get("items") or []) if str(h).strip()][:8]
            if not hooks:
                break
            avg, why = await self.panel_vote(ch, concept, hooks)
            if avg is None:
                pool += [(0.0, h) for h in hooks[:1]]
                break
            pool += list(zip(avg, hooks))
            top = max(avg)
            _log(ch.id, "creative", f"{tag} giuria giro {round_ + 1}: miglior hook {top:.1f}/10")
            if top >= 6:
                break
            feedback = why or "too vague, not surprising enough"
        if not pool:
            return str(concept.get("hook") or concept.get("topic"))
        score, hook = max(pool, key=lambda x: x[0])
        _log(ch.id, "creative", f"{tag} hook scelto ({score:.1f}/10): {hook}")
        return hook

    async def panel_vote(self, ch: Channel, concept: Dict[str, Any], hooks: List[str]) -> Any:
        listing = "\n".join(f"{i}. {h}" for i, h in enumerate(hooks))

        async def juror(model: str) -> Optional[Dict[str, Any]]:
            try:
                v = await A.PANEL.run(self.brain, ch, f"Concept: {concept.get('topic')}\nHooks:\n{listing}", model=model)
            except Exception:
                return None
            scores = [_score(x) for x in v.get("scores", [])]  # alcuni giurati votano in centesimi
            return {"scores": scores, "why": str(v.get("why", ""))} if len(scores) == len(hooks) else None

        votes = [v for v in await asyncio.gather(*(juror(m) for m in self.s.panel_models)) if v]
        if not votes:
            return None, ""
        avg = [sum(v["scores"][i] for v in votes) / len(votes) for i in range(len(hooks))]
        return avg, " / ".join(v["why"] for v in votes if v["why"])

    async def write_short(self, ch: Channel, concept: Dict[str, Any], hook: str, insights: Dict[str, Any],
                          fixes: str, previous: Optional[Dict[str, Any]] = None,
                          model: Optional[str] = None) -> Dict[str, Any]:
        aud = insights.get("audience", {})
        if previous and fixes:  # revisione mirata: si corregge la bozza, non si riparte da zero
            task = (f"REVISE this draft. Apply every fix below, keep everything that works, keep the beat sheet and "
                    f"85-115 spoken words. Weave attribution into the story instead of adding disclaimers.\n"
                    f"Keep this exact first line: {hook}\nFixes:\n{fixes}\n\nDraft:\n{A.dumps(previous)}"
                    f"\n\n{GROUNDING}\n{_notes(concept)}")
            return await A.SCRIPTWRITER.run(self.brain, ch, task, model=model)
        task = (f"Write the Short.\nConcept: {A.dumps(_public(concept))}\nOpening hook (first words, verbatim): {hook}\n"
                f"Questions the audience is asking: {A.dumps(aud.get('questions', [])[:6])}\n\n{GROUNDING}\n{_notes(concept)}")
        return await A.SCRIPTWRITER.run(self.brain, ch, task, model=model)

    async def write_long(self, ch: Channel, concept: Dict[str, Any], fixes: str) -> Dict[str, Any]:
        outline = await A.SHOWRUNNER.run(self.brain, ch, f"Long video about: {A.dumps(_public(concept))}"
                                         + (f"\nFixes: {fixes}" if fixes else "") + f"\n\n{GROUNDING}\n{_notes(concept)}")
        chapters = outline.get("chapters", [])[:7]

        async def chapter(i: int, c: Dict[str, Any]) -> List[Dict[str, Any]]:
            task = (f"Write chapter {i + 1}/{len(chapters)} of a long video titled "
                    f"\"{outline.get('title_idea', concept['topic'])}\". Chapter: {A.dumps(c)}. "
                    f"This is a LONG-VIDEO chapter: ignore the Short word budget, write 170-220 spoken words, 4-6 scenes. "
                    + (f"Start with this hook verbatim: {outline.get('hook', '')}" if i == 0 else
                       "No greeting: continue the story from the previous chapter. The first line does not need a hook.")
                    + f"\n\n{GROUNDING}\n{_notes(concept)}")
            return (await A.SCRIPTWRITER.run(self.brain, ch, task)).get("scenes", [])

        parts = await asyncio.gather(*(chapter(i, c) for i, c in enumerate(chapters)))
        return {"title_idea": outline.get("title_idea", concept["topic"]), "scenes": [s for p in parts for s in p],
                "cta": ""}

    async def first_draft(self, ch: Channel, concept: Dict[str, Any], hook: str, insights: Dict[str, Any],
                          fmt: str, tag: str) -> Any:
        if fmt != "short":
            return await self.write_long(ch, concept, ""), {}
        models = self.s.writer_models or [None]
        drafts = await asyncio.gather(*(self.write_short(ch, concept, hook, insights, "", None, model=m) for m in models),
                                      return_exceptions=True)
        drafts = [d for d in drafts if isinstance(d, dict) and len(clean_scenes(d.get("scenes", []), hook)) >= 3]
        if not drafts:
            raise RuntimeError("nessuna bozza valida dagli sceneggiatori")
        if len(drafts) == 1:
            return drafts[0], {}
        reviews = await asyncio.gather(*(self.edit(ch, {**d, "scenes": clean_scenes(d["scenes"], hook)}, fmt, [],
                                                   _notes(concept)) for d in drafts))
        best = max(range(len(drafts)), key=lambda i: _score(reviews[i].get("score")))
        _log(ch.id, "creative", f"{tag} {len(drafts)} bozze in gara, vince la n.{best + 1} "
                                f"({' vs '.join(str(_score(r.get('score'))) for r in reviews)})")
        return drafts[best], reviews[best]

    async def trim(self, ch: Channel, scenes: List[Dict[str, Any]], tag: str, limit: int = 118,
                   floor: int = 88) -> List[Dict[str, Any]]:
        """Short troppo lungo: il Cutter sceglie le frasi da TOGLIERE (non può aggiungere né riscrivere); se non basta,
        via le frasi più lunghe senza cifre. Prima frase (hook) e ultima (chiusura) restano sempre."""
        sents = [(si, x) for si, sc in enumerate(scenes) for x in _SENT_END.split(str(sc.get("text", "")).strip()) if x]
        words = sum(len(x.split()) for _, x in sents)
        if words <= limit or len(sents) < 4:
            return scenes
        keep = set(range(len(sents)))
        try:
            numbered = "\n".join(f"{k}. ({len(x.split())} words) {x}" for k, (_, x) in enumerate(sents))
            r = await A.CUTTER.run(self.brain, ch, f"Total: {words} words. Target: {floor}-{limit} words "
                                                   f"(never below {floor}).\n{numbered}")
            for k in r.get("delete") or []:
                k = int(_num(k))
                if 0 < k < len(sents) - 1:
                    keep.discard(k)
            if sum(len(sents[k][1].split()) for k in keep) < floor:  # 157 -> 74: resta uno scheletro, non una storia
                keep = set(range(len(sents)))
        except Exception:  # noqa: BLE001 - il taglio deterministico qui sotto basta comunque
            pass

        def total() -> int:
            return sum(len(sents[k][1].split()) for k in keep)
        while total() > limit and len(keep) > 4:
            mid = [k for k in keep if 0 < k < len(sents) - 1]
            k = max(mid, key=lambda k: (not re.search(r"\d", sents[k][1]), len(sents[k][1].split())))
            if total() - len(sents[k][1].split()) < floor - 15:
                break
            keep.discard(k)
        out: List[Dict[str, Any]] = []
        for si, sc in enumerate(scenes):
            text = " ".join(x for k, (sj, x) in enumerate(sents) if sj == si and k in keep)
            if text:
                chip = str(sc.get("on_screen") or "")
                out.append({**sc, "text": text, "on_screen": chip if _numbers_spoken(chip, text) else ""})
        _log(ch.id, "quality", f"{tag} tagliato: {words} -> {total()} parole")
        return out

    async def edit(self, ch: Channel, script: Dict[str, Any], fmt: str, facts: List[Dict[str, Any]],
                   notes: str = "") -> Dict[str, Any]:
        spoken = " ".join(str(x.get("text", "")) for x in script.get("scenes", []))
        return await A.EDITOR.run(self.brain, ch, f"Format: {fmt}\nWord count: {len(spoken.split())}\n"
                                                  f"Script:\n{A.dumps(script)}\n\nFact-check results:\n{A.dumps(facts)}\n\n"
                                                  f"SOURCE NOTES (any claim not supported here is a factual error to remove):\n"
                                                  f"{notes or '(none)'}")

    # ================================================================== quality
    async def fact_check(self, ch: Channel, script: Dict[str, Any], tag: str, notes: str = "") -> Optional[List[Dict[str, Any]]]:
        """None = la verifica non è riuscita a girare: per chi chiama vale come "non verificato", mai come "ok"."""
        spoken = " ".join(str(s.get("text", "")) for s in script.get("scenes", []))
        try:
            claims = (await A.FACT_EXTRACT.run(self.brain, ch, f"Script:\n{spoken}")).get("claims", [])
            if not claims:
                return []
            # con le fonti già raccolte si verifica su quelle: decine di ricerche in meno (e niente limiti di Wikipedia)
            sourced = [{"claim": c.get("claim", "")} for c in claims[:12]] if notes else \
                await factcheck.gather_sources(self.http, claims)
            verdict = await A.FACT_JUDGE.run(self.brain, ch, f"Claims:\n{A.dumps(sourced)}\n\n"
                                                             f"Encyclopedia source notes:\n{notes[:12000] or '(none)'}",
                                             model="openai|large")
        except Exception as e:
            _log(ch.id, "quality", f"{tag} fact-check non riuscito ({e}): lo script non può essere approvato")
            return None
        results = [r for r in verdict.get("results", []) if isinstance(r, dict)]
        bad = [r for r in results if r.get("verdict") == "false"]
        unv = [r for r in results if r.get("verdict") == "unverified"]
        _log(ch.id, "quality", f"{tag} fact-check: {len(results)} affermazioni, {len(bad)} false, {len(unv)} senza fonte")
        return results

    # ================================================================== un video, dal concetto all'upload
    async def produce(self, ch: Channel, concept: Dict[str, Any], fmt: str, slot: str, day: str,
                      insights: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        vid = self.db.add_video(ch.id, day, fmt, concept["topic"])
        tag = f"#{vid} {fmt}"
        _log(ch.id, "creative", f"{tag} concetto: {concept['topic']}  (meglio perché: {concept.get('upgrade', '-')})")
        # fonti prima di scrivere: niente fonti = niente video (meglio scartare che inventare)
        try:
            # prima la voce esatta indicata dall'ideatore; la ricerca a parole chiave solo come ripiego
            notes = await factcheck.article_notes(self.http, str(concept.get("wiki_title") or ""))
            exact = bool(notes)
            if not notes:
                notes = await factcheck.research_notes(self.http, str(concept.get("search_query") or concept["topic"]),
                                                       ch.language, pages=3 if fmt == "long" else 2)
        except factcheck.SourcesUnavailable:
            self.db.update_video(vid, status="failed", error="fonti non raggiungibili")
            raise
        if not notes and not os.environ.get("YTF_OFFLINE"):
            self.db.update_video(vid, status="rejected", error="nessuna fonte trovata")
            _log(ch.id, "research", f"{tag} SCARTATO: nessuna fonte affidabile per questo concetto")
            return None
        query = str(concept.get("search_query") or "")
        if notes and not exact and not factcheck.notes_on_topic(notes, query, str(concept["topic"])):
            # secondo tentativo col nome proprio del concetto ("Taos Hum", "Kensington Runestone"): la ricerca a frase
            # intera porta spesso a voci vicine ma sbagliate (Mantra, Humsaya)
            name = factcheck.proper_name(str(concept["topic"]))
            if name and name.lower() != query.lower():
                try:
                    alt = await factcheck.research_notes(self.http, name, ch.language, pages=3 if fmt == "long" else 2)
                except factcheck.SourcesUnavailable:
                    alt = ""
                if alt and factcheck.notes_on_topic(alt, name, str(concept["topic"])):
                    notes = alt
        if notes and not exact and not factcheck.notes_on_topic(notes, query, str(concept["topic"])) and \
                not factcheck.notes_on_topic(notes, factcheck.proper_name(str(concept["topic"])), str(concept["topic"])):
            self.db.update_video(vid, status="rejected", error="fonti fuori tema")
            _log(ch.id, "research", f"{tag} SCARTATO: le fonti trovate parlano d'altro ({', '.join(factcheck.source_titles(notes))})")
            return None
        concept = {**concept, "_notes": notes}
        _log(ch.id, "research", f"{tag} fonti raccolte: {', '.join(factcheck.source_titles(notes))}")
        if notes:  # lo Story Miner riduce le fonti ai fatti migliori, ognuno con la sua citazione
            try:
                story = await A.STORY_MINER.run(self.brain, ch, f"Concept: {A.dumps(_public(concept))}\n\nSOURCE NOTES:\n{notes}")
                facts = [f for f in story.get("facts", []) if isinstance(f, dict) and f.get("fact")]
                verified = [f for f in facts if factcheck.quote_in_notes(str(f.get("quote", "")), notes)]
                _log(ch.id, "research", f"{tag} citazioni verificate nelle fonti: {len(verified)}/{len(facts)}")
                if len(verified) < 3:  # la "storia" non è nelle fonti: è inventata
                    self.db.update_video(vid, status="rejected", error="storia non supportata dalle fonti")
                    _log(ch.id, "research", f"{tag} SCARTATO: le fonti non sostengono questa storia")
                    return None
                story = {**story, "facts": verified}
                facts = verified
                if len(facts) >= 3:
                    # se le fonti raccontano un'altra storia, titolo e packaging devono seguire quella, non l'idea iniziale
                    concept = {**concept, "_story": story, "topic": str(story.get("angle") or concept["topic"])[:160],
                               "original_topic": concept["topic"], "angle": story.get("angle", concept.get("angle")),
                               "twist": story.get("twist", concept.get("twist")),
                               "payoff": story.get("payoff", concept.get("payoff"))}
                    _log(ch.id, "research", f"{tag} storia: {story.get('angle', '')}  | colpo di scena: {story.get('twist', '')}")
            except Exception as e:
                _log(ch.id, "research", f"{tag} story miner non disponibile: {e}")
        hook = await self.best_hook(ch, concept, tag) if fmt == "short" else ""
        fixes, review, facts = "", {}, []
        # prima stesura: più sceneggiatori (modelli diversi) in parallelo, il caporedattore sceglie la migliore
        script, review = await self.first_draft(ch, concept, hook, insights, fmt, tag)
        best: Optional[tuple] = None  # (voto, script, review, facts): una revisione può peggiorare, si tiene il meglio
        for attempt in range(self.s.max_rewrites + 1):
            if attempt:
                script = await (self.write_short(ch, concept, hook, insights, fixes, script, model="openai|chat") if fmt == "short"
                                else self.write_long(ch, concept, fixes))
                review = {}
            script["scenes"] = clean_scenes(script.get("scenes", []), hook)
            if fmt == "short":  # chi riscrive allunga (142 -> 170 parole): si taglia togliendo frasi, mai aggiungendo
                script["scenes"] = await self.trim(ch, script["scenes"], tag)
            if len(script["scenes"]) < 3:
                fixes = "The script must have at least 6 beats with spoken text."
                continue
            checked = await self.fact_check(ch, script, tag, _notes(concept))
            facts = checked or []
            # con le fonti davanti, "non verificabile" significa quasi sempre "inventato"
            wrong = [f for f in facts if f.get("verdict") == "false" or (_notes(concept) and f.get("verdict") == "unverified")]
            if checked is None:
                wrong.append({"claim": "fact-check not executed", "verdict": "false", "fix": "keep only facts from the notes"})
            if concept.get("_notes"):  # controllo deterministico: ogni cifra detta deve stare nelle fonti
                spoken = " ".join(str(x["text"]) for x in script["scenes"])
                for n in factcheck.numbers_not_in_notes(spoken, str(concept["_notes"])):
                    wrong.append({"claim": f"the number '{n}'", "verdict": "false",
                                  "fix": f"'{n}' is not in the sources: remove it or use an exact number from the notes"})
                if any(w["claim"].startswith("the number") for w in wrong):
                    _log(ch.id, "quality", f"{tag} cifre senza fonte: {', '.join(w['claim'][11:] for w in wrong if w['claim'].startswith('the number'))}")
            spoken = " ".join(str(x.get("text", "")) for x in script["scenes"])
            for line in _meta_lines(spoken):  # il pubblico sente la storia, non il nostro fact-checking
                wrong.append({"claim": line, "verdict": "false",
                              "fix": "delete this line: never talk about sources, records or what is (not) established"})
            for line in _cliches(spoken):  # "Debate continues to this day": riempitivo che non dice niente
                wrong.append({"claim": line, "verdict": "false", "soft": True,
                              "fix": "delete this filler cliché or replace it with a concrete detail from the notes"})
            for bit in _spelled_numbers(spoken):
                wrong.append({"claim": bit, "verdict": "false", "soft": True,
                              "fix": "write numbers, years and units as digits/symbols (1977, 345 kV) or drop the jargon"})
            for a, b in _repeats([str(x.get("text", "")) for x in script["scenes"]]):
                wrong.append({"claim": f"'{b}' repeats '{a}'", "verdict": "false", "soft": True,
                              "fix": "say each fact once: delete the repeated line and use the time for the next beat"})
            words = len(spoken.split())
            if fmt == "short" and words > 125:
                wrong.append({"claim": f"{words} spoken words", "verdict": "false", "soft": True,
                              "fix": "cut to 85-115 spoken words: drop the weakest beats, keep hook, twist and payoff"})
            bad = [w for w in wrong if not w.get("soft") and w.get("claim") != "fact-check not executed"]
            cut = _excise(script["scenes"], [str(w.get("claim", "")) for w in bad]) if bad else None
            if cut and len(bad) == len([w for w in wrong if not w.get("soft")]):
                # un copione da 9/10 non si butta per una frase senza fonte: si toglie la frase, non si riscrive
                script["scenes"], n = cut
                wrong = [w for w in wrong if w.get("soft") and not str(w.get("claim", "")).endswith("spoken words")]
                review = {}
                _log(ch.id, "quality", f"{tag} tolte {n} frasi non verificate invece di riscrivere")
            if not review or wrong:
                review = await self.edit(ch, script, fmt, facts, _notes(concept))
            soft = [w for w in wrong if w.get("soft")]
            if soft:  # difetti di forma (troppe parole, numeri in lettere): si correggono, ma non squalificano
                _log(ch.id, "quality", f"{tag} da sistemare: {'; '.join(str(w['claim'])[:40] for w in soft)}")
            hard = [w for w in wrong if not w.get("soft")]
            score = _score(review.get("score"))
            _log(ch.id, "quality", f"{tag} voto {score}/10 (guarderei fino alla fine: {review.get('watch_to_end', '?')}), "
                                   f"verdetto {review.get('verdict')}, rischio {review.get('factual_risk')}")
            if review.get("verdict") == "reject" and review.get("policy_issues"):
                self.db.update_video(vid, status="rejected", data={"script": script, "review": review})
                _log(ch.id, "quality", f"{tag} SCARTATO: {review.get('policy_issues')}")
                return None
            if not hard and (best is None or score > best[0]):
                best = (score, json.loads(json.dumps(script)), review, facts)
            good = score >= self.s.min_quality_score and review.get("verdict") != "rewrite"
            if good and not wrong:
                break
            if attempt == self.s.max_rewrites and best and best[0] >= self.s.min_quality_score:  # un 6/10 non va in onda: meglio un altro concetto
                score, script, review, facts = best
                _log(ch.id, "quality", f"{tag} tengo la versione migliore ({score}/10)")
                break
            fixes = "\n".join(f"- {f}" for f in review.get("fixes", [])[:4])
            fixes += "".join(f"\n- {'FALSE' if w.get('verdict') == 'false' else 'UNSOURCED (invented?)'} CLAIM: "
                             f"'{w.get('claim')}' -> {w.get('fix') or 'remove it or replace it with a fact from the notes'}"
                             for w in wrong)
            fixes = fixes.strip() or "- stronger hook, more concrete details, a clearer twist"
            _log(ch.id, "quality", f"{tag} revisione {attempt + 1}")
        else:
            self.db.update_video(vid, status="rejected", data={"script": script, "review": review, "facts": facts})
            _log(ch.id, "quality", f"{tag} SCARTATO: qualità insufficiente dopo le revisioni")
            return None
        _log(ch.id, "quality", f"{tag} script approvato ({len(' '.join(x['text'] for x in script['scenes']).split())} parole)")

        # ------------------------------------------------ art + packaging (in parallelo)
        # una "scena" per frase: ogni frase avrà la sua immagine, che cambia quando la voce passa alla frase dopo
        script["scenes"] = split_beats(script["scenes"])
        scene_list = "\n".join(f"{i}. {s['text']}" for i, s in enumerate(script["scenes"]))
        art, seo, mo = await asyncio.gather(
            A.ART_DIRECTOR.run(self.brain, ch, f"Visual style: {ch.visual_style}\nScenes:\n{scene_list}"),
            A.PACKAGING.run(self.brain, ch, f"Format: {fmt}\nScript:\n{A.dumps(script)}"),
            A.MOTION_DESIGNER.run(self.brain, ch, f"Scenes:\n{scene_list}") if motion.available() else _none(),
            return_exceptions=True,
        )
        for name, val in (("art", art), ("seo", seo)):
            if isinstance(val, BaseException):
                raise val
        art["cards"] = self.validate_cards(ch, script["scenes"], mo if isinstance(mo, dict) else {}, tag)
        title = str(seo.get("title") or (seo.get("titles") or [None])[0] or script.get("title_idea") or concept["topic"])[:100]
        self.db.update_video(vid, status="scripted", title=title, data={
            "concept": _public(concept), "hook": hook, "script": script, "review": review, "facts": facts, "art": art, "seo": seo})
        _log(ch.id, "packaging", f"{tag} titolo: {title}")

        video, thumb, meta = await self.build_video(ch, vid, fmt, day, slot, script, art, seo, title, hook, concept, tag)
        description = meta["description"]

        # ------------------------------------------------ pubblicazione
        result = {"id": vid, "channel": ch.id, "format": fmt, "title": title, "file": str(video), "youtube_id": None}
        if not meta["qc"]["ok"]:
            _log(ch.id, "publishing", f"{tag} NON pubblicabile: il controllo qualità l'ha bloccato")
            return None
        if self.dry_run or not configured(ch):
            why = "dry-run" if self.dry_run else "credenziali YouTube non configurate"
            _log(ch.id, "publishing", f"{tag} non caricato ({why}): pronto per upload manuale")
            return result
        publish_at = self.publish_time(day, slot)
        async with self.quota_lock:
            project = project_of(ch)
            if self.db.quota_used(project, day) + self.s.upload_quota_cost > self.s.daily_quota:
                _log(ch.id, "publishing", f"{tag} quota API esaurita oggi: resta in coda (data/videos)")
                return result
            self.db.spend_quota(project, day, self.s.upload_quota_cost)
        yt = YouTube(ch, self.http)
        privacy = "private" if self.s.privacy_mode == "private" else "public"
        yid = await yt.upload(video, title=title, description=description, tags=list(seo.get("tags", [])),
                              category_id=ch.category_id, language=ch.language, privacy=privacy,
                              publish_at=publish_at if self.s.privacy_mode == "schedule" else None)
        self.db.update_video(vid, status="uploaded", youtube_id=yid, publish_at=publish_at)
        result["youtube_id"] = yid
        _log(ch.id, "publishing", f"{tag} caricato https://youtu.be/{yid} (uscita {publish_at})")
        for step, coro in (("miniatura", yt.set_thumbnail(yid, thumb) if fmt == "long" else None),
                           ("commento", yt.comment(yid, meta["pinned_comment"]) if meta["pinned_comment"] else None)):
            if coro is None:
                continue
            try:
                await coro
            except (YouTubeError, httpx.HTTPError) as e:
                _log(ch.id, "publishing", f"{tag} {step} saltato: {e}")
        return result

    async def build_video(self, ch: Channel, vid: int, fmt: str, day: str, slot: str, script: Dict[str, Any],
                          art: Dict[str, Any], seo: Dict[str, Any], title: str, hook: str, concept: Dict[str, Any],
                          tag: str) -> Any:
        """Reparti art + produzione: immagini, voce, montaggio, miniatura, metadati. Usato anche da `rerender`."""
        script = json.loads(json.dumps(script))  # la CTA si aggiunge a una copia: lo script salvato resta pulito
        out_dir = self.s.data_dir / "videos" / ch.id / day
        out_dir.mkdir(parents=True, exist_ok=True)
        stem = f"{vid:05d}_{fmt}"
        assets = await self.acquire_assets(ch, script["scenes"], art, fmt, vid)
        n_photo = sum(1 for a in assets if a.get("photo"))
        n_ai = sum(1 for a in assets if (a.get("image") and not a.get("photo")) or a.get("image2"))
        n_stock = sum(1 for a in assets if a.get("stock"))
        _log(ch.id, "art", f"{tag} {n_photo} foto reali, {n_ai} immagini AI originali, {n_stock} clip stock")
        credits = list(dict.fromkeys(a["credit"] for a in assets if a.get("credit")))

        # ------------------------------------------------ produzione
        cta = str(script.get("cta", "")).strip()
        last = str(script["scenes"][-1]["text"]).strip() if script.get("scenes") else ""
        if cta and (last.endswith("?") or any(w in last.lower() for w in ("comment", "comment", "scrivi", "follow", "segui", "iscriv", "subscribe"))):
            cta = ""  # il finale ha già la sua domanda/chiamata: niente doppione
            script["scenes"][-1]["text"] = f"{script['scenes'][-1]['text']} {cta}"
        spoken = " ".join(str(s["text"]).strip() for s in script["scenes"])
        audio = out_dir / f"{stem}.mp3"
        words = await tts.synthesize(spoken, ch.voice, audio, rate=ch.voice_rate)
        _log(ch.id, "production", f"{tag} voce pronta ({words[-1].end:.0f}s, {len(words)} parole)")
        video = out_dir / f"{stem}.mp4"
        track = await music.pick_track(self.http, ch.music_queries, words[-1].end + 1.0, self.s.data_dir / "media",
                                       seed=vid, local_dir=APP_DIR / "assets" / "music")
        async with self.render_sem:
            await render.render(scenes=script["scenes"], words=words, audio=audio, out=video, fmt=fmt,
                                palette=ch.palette, workdir=out_dir / f"{stem}_work", assets=assets,
                                shot_seconds=self.s.shot_seconds, music_dir=APP_DIR / "assets" / "music",
                                ambient=ch.ambient, music_track=track,
                                cards={int(k): v for k, v in (art.get("cards") or {}).items()},
                                public_dir=self.s.data_dir / "media", log=lambda m: _log(ch.id, "production", f"{tag} {m}"))
        audio.unlink(missing_ok=True)
        first_img = next((a["image"] for a in assets if a.get("image")), None)
        thumb = render.thumbnail(str(seo.get("thumbnail_text") or title), ch.palette, out_dir / f"{stem}.png", stem,
                                 background=first_img)
        abstract = sum(1 for a in assets if a.get("image") is None and a.get("stock") is None) / max(len(assets), 1)
        report = await asyncio.to_thread(qc.inspect, video, fmt, words[-1].end + 0.35, abstract)
        _log(ch.id, "qc", f"{tag} {'OK' if report['ok'] else 'BLOCCATO'}"
                          + "".join(f" | {i['issue']}" for i in report["issues"]) + f" | musica: {track.name if track else 'sintetica'}")
        description = self.description(ch, seo, fmt, credits)
        meta = {"title": title, "titles": seo.get("titles", []), "description": description,
                "tags": seo.get("tags", []), "pinned_comment": seo.get("pinned_comment", ""), "format": fmt,
                "slot": slot, "hook": hook, "concept": _public(concept), "qc": report,
                "script_text": [str(x.get("text", "")) for x in script.get("scenes", [])],
                "sources": factcheck.source_titles(str(concept.get("_notes") or "")),
                "verified_facts": [f.get("fact") for f in (concept.get("_story") or {}).get("facts", [])]}
        (out_dir / f"{stem}.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
        self.db.update_video(vid, status="rendered" if report["ok"] else "failed",
                             error=None if report["ok"] else "controllo qualità: " + "; ".join(
                                 i["issue"] for i in report["issues"] if i["level"] == "blocking"), file=str(video))
        _log(ch.id, "production", f"{tag} video pronto: {video.relative_to(self.s.data_dir)} ({render.duration(video):.0f}s)")

        return video, thumb, meta

    async def rerender(self, vid: int) -> Path:
        """Rimonta un video già scritto (es. dopo aver migliorato immagini o montaggio) senza richiamare gli agenti."""
        v = self.db.video(vid)
        if not v or not v["data"].get("script"):
            raise SystemExit(f"video #{vid} non trovato o senza script")
        ch = self.s.channel(v["channel"])
        d = v["data"]
        async with httpx.AsyncClient(timeout=60, follow_redirects=True) as self.http:
            video, _, _ = await self.build_video(ch, vid, v["format"], v["day"], d.get("slot", "12:30"), d["script"],
                                                 d.get("art", {}), d.get("seo", {}), v["title"] or v["topic"],
                                                 d.get("hook", ""), d.get("concept", {"topic": v["topic"]}),
                                                 f"#{vid} {v['format']}")
        return video

    def validate_cards(self, ch: Channel, scenes: List[Dict[str, Any]], mo: Dict[str, Any], tag: str) -> Dict[str, Any]:
        """Card del Motion Designer verificate sul testo di ogni scena (prima e ultima scena restano immagini:
        l'hook e il finale devono avere la massima forza visiva)."""
        out: Dict[str, Any] = {}
        for c in mo.get("cards", []) if isinstance(mo.get("cards"), list) else []:
            i = int(_num(c.get("scene"))) if isinstance(c, dict) else -1
            if 0 < i < len(scenes) - 1 and str(i) not in out and len(out) < 3:
                v = motion.validate(c, str(scenes[i].get("text", "")))
                if v:
                    out[str(i)] = v
        if mo:
            _log(ch.id, "art", f"{tag} grafiche animate approvate: {len(out)} ({', '.join(c['kind'] for c in out.values()) or '-'})")
        return out

    async def acquire_assets(self, ch: Channel, scenes: List[Dict[str, Any]], art: Dict[str, Any], fmt: str,
                             vid: int) -> List[Dict[str, Any]]:
        """Per scena: foto reale (se c'è un soggetto reale), immagine AI originale, clip stock — tutto in parallelo."""
        shots = {int(_num(s.get("scene"))): s for s in art.get("shots", []) if isinstance(s, dict)}
        cache = self.s.data_dir / "media"

        async def one(i: int, scene: Dict[str, Any]) -> Dict[str, Any]:
            spec = shots.get(i, {})
            prompt = str(spec.get("image_prompt") or scene.get("text", ""))[:400]
            if not _about_people(str(scene.get("text", ""))):
                # la frase non parla di persone: Flux altrimenti ci mette una ragazza-modella (la commessa per
                # "a credit card only works if stores accept it")
                prompt = re.sub(_PEOPLE, "", prompt)[:300] + ", the object or place only, empty scene, no people"
            pq = str(spec.get("photo_query") or "")
            named = _names_in(pq, str(scene.get("text", "")))
            photo, img, stock = await asyncio.gather(
                visuals.real_photo(self.http, pq if named else "", fmt, cache, pick=i),
                visuals.ai_image(self.http, prompt, ch.visual_style, fmt, vid * 100 + i, cache)
                if self.s.ai_images else _none(),
                visuals.pexels_clip(self.http, str(spec.get("stock_query") or ""), fmt, cache / "stock", pick=vid + i),
                return_exceptions=True)
            photo = photo if isinstance(photo, dict) else None
            img = img if isinstance(img, Path) else None
            main = Path(photo["path"]) if photo else img
            return {"image": main, "image2": img if photo else None,
                    "stock": stock if isinstance(stock, Path) else None,
                    "photo": bool(photo), "credit": photo["credit"] if photo else ""}

        assets = list(await asyncio.gather(*(one(i, s) for i, s in enumerate(scenes))))
        # scene rimaste senza immagine (servizio AI saturo): foto reale CC0 sul tema della scena, prima di copiare
        used: set = set()
        for i, a in enumerate(assets):
            if a.get("image") is None and a.get("stock") is None:
                q = str(shots.get(i, {}).get("stock_query") or "")
                try:
                    p = await visuals.real_photo(self.http, q, fmt, cache, pick=i, min_match=1, exclude=used)
                except httpx.HTTPError:
                    p = None
                if p:
                    a.update(image=Path(p["path"]), photo=True, credit=p["credit"])
        seen: set = set()
        for a in assets:  # la stessa foto in più scene stanca: dalla seconda volta si usa l'immagine AI della scena
            if a.get("photo"):
                if a["image"] in seen:
                    a.update(image=a.get("image2"), image2=None, photo=False, credit="")
                else:
                    seen.add(a["image"])
        await self.visual_qa(ch, scenes, shots, assets, fmt, vid)
        return fill_gaps(assets)

    async def visual_qa(self, ch: Channel, scenes: List[Dict[str, Any]], shots: Dict[int, Dict[str, Any]],
                        assets: List[Dict[str, Any]], fmt: str, vid: int) -> None:
        """Reparto controllo visivo: un modello che VEDE confronta ogni immagine con la frase detta in quel momento.
        Se non corrisponde: la foto reale lascia il posto all'immagine AI, l'immagine AI viene rifatta con un prompt
        letterale. Senza un modello con vista il controllo si salta (e lo si dice nel log)."""
        ask = getattr(self.brain, "ask_vision", None)
        if ask is None or not self.s.ai_images:
            return
        sem = asyncio.Semaphore(3)
        stats = {"ok": 0, "fixed": 0, "unchecked": 0, "removed": 0}
        down = [False]  # modello con vista esaurito: inutile aspettarlo per ogni immagine
        misses: List[str] = []
        cache = self.s.data_dir / "media"

        async def verdict(img: Path, line: str, subject: str) -> Optional[Dict[str, Any]]:
            async with sem:
                if down[0]:
                    return None
                v = await ask(f'Narration line heard while this image is on screen: "{line}"\n'
                              f'It should show: {subject or "what the line describes"}.\n'
                              "Does the image clearly show what the line is about (subject, era, action; people of the right sex, age "
                              "and period clothing; relatives such as a husband and wife are both adults)? Be strict: "
                              "generic mood images, wrong era or unrelated objects are NOT a match, and neither is a random "
                              "person (a model-like young woman, a stranger posing) when the line is not about that person. "
                              "graphic = it shows corpses, wounds, blood or gore. revealing = a person (man or woman) is nude, shirtless, bare-chested, topless, in underwear "
                              "or swimwear, shows bare shoulders/cleavage or poses suggestively. garbled_text = it shows large "
                              "fake or misspelled writing (AI gibberish on paper, signs, screens).",
                              img, schema=A.VISUAL_QA_SCHEMA)
            if not isinstance(v, dict):
                down[0] = True
                return None
            return v

        def unsafe(v: Dict[str, Any]) -> bool:
            return any(v.get(k) in (True, "true", "yes") for k in ("graphic", "revealing"))

        def intruder(v: Dict[str, Any], line: str, subject: str) -> bool:
            """Persone in un'immagine di una frase che non parla di persone (la ragazza dai capelli rossi per
            "ossido di ferro: in pratica, ruggine"): anche se il modello con vista dice "match", non va in onda."""
            return bool(_PEOPLE.search(str(v.get("shows") or ""))) and not _about_people(line)

        def passes(v: Dict[str, Any], line: str = "", subject: str = "", photo: bool = False) -> bool:
            bad = unsafe(v) or v.get("garbled_text") in (True, "true", "yes")
            if intruder(v, line, subject):  # anche una foto vera: due signore su "più l'aria è umida" restano estranee
                return False
            return v.get("match") in (True, "true", "yes") and not bad

        async def check(i: int, a: Dict[str, Any]) -> None:
            img = a.get("image")
            if img is None:
                return
            line = str(scenes[i].get("text", ""))
            subject = str(shots.get(i, {}).get("subject") or "")
            v = await verdict(Path(img), line, subject)
            if v is None:
                stats["unchecked"] += 1
                return
            if passes(v, line, subject, bool(a.get("photo"))):
                stats["ok"] += 1
                good.add(i)
                return
            if a.get("photo") and a.get("image2"):  # foto reale fuori tema: c'è già l'immagine AI della frase
                a.update(image=a["image2"], image2=None, photo=False, credit="")
                stats["fixed"] += 1
                return
            # fino a due rifacimenti, ognuno RIVERIFICATO: il secondo mostra solo l'oggetto o il luogo, senza persone
            for attempt in range(2):
                fix = str(v.get("fix_prompt") or shots.get(i, {}).get("image_prompt") or line)[:360]
                if attempt == 1 or not _about_people(line):
                    fix = f"{subject or line}"[:300] + ", the object or place only, no people"
                fix += ", calm and intact, plain unmarked surfaces"  # mai negazioni: Flux disegna ciò che nomini
                new = await visuals.ai_image(self.http, fix, ch.visual_style, fmt, vid * 100 + i + 5000 + attempt * 1000,
                                             cache)
                if not new:
                    continue
                v2 = await verdict(Path(new), line, subject)
                if v2 is None or passes(v2, line, subject):
                    a.update(image=new, photo=False, credit="")
                    stats["fixed"] += 1
                    if v2 is not None:
                        good.add(i)
                    return
                v = v2
            if unsafe(v):  # un'immagine sanguinosa o provocante non va in onda: meglio quella della scena vicina
                a.update(image=None, image2=None, photo=False, credit="")
                stats["removed"] += 1
                return
            stats["failed"] = stats.get("failed", 0) + 1
            # quasi giusta (bocciata "Older man in suit at podium" per il senatore Coburn): resta la sua immagine,
            # che è comunque in tema; solo un'immagine estranea alla frase cede il posto alla scena vicina
            want = {w[:5] for w in _norm(f"{line} {subject}").split() if len(w) > 3}  # radice: senator ~ senate
            shows = str(v.get("shows") or "")
            if intruder(v, line, subject) and not a.get("photo"):
                # una ragazza-modella comparsa dal nulla ("le ondulazioni dell'oceano"): via, meglio la scena vicina
                a.update(image=None, image2=None, photo=False, credit="")
                stats["intruders"] = stats.get("intruders", 0) + 1
            elif v.get("garbled_text") in (True, "true", "yes") or not want & {w[:5] for w in _norm(shows).split()
                                                                                if len(w) > 3}:
                failed.append(i)  # scritte finte ("Humvess" su una rivista) o immagine estranea: la scena vicina
            misses.append(f"{i}: {str(v.get('shows') or '?')[:60]}")

        async def check_stock(i: int, a: Dict[str, Any]) -> None:
            """Anche la clip stock passa dal controllo: una signora tra la folla su "il flusso d'aria" non va in onda."""
            clip = a.get("stock")
            if clip is None:
                return
            frame = await visuals.video_frame(Path(clip), cache / "frames" / f"{vid}_{i}.jpg")
            if frame is None:
                return
            line = str(scenes[i].get("text", ""))
            subject = str(shots.get(i, {}).get("subject") or "")
            v = await verdict(frame, line, subject)
            if v is None:
                return
            people = bool(_PEOPLE.search(str(v.get("shows") or "")))
            if unsafe(v) or intruder(v, line, subject) or (people and v.get("match") not in (True, "true", "yes")):
                a["stock"] = None
                stats["stock_out"] = stats.get("stock_out", 0) + 1

        good: set = set()
        failed: List[int] = []
        await asyncio.gather(*(check(i, a) for i, a in enumerate(assets)),
                             *(check_stock(i, a) for i, a in enumerate(assets)), return_exceptions=True)
        # un'immagine bocciata anche dopo i rifacimenti (un cucciolo per "you pick up the tab") non va in onda: meglio
        # ripetere l'immagine verificata della scena accanto (al massimo 2 scene di distanza)
        # ...ma solo se le immagini buone sono la maggioranza e ognuna si ripete al massimo una volta in più:
        # con quasi tutto bocciato (visione troppo severa) si finirebbe con la stessa foto per mezzo video
        used: set = set()
        for i in (failed if len(good) >= len(failed) else []):
            near = sorted((j for j in good - used if abs(j - i) <= 2), key=lambda j: abs(j - i))
            if near:
                used.add(near[0])
                src = assets[near[0]]
                assets[i].update(image=src.get("image"), image2=None, photo=bool(src.get("photo")),
                                 credit=src.get("credit", ""))
                stats["reused"] = stats.get("reused", 0) + 1
        _log(ch.id, "art", f"verifica visiva: {stats['ok']} immagini corrispondono alla frase, {stats['fixed']} rifatte, "
                           f"{stats['unchecked']} non verificabili, {stats['removed']} tolte (cruente/provocanti), "
                           f"{stats.get('failed', 0)} ancora imperfette ({stats.get('reused', 0)} sostituite dalla scena vicina, "
                           f"{stats.get('intruders', 0)} con persone estranee tolte, {stats.get('stock_out', 0)} clip stock scartate)" + (f" [{'; '.join(misses)}]" if misses else ""))

    def description(self, ch: Channel, seo: Dict[str, Any], fmt: str, credits: Optional[List[str]] = None) -> str:
        body = str(seo.get("description", "")).strip()
        found = re.findall(r"#\w+", body)
        body = re.sub(r"(?:^|\s)#\w+", "", body).strip()  # gli hashtag vanno tutti in fondo, una volta sola
        tags: List[str] = []
        for h in (["#shorts"] if fmt == "short" else []) + [str(x) for x in seo.get("hashtags", [])] + found:
            h = h if h.startswith("#") else f"#{h}"
            if h.lower() not in (t.lower() for t in tags):
                tags.append(h)
        parts = [body]
        if ch.affiliate_links:
            note = ("(affiliate links: if you buy through them the channel earns a small commission)" if ch.language == "en"
                    else "(link affiliati: se acquisti tramite questi link il canale riceve una piccola commissione)")
            parts.append("\n".join(ch.affiliate_links) + "\n" + note)
        if credits:
            parts.append(("Photos: " if ch.language == "en" else "Foto: ") + "; ".join(credits))
        parts.append(" ".join(tags[:6]))
        return "\n\n".join(p for p in parts if p)

    def publish_time(self, day: str, slot: str) -> str:
        """Orario di uscita in UTC (RFC3339). Se lo slot di oggi è passato, esce fra 30 minuti."""
        hh, mm = (int(x) for x in slot.split(":"))
        local = datetime.fromisoformat(day).replace(hour=hh, minute=mm, tzinfo=self.tz)
        when = max(local, datetime.now(self.tz) + timedelta(minutes=30))
        return when.astimezone(ZoneInfo("UTC")).strftime("%Y-%m-%dT%H:%M:%SZ")

    # ================================================================== growth
    async def growth(self, ch: Channel) -> None:
        stats: Dict[str, Any] = {}
        if configured(ch):
            try:
                stats = await YouTube(ch, self.http).channel_stats()
                self.db.save_json("channel_stats", ch.id, stats)
            except (YouTubeError, httpx.HTTPError) as e:
                _log(ch.id, "growth", f"statistiche canale non disponibili: {e}")
        progress = ypp_progress(stats) if stats else {"note": "channel not connected yet"}
        produced = len(self.db.videos(ch.id, limit=1000))
        out = await A.GROWTH.run(self.brain, ch, f"Stats: {A.dumps(stats)}\nPartner Program progress: "
                                 f"{A.dumps(progress)}\nVideos produced so far: {produced}\n"
                                 f"Recent lessons:\n{self.db.latest_learning(ch.id)}")
        report = self.s.data_dir / "reports" / f"{ch.id}-{datetime.now(self.tz).date()}.md"
        report.parent.mkdir(parents=True, exist_ok=True)
        lines = [f"# {ch.name} — growth report", "", "## Partner Program", *[f"- {k}: {v}" for k, v in progress.items()],
                 "", f"**Status:** {out.get('status', '')}", f"**ETA:** {out.get('eta', '')}", "", "## Priorities",
                 *[f"- {p}" for p in out.get("priorities", [])], "", "## Extra revenue",
                 *[f"- {p}" for p in out.get("extra_revenue", [])]]
        report.write_text("\n".join(lines) + "\n", encoding="utf-8")
        _log(ch.id, "growth", f"report salvato: {report.relative_to(self.s.data_dir)}")


GROUNDING = ("SOURCE NOTES below. Use ONLY facts found in them for every name, number, date, quote, the twist and the "
             "payoff. If the concept's twist is not supported by the notes, pick a true surprising detail from the notes "
             "instead. Never invent documents, logs, studies or quotes.")


def _notes(concept: Dict[str, Any]) -> str:
    """Materiale per chi scrive: i fatti scelti dallo Story Miner (con citazione) e, sotto, le fonti complete."""
    notes = str(concept.get("_notes") or "")
    story = concept.get("_story")
    if not story:
        return notes
    facts = "\n".join(f"- {f.get('fact')}  [source: \"{str(f.get('quote', ''))[:200]}\"]" for f in story.get("facts", []))
    return (f"KEY FACTS (build the script from these):\n{facts}\nTRUE TWIST: {story.get('twist')}\n"
            f"TRUE PAYOFF: {story.get('payoff')}\n\nFULL NOTES (for checking only):\n{notes[:4000]}")


def _public(concept: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in concept.items() if not k.startswith("_")}


# fine frase, ma non dopo un'iniziale o un titolo ("Thomas J. Stanley", "Dr. Watt", "U.S. Army")
_SENT_END = re.compile(r"(?<!\b[A-Z]\.)(?<!\bMr\.)(?<!\bMs\.)(?<!\bDr\.)(?<!\bSt\.)(?<!\bMrs\.)(?<!\bvs\.)(?<=[.!?…])\s+(?=[\"'“‘(«¿¡]?[A-Z0-9À-ÖØ-Þ])")  # "The Wow! signal": niente taglio prima di una minuscola


def clean_scenes(scenes: Any, hook: str = "") -> List[Dict[str, Any]]:
    """Ripulisce il parlato da etichette in MAIUSCOLO/indicazioni di regia e garantisce che il video apra con l'hook."""
    out: List[Dict[str, Any]] = []
    for sc in scenes if isinstance(scenes, list) else []:
        if not isinstance(sc, dict):
            continue
        text = re.sub(r"\[[^\]]*\]|\([^)]*(?:pause|beat|music|sfx|cut)[^)]*\)", " ", str(sc.get("text", "")), flags=re.I)
        sentences = _SENT_END.split(text.strip())
        kept = [x for x in sentences if not (re.search(r"[A-Za-zÀ-ÿ]{2}", x) and x == x.upper() and len(x.split()) <= 4)]
        text = re.sub(r"\s+", " ", " ".join(kept)).strip()
        if text:
            chip = str(sc.get("on_screen") or "")[:28]
            if not _numbers_spoken(chip, text):  # "0.5-2 HZ" in sovrimpressione senza che nessuno lo dica: via
                chip = ""
            out.append({**sc, "text": text, "on_screen": chip})
    if hook and out and not _norm(out[0]["text"]).startswith(_norm(hook)[:25]):
        first = [w for w in _norm(out[0]["text"]).split() if len(w) > 3]
        hook_words = set(_norm(hook).split())
        if first and sum(w in hook_words for w in first) / len(first) >= 0.6:
            out.pop(0)  # la prima scena ripete l'hook con altre parole ("Tacoma oscillava già..." due volte)
        out.insert(0, {"text": hook, "on_screen": ""})
    return out


def split_beats(scenes: List[Dict[str, Any]], min_words: int = 6) -> List[Dict[str, Any]]:
    """Scene -> frasi. Frasi cortissime ("Vanished.") si uniscono alla successiva: un'immagine per meno di un secondo
    non si legge. Il testo a schermo resta sulla prima frase della scena."""
    beats: List[Dict[str, Any]] = []
    for sc in scenes:
        parts = [p for p in _SENT_END.split(str(sc.get("text", "")).strip()) if p]
        buf: List[str] = []
        mine: List[Dict[str, Any]] = []
        for k, p in enumerate(parts):
            buf.append(p)
            if len(" ".join(buf).split()) >= min_words or k == len(parts) - 1:
                mine.append({**sc, "text": " ".join(buf), "on_screen": ""})
                buf = []
        # il testo a schermo va sulla frase che lo DICE ("9 MONTHS" su "It took effect 9 months later", non sulla
        # frase prima): altrimenti compare in anticipo
        chip = str(sc.get("on_screen") or "")
        if mine and chip:
            fits = [b for b in mine if _chip_fits(chip, b["text"])]
            (fits or mine)[0]["on_screen"] = chip
        beats.extend(mine)
    # una frase finale troppo corta si attacca alla precedente
    if len(beats) > 1 and len(beats[-1]["text"].split()) < 3:
        last = beats.pop()
        beats[-1] = {**beats[-1], "text": beats[-1]["text"] + " " + last["text"]}
    return beats


_PEOPLE = re.compile(r"\b((?i:wom[ae]n|girls?|lady|ladies|m[ae]n|boys?|person|people|child(ren)?|kids?|crowd|"
                     r"teenagers?|he|she|his|her|they|astronomers?|scientists?|keepers?|workers?|students?|"
                     r"senators?|lawyers?|participants?|fans?|customers?|buyers?|family|families|hikers?|climbers?|"
                     r"explorers?|soldiers?|sailors?|crew|figures?|silhouettes?|redhead|"
                     r"donn[ae]|ragazz[aeio]|uom[oi]ni|uomo|person[ae]|bambin[aeio]|gente|folla|studenti|"
                     r"partecipanti|scienziat[aeio]|escursionist[aei]|esplorator[ei]|lui|lei))\b")
# "you"/"tu" è lo spettatore, non qualcuno da mostrare: per quelle frasi l'oggetto (l'estratto conto), non una modella
# una frase "parla di persone" anche con un mestiere o un gruppo qualsiasi (geologists, investigators, i soviet...):
# qui si sbaglia volentieri per eccesso, al massimo si lascia passare una persona in più
# -ant/-ent solo per mestieri veri: "statement", "payment", "moment" non sono persone (e lasciavano entrare la modella)
_HUMANISH = re.compile(r"\b(?!(?:numbers|letters|papers|others|waters|centers|layers|fibers|computers|containers|towers|"
                       r"meters|filters|chambers|members|doors|floors|colors|errors|factors|sensors|motors|mirrors|"
                       r"monitors|corridors|interiors|sectors|rumors|tremors|vapors|odors|flavors|colori|valori|"
                       r"motori|settori|errori|sensori|odori|rumori|fattori)\b)"
                       r"\w{3,}(ers|ists|ians|ors|eers|isti|iste|ori|tori|trici)\b"
                       r"|\b(president|resident|agent|patient|immigrant|merchant|servant|tenant|assistant|applicant|"
                       r"client|parent|sergeant|lieutenant|accountant|consultant|attendant|defendant|occupant|"
                       r"inhabitant|migrant|peasant|presidente|agente|paziente|cliente|genitori)s?\b", re.I)


def _repeats(lines: List[str]) -> List[Tuple[str, str]]:
    """Frasi che ripetono un fatto già detto ("Navy divers searched for three days" dopo "the Navy sent divers to
    search the seafloor for 3 days"). L'ultima frase è esclusa: il richiamo finale all'hook è voluto."""
    sents = [x for line in lines[:-1] for x in _SENT_END.split(line) if x.strip()]
    stem = lambda t: {w[:5] for w in _norm(t).split() if len(w) > 3}  # noqa: E731
    out: List[Tuple[str, str]] = []
    for j, b in enumerate(sents):
        wb = stem(b)
        for a in sents[:j]:
            wa = stem(a)
            if len(wb) >= 3 and len(wa & wb) / len(wb) >= 0.6:
                out.append((a.strip(), b.strip()))
                break
    return out


def _excise(scenes: List[Dict[str, Any]], claims: List[str], min_words: int = 60) -> Optional[tuple]:
    """Toglie le frasi che portano un'affermazione falsa o senza fonte: togliere non può inventare nulla.
    Ritorna (scene, n_frasi_tolte) se TUTTE le affermazioni stanno in frasi centrali (mai hook né chiusura) e resta
    una storia (>= 4 frasi, >= min_words parole); altrimenti None e si passa alla riscrittura."""
    sents = [(si, x) for si, sc in enumerate(scenes) for x in _SENT_END.split(str(sc.get("text", "")).strip()) if x]
    if not claims or len(sents) < 5:
        return None
    drop = set()
    for claim in claims:
        m = re.match(r"the number '([^']+)'", claim)
        if m:
            hits = [k for k, (_, x) in enumerate(sents) if re.search(rf"(?<![\d.,]){re.escape(m.group(1))}(?![\d])", x)]
        else:
            words = {w for w in _norm(claim).split() if len(w) > 3}
            if not words:
                return None
            ov = [(len(words & {w for w in _norm(x).split() if len(w) > 3}) / len(words), k) for k, (_, x) in enumerate(sents)]
            best, k = max(ov)
            hits = [k] if best >= 0.5 else []
        if not hits or any(k in (0, len(sents) - 1) for k in hits):
            return None
        drop.update(hits)
    keep = [k for k in range(len(sents)) if k not in drop]
    if len(keep) < 4 or sum(len(sents[k][1].split()) for k in keep) < min_words:
        return None
    out: List[Dict[str, Any]] = []
    for si, sc in enumerate(scenes):
        text = " ".join(x for k, (sj, x) in enumerate(sents) if sj == si and k in keep)
        if text:
            chip = str(sc.get("on_screen") or "")
            out.append({**sc, "text": text, "on_screen": chip if _numbers_spoken(chip, text) else ""})
    return out, len(drop)


def _numbers_spoken(chip: str, text: str) -> bool:
    """Ogni cifra di una scritta in sovrimpressione è detta nella scena (anche in lettere: "ventitré" per 23)."""
    nums = re.findall(r"\d+", chip)
    if not nums:
        return True
    spoken = set(re.findall(r"\d+", text))
    low = text.lower()
    for n in nums:
        if n in spoken or re.search(rf"\b{n}\b", text):
            continue
        words = _NUM_WORDS.get(n)
        if not words or not any(w in low for w in words):
            return False
    return True


_NUM_WORDS = {str(i): ws for i, ws in {
    1: ("one", "uno", "una", "un "), 2: ("two", "due"), 3: ("three", "tre"), 4: ("four", "quattro"), 5: ("five", "cinque"),
    6: ("six", "sei"), 7: ("seven", "sette"), 8: ("eight", "otto"), 9: ("nine", "nove"), 10: ("ten", "dieci"),
    12: ("twelve", "dodici"), 20: ("twenty", "venti"), 23: ("twenty-three", "ventitré", "ventitre"),
    30: ("thirty", "trenta"), 32: ("thirty-two", "trentadue"), 40: ("forty", "quaranta"), 50: ("fifty", "cinquanta"),
    80: ("eighty", "ottanta"), 100: ("hundred", "cento")}.items()}


def _chip_fits(chip: str, text: str) -> bool:
    if re.search(r"\d", chip):
        return _numbers_spoken(chip, text)
    stems = {w[:5] for w in _norm(chip).split() if len(w) > 3}
    return bool(stems & {w[:5] for w in _norm(text).split() if len(w) > 3})


def _names_in(query: str, text: str) -> bool:
    """La foto reale si cerca solo se la frase nomina il soggetto: i nomi propri della query (Ehman, Big Ear) devono
    comparire nella frase. "Wow signal" su "Seventy-two seconds" portava un manoscritto cinese da Wikimedia."""
    names = [w for w in re.findall(r"\b[A-Z][\w'-]{3,}", query) if w.lower() not in {"what", "this", "that", "the"}]
    low = _norm(text)
    if names:
        return all(_norm(w) in low for w in names[:2])
    words = [w for w in _norm(query).split() if len(w) > 3]
    return len(words) >= 2 and sum(w in low for w in words) >= 2


def _about_people(text: str) -> bool:
    return bool(_PEOPLE.search(text) or _HUMANISH.search(text) or re.search(r"\b[A-Z][a-z]+ [A-Z][a-z]+\b", text))


_BROAD = re.compile(r"^\s*(the\s+)?(science|psychology|truth|secrets?|history|power|art|math)\s+(behind|of)\b"
                    r"|^\s*why\s+(we|people|you|most)\b|^\s*how\s+.{0,40}\bworks?\b"
                    r"|^\s*(la\s+)?(scienza|psicologia|verità|storia)\s+(dietro|del|della|di)\b|^\s*perché\s+(noi|la gente)\b",
                    re.I)
_VAGUE = re.compile(r"\b(a|an|one|some)\s+(famous|popular|well-known|major|big|certain|viral|hit|top)\b"
                    r"|\bun[ao']?\s*(famos|popolar|cert|celebre|nota\b|noto\b)", re.I)


def fill_gaps(assets: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Scena senza immagine (servizio non disponibile): meglio l'immagine della scena vicina che la grafica astratta."""
    pics = [a.get("image2") or a.get("image") for a in assets]
    for i, a in enumerate(assets):
        if a.get("image") is None and a.get("stock") is None:
            near = sorted((j for j, p in enumerate(pics) if p is not None), key=lambda j: abs(j - i))
            if near:
                a["image"] = pics[near[0]]
    return assets


def _norm(t: str) -> str:
    return re.sub(r"\W+", " ", t.lower()).strip()


async def _none() -> None:
    return None


def _score(x: Any) -> float:
    """Voto 0-10 anche se il modello risponde in centesimi (es. 75 -> 7.5)."""
    v = _num(x)
    return v / 10 if v > 10 else v


def _num(x: Any) -> float:
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0


_META = re.compile(r"\b(the (facts|record|records|notes|sources?) here|in the (notes|sources|record)|"
                   r"primary record|(isn'?t|is not|not) (established|documented|in the record)|"
                   r"(nelle|le) (fonti|note)|non (è|e') (documentat|stabilit)|"
                   r"(the|this) (summary|article|entry|page|wiki\w*) (doesn'?t|does not|says|notes|mentions)|"
                   r"(la|il) (voce|sintesi|riassunto|articolo) (non )?(dice|riporta|cita))", re.I)


_SPELLED = re.compile(
    r"\b(?:(?:eighteen|nineteen|twenty)[ -](?:hundred|oh[ -]\w+|(?:ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|"
    r"seventeen|eighteen|nineteen)|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:-\w+)?)"
    r"|\w+-kay-vee|kay-vee|millecento\w*|millenovecento\w+|duemila\w+)\b", re.I)


def _spelled_numbers(text: str) -> List[str]:
    """Anni e unità scritti in lettere ("nineteen seventy-seven", "kay-vee"): sottotitoli illeggibili, cifre non verificabili."""
    return [m.group(0) for m in _SPELLED.finditer(text)]


_CLICHE = re.compile(r"\b(continues? to this day|(remains?|is still) (a|an) (mystery|enigma|unsolved)|"
                     r"no one (knows|will ever know) for sure|only time will tell|"
                     r"ancora oggi (si discute|è un mistero|resta un mistero)|(rimane|resta) (un|tuttora un) (mistero|enigma)|"
                     r"nessuno (lo )?saprà mai)", re.I)


def _cliches(text: str) -> List[str]:
    return [s.strip() for s in _SENT_END.split(text) if _CLICHE.search(s)]


def _meta_lines(text: str) -> List[str]:
    """Frasi che raccontano il nostro lavoro di verifica invece della storia ("the record supports...")."""
    return [s.strip() for s in _SENT_END.split(text) if _META.search(s)]


def _similar(a: str, b: str) -> bool:
    """Stesso argomento? Parole significative in comune o testo quasi identico."""
    wa = {w for w in re.findall(r"\w+", a.lower()) if len(w) > 3}
    wb = {w for w in re.findall(r"\w+", b.lower()) if len(w) > 3}
    if wa and wb and len(wa & wb) / len(wa | wb) >= 0.6:
        return True
    return difflib.SequenceMatcher(None, a.lower(), b.lower()).ratio() > 0.85
