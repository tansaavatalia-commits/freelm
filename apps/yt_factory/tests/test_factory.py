"""Test senza rete: parsing JSON, sottotitoli, orari, quota, descrizioni e una giornata completa offline."""
import asyncio
import json
import os
import shutil
import urllib.parse
from pathlib import Path

import pytest

from yt_factory import config, pipeline, render
from yt_factory.db import DB
from yt_factory.llm import extract_json
from yt_factory.offline import OfflineBrain
from yt_factory.tts import Word
from yt_factory.youtube import _tags, ypp_progress


def test_extract_json_variants():
    assert extract_json('ecco:\n```json\n{"a": [1, 2]}\n```') == {"a": [1, 2]}
    assert extract_json('blah {"t": "con } graffa", "n": {"x": 1}} coda') == {"t": "con } graffa", "n": {"x": 1}}
    assert extract_json("[1, 2]") == [1, 2]
    with pytest.raises(ValueError):
        extract_json('{"a": 1')


def test_similarity_dedupe():
    assert pipeline._similar("Perché i gatti fanno le fusa", "perché i gatti fanno le fusa?")
    assert pipeline._similar("Il mistero del triangolo delle Bermuda", "Triangolo delle Bermuda: il mistero")
    assert not pipeline._similar("Il mistero del triangolo delle Bermuda", "Come risparmiare sulla spesa")


def test_score_normalisation():
    assert pipeline._score(75) == 7.5
    assert pipeline._score("8") == 8
    assert pipeline._score(None) == 0


def test_scene_times_cover_audio():
    words = [Word(f"w{i}", i * 0.5, i * 0.5 + 0.4) for i in range(20)]
    scenes = [{"text": "a" * 10}, {"text": "b" * 30}, {"text": "c" * 10}]
    t = render.scene_times(scenes, words, 10.5)
    assert t[0][0] == 0 and t[-1][1] == 10.5
    assert all(a < b for a, b in t) and all(t[i][1] == t[i + 1][0] for i in range(2))


def test_ass_breaks_groups_at_sentence_end(tmp_path):
    words = [Word("Uno.", 0, 0.3), Word("Due", 0.4, 0.6), Word("tre", 0.7, 0.9)]
    out = tmp_path / "c.ass"
    render.build_ass(words, [{"text": "x", "on_screen": "ciao {x}"}], [(0, 1)], "short", ["#000000", "#ffcc00"], out)
    text = out.read_text()
    caps = [ln for ln in text.splitlines() if ln.startswith("Dialogue: 2")]
    assert len(caps) == 3
    assert "DUE" not in caps[0] and "UNO" not in caps[1]   # "Uno." chiude la frase: gruppo separato
    assert "CIAO (X)" in text                               # graffe neutralizzate (sono comandi ASS)


def test_tags_limit_and_ypp():
    tags = _tags(["#" + "x" * 50] * 20)
    assert sum(len(t) + 2 for t in tags) <= 480 and not tags[0].startswith("#")
    p = ypp_progress({"subscribers": 1200, "watch_hours_365d": 10, "shorts_views_90d": 11_000_000})
    assert p["eligible_ads"] and p["eligible_fan_funding"]
    assert not ypp_progress({"subscribers": 400})["eligible_fan_funding"]


def test_quota_and_idempotent_counts(tmp_path):
    db = DB(tmp_path / "f.sqlite")
    db.spend_quota("p", "2026-01-01", 1600)
    db.spend_quota("p", "2026-01-01", 1600)
    assert db.quota_used("p", "2026-01-01") == 3200
    vid = db.add_video("c", "2026-01-01", "short", "topic")
    assert db.count_day("c", "2026-01-01", "short") == 0
    db.update_video(vid, status="rendered", data={"k": "v"})
    assert db.count_day("c", "2026-01-01", "short") == 1
    assert db.video(vid)["data"] == {"k": "v"}


def _settings(tmp_path):
    os.environ["YTF_DATA_DIR"] = str(tmp_path)
    return config.load()


def test_description_and_publish_time(tmp_path):
    s = _settings(tmp_path)
    f = pipeline.Factory(s, brain=OfflineBrain())
    ch = s.channel("fatti")
    ch.affiliate_links = ["Libro: https://example.com"]
    d = f.description(ch, {"description": "Testo #curiosità bello", "hashtags": ["curiosità", "#Scienza"]}, "short")
    assert d.endswith("#shorts #curiosità #Scienza")
    assert "commissione" in d and d.count("#curiosità") == 1
    when = f.publish_time("2000-01-01", "12:30")  # slot passato -> fra 30 minuti, comunque nel futuro
    assert when.endswith("Z") and when > "2000-01-02"
    f.db.close()


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="serve ffmpeg")
def test_offline_day_end_to_end(tmp_path, monkeypatch):
    monkeypatch.setenv("YTF_OFFLINE_TTS", "1")
    monkeypatch.setenv("YTF_OFFLINE", "1")
    monkeypatch.setenv("YTF_NO_AI_IMAGES", "1")
    s = _settings(tmp_path)

    async def no_trends(ch, http, log=None):
        return {"videos": [], "searches": [], "live_youtube": False}

    monkeypatch.setattr(pipeline.trends, "collect", no_trends)
    f = pipeline.Factory(s, dry_run=True, brain=OfflineBrain())

    async def go():
        try:
            return await f.daily([s.channel("fatti")], per_channel=2)
        finally:
            await f.close()

    (res,) = asyncio.run(go())
    assert len(res.produced) == 2, res.errors
    for v in res.produced:
        p = Path(v["file"])
        assert p.exists() and render.duration(p) > 5
        meta = json.loads(p.with_suffix(".json").read_text())
        assert "#shorts" in meta["description"]
    # rilanciare lo stesso giorno non riproduce video già fatti
    f2 = pipeline.Factory(s, dry_run=True, brain=OfflineBrain())

    async def again():
        try:
            return await f2.daily([s.channel("fatti")], per_channel=2)
        finally:
            await f2.close()

    (res2,) = asyncio.run(again())
    assert res2.produced == []


def test_upload_request_shape(tmp_path, monkeypatch):
    """Upload ripristinabile: token -> sessione -> PUT; AI dichiarata, non per bambini, programmato."""
    import httpx

    from yt_factory.youtube import YouTube

    monkeypatch.setenv("YT_CLIENT_ID", "cid")
    monkeypatch.setenv("YT_CLIENT_SECRET", "sec")
    monkeypatch.setenv("YT_REFRESH_TOKEN_FATTI", "rt")
    s = _settings(tmp_path)
    seen = {}

    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.host == "oauth2.googleapis.com":
            assert b"refresh_token=rt" in req.content
            return httpx.Response(200, json={"access_token": "AT"})
        if req.method == "POST":
            assert req.headers["authorization"] == "Bearer AT"
            seen["meta"] = json.loads(req.content)
            return httpx.Response(200, headers={"Location": "https://upload.example/session"})
        seen["bytes"] = len(req.content)
        return httpx.Response(200, json={"id": "VID123"})

    video = tmp_path / "v.mp4"
    video.write_bytes(b"x" * 1000)

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            return await YouTube(s.channel("fatti"), http).upload(
                video, title="T", description="D", tags=["#a", "b"], category_id="27", language="it",
                privacy="public", publish_at="2030-01-01T10:00:00Z")

    assert asyncio.run(go()) == "VID123"
    st = seen["meta"]["status"]
    assert st["privacyStatus"] == "private" and st["publishAt"] == "2030-01-01T10:00:00Z"
    assert st["containsSyntheticMedia"] is True and st["selfDeclaredMadeForKids"] is False
    assert seen["meta"]["snippet"]["tags"] == ["a", "b"] and seen["bytes"] == 1000


def test_plan_shots_alternate_and_cover_timeline(tmp_path):
    img, clip = tmp_path / "i.jpg", tmp_path / "c.mp4"
    times = [(0.0, 7.5), (7.5, 9.5)]
    shots = render.plan_shots(times, [{"image": img, "stock": clip}, {"image": None, "stock": None}], 2.8)
    assert shots[0]["start"] == 0 and shots[-1]["end"] == 9.5
    assert all(s["end"] - s["start"] <= 3.1 for s in shots)
    first = [s for s in shots if s["scene"] == 0]
    assert [s["kind"] for s in first] == ["image", "video", "image"]       # alterna AI e stock
    assert len({s["motion"] for s in shots}) == len(shots)                 # movimento diverso a ogni taglio
    assert shots[-1]["path"] is None                                       # fallback: grafica generata


def test_ai_image_crops_watermark_and_caches(tmp_path, monkeypatch):
    import io

    import httpx
    from PIL import Image

    from yt_factory import visuals

    monkeypatch.delenv("YTF_NO_AI_IMAGES", raising=False)
    calls = []

    def handler(req):
        calls.append(str(req.url))
        buf = io.BytesIO()
        Image.new("RGB", (768, 1472), (200, 10, 10)).save(buf, "JPEG")
        return httpx.Response(200, content=buf.getvalue(), headers={"content-type": "image/jpeg"})

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            a = await visuals.ai_image(http, "foggy castle", "dark cinematic", "short", 7, tmp_path)
            b = await visuals.ai_image(http, "foggy castle", "dark cinematic", "short", 7, tmp_path)
            return a, b

    a, b = asyncio.run(go())
    assert a == b and len(calls) == 1                       # cache: una sola richiesta
    w, h = Image.open(a).size
    assert w >= 1080 * 1.15 - 1 and h >= 1920 * 1.15 - 1    # pronto per il movimento di camera
    assert "foggy%20castle" in calls[0] and "seed=7" in calls[0] and "safe=true" in calls[0]


def test_safe_prompt_clothes_women_and_keeps_safety_clause_after_truncation(tmp_path, monkeypatch):
    import io

    import httpx
    from PIL import Image

    from yt_factory import visuals

    p = visuals.safe_prompt("A young beautiful 21-year-old secretary girl at a desk in Oak Brook, 1967")
    assert "young" not in p and "beautiful" not in p and "girl" not in p
    assert "buttoned to the collar" in p
    assert "blouse" not in visuals.safe_prompt("An old man on a beach at dusk")

    monkeypatch.delenv("YTF_NO_AI_IMAGES", raising=False)
    monkeypatch.setenv("YTF_IMAGE_GAP", "0")
    urls = []

    def handler(req):
        urls.append(req.url)
        buf = io.BytesIO()
        Image.new("RGB", (768, 1472)).save(buf, "JPEG")
        return httpx.Response(200, content=buf.getvalue(), headers={"content-type": "image/jpeg"})

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            await visuals.ai_image(http, "a woman " + "x" * 900, "film " * 100, "short", 1, tmp_path)

    asyncio.run(go())
    prompt = urllib.parse.unquote(urls[0].path.split("/prompt/", 1)[1])
    assert len(prompt) <= 600 and prompt.endswith("vertical composition") and "fully clothed" in prompt


def test_hook_panel_picks_highest_average(tmp_path):
    s = _settings(tmp_path)

    class Brain(OfflineBrain):
        async def ask_json(self, system, user, *, schema, max_tokens=0, model=None, temperature=0.0):
            if '"hooks"' in schema:
                return {"hooks": ["debole", "forte", "medio"]}
            if '"scores"' in schema:
                return {"scores": {"chat": [2, 9, 6], "large": [3, 8, 9], "fast": [1, 9, 5]}[model]}
            return await super().ask_json(system, user, schema=schema)

    f = pipeline.Factory(s, brain=Brain())
    hook = asyncio.run(f.best_hook(s.channel("mysteries"), {"topic": "t"}, "#1"))
    assert hook == "forte"
    f.db.close()


def test_english_channels_configured(tmp_path):
    s = _settings(tmp_path)
    langs = {c.id: c.language for c in s.channels}
    assert list(langs.values()).count("en") == 2 and langs["fatti"] == "it"
    assert all(c.voice.startswith(c.language) for c in s.channels)


def test_clean_scenes_strips_labels_and_forces_hook():
    scenes = [{"text": "Off the coast of Japan, something sleeps.", "on_screen": "X"},
              {"text": "Kimura says it was carved. DISPUTED.", "on_screen": ""},
              {"text": "[dramatic pause] NASA confirmed it in 1998.", "on_screen": ""},
              {"text": "MAINSTREAM VIEW.", "on_screen": ""}, "junk"]
    out = pipeline.clean_scenes(scenes, hook="It was carved by hand. Or was it?")
    spoken = " ".join(s["text"] for s in out)
    assert out[0]["text"] == "It was carved by hand. Or was it?"          # l'hook vincitore apre sempre il video
    assert "DISPUTED" not in spoken and "MAINSTREAM" not in spoken and "pause" not in spoken
    assert "NASA confirmed it in 1998." in spoken                          # le sigle dentro una frase restano
    assert len(out) == 4


def test_real_photo_skips_banners_and_credits_cc_by(tmp_path, monkeypatch):
    import io

    import httpx
    from PIL import Image

    from yt_factory import visuals

    monkeypatch.delenv("YTF_OFFLINE", raising=False)
    buf = io.BytesIO()
    Image.new("RGB", (1600, 1200), (10, 10, 200)).save(buf, "JPEG")

    def handler(req):
        if req.url.host == "api.openverse.org":
            assert "by" in req.url.params["license"] and "sa" not in req.url.params["license"]
            return httpx.Response(200, json={"results": [
                {"url": "https://img/banner.jpg", "width": 3000, "height": 400, "license": "cc0"},
                {"url": "https://img/ok.jpg", "width": 1600, "height": 1200, "license": "by", "license_version": "4.0",
                 "title": "Yonaguni Monument Terraces", "creator": "Ann", "foreign_landing_url": "https://commons/x"}]})
        return httpx.Response(200, content=buf.getvalue(), headers={"content-type": "image/jpeg"})

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            return await visuals.real_photo(http, "yonaguni terraces", "short", tmp_path)

    got = asyncio.run(go())
    assert got and "Ann" in got["credit"] and "CC BY 4.0" in got["credit"]
    assert "Monument Terraces" in got["credit"]
    w, h = Image.open(got["path"]).size
    assert h >= 1920 * 1.15 - 1


def test_description_lists_photo_credits(tmp_path):
    s = _settings(tmp_path)
    f = pipeline.Factory(s, brain=OfflineBrain())
    d = f.description(s.channel("mysteries"), {"description": "x", "hashtags": []}, "short", ["\"T\" by Ann, CC BY 4.0"])
    assert "Photos: \"T\" by Ann, CC BY 4.0" in d
    f.db.close()


def test_keeps_best_version_when_revisions_get_worse(tmp_path, monkeypatch):
    monkeypatch.setenv("YTF_OFFLINE", "1")
    s = _settings(tmp_path)
    s.writer_models = ["chat"]
    s.min_quality_score = 7  # il migliore (7) raggiunge la soglia anche se arriva come "rewrite"
    scores = iter([7, 5, 4])

    class Brain(OfflineBrain):
        async def ask_json(self, system, user, *, schema, max_tokens=0, model=None, temperature=0.0):
            if '"watch_to_end"' in schema:
                return {"score": next(scores), "verdict": "rewrite", "fixes": ["x"]}
            if '"scenes"' in schema:
                tag = "REVISED" if "REVISE" in user else "FIRST"
                return {"scenes": [{"text": f"{tag} line {i}.", "on_screen": ""} for i in range(4)]}
            return await super().ask_json(system, user, schema=schema)

    f = pipeline.Factory(s, brain=Brain())
    seen = {}

    async def fake_render(**kw):
        seen["scenes"] = kw["scenes"]
        raise RuntimeError("stop qui")

    monkeypatch.setattr(pipeline.render, "render", fake_render)
    monkeypatch.setattr(pipeline.tts, "synthesize", lambda *a, **k: _words())

    async def _words():
        from yt_factory.tts import Word
        return [Word("x", 0, 1)]

    async def go():
        import httpx
        async with httpx.AsyncClient() as f.http:
            await f.produce(s.channel("mysteries"), {"topic": "t"}, "short", "12:30", "2030-01-01", {})

    with pytest.raises(RuntimeError, match="stop qui"):
        asyncio.run(go())
    assert "FIRST" in seen["scenes"][1]["text"]   # la bozza da 7 batte le revisioni da 5 e 4
    f.db.close()


def test_clean_wikitext():
    from yt_factory.factcheck import clean_wikitext
    src = ("{{Short description|x}}'''Track 61''' is a [[railway platform|platform]] under the [[Waldorf Astoria]]."
           "<ref>{{cite web|url=x}}</ref> Used by [[Franklin D. Roosevelt|FDR]].\n== History ==\nBuilt in 1910s."
           "\n== References ==\njunk")
    t = clean_wikitext(src)
    assert t.startswith("Track 61 is a platform under the Waldorf Astoria.") and "FDR" in t
    assert "History:" in t and "junk" not in t and "{{" not in t and "<ref" not in t


def test_concept_without_sources_is_rejected(tmp_path, monkeypatch):
    monkeypatch.delenv("YTF_OFFLINE", raising=False)
    s = _settings(tmp_path)
    f = pipeline.Factory(s, brain=OfflineBrain())

    async def no_notes(*a, **k):
        return ""

    monkeypatch.setattr(pipeline.factcheck, "research_notes", no_notes)

    async def go():
        import httpx
        async with httpx.AsyncClient() as f.http:
            return await f.produce(s.channel("mysteries"), {"topic": "invented"}, "short", "12:30", "2030-01-01", {})

    assert asyncio.run(go()) is None
    assert f.db.videos("mysteries")[0]["status"] == "rejected"
    f.db.close()


def test_wikipedia_429_is_retried_then_reported_as_unavailable(tmp_path, monkeypatch):
    import httpx

    from yt_factory import factcheck

    monkeypatch.delenv("YTF_OFFLINE", raising=False)
    sleeps = []

    async def fake_sleep(s):
        sleeps.append(s)

    monkeypatch.setattr(factcheck.asyncio, "sleep", fake_sleep)
    factcheck._CACHE.clear()
    factcheck._SEM = None

    async def go(handler):
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            return await factcheck.research_notes(http, "The 1518 dancing plague in Strasbourg", "en")

    with pytest.raises(factcheck.SourcesUnavailable):
        asyncio.run(go(lambda req: httpx.Response(429, headers={"retry-after": "2"})))
    assert 2.0 in sleeps                                         # rispetta Retry-After

    calls = []

    def ok(req):
        calls.append(req.url.params.get("q"))
        if "search" in req.url.path:
            return httpx.Response(200, json={"pages": [{"key": "Dancing_plague_of_1518", "title": "Dancing plague of 1518"}]})
        return httpx.Response(200, json={"source": "'''The dancing plague''' happened in [[Strasbourg]]. " * 20})

    notes = asyncio.run(go(ok))
    assert "Dancing plague of 1518" in notes and "Strasbourg" in notes
    assert calls[0] == "1518 dancing plague Strasbourg"          # query ridotta alle parole chiave


def test_weak_hooks_trigger_a_second_round(tmp_path):
    s = _settings(tmp_path)
    rounds = []

    class Brain(OfflineBrain):
        async def ask_json(self, system, user, *, schema, max_tokens=0, model=None, temperature=0.0):
            if '"hooks"' in schema:
                rounds.append(user)
                return {"hooks": ["vago 1", "vago 2"] if len(rounds) == 1 else ["forte", "medio"]}
            if '"scores"' in schema:
                return {"scores": [3, 2], "why": "troppo vaghi"} if "vago" in user else {"scores": [8, 5]}
            return await super().ask_json(system, user, schema=schema)

    f = pipeline.Factory(s, brain=Brain())
    assert asyncio.run(f.best_hook(s.channel("mysteries"), {"topic": "t"}, "#1")) == "forte"
    assert len(rounds) == 2 and "troppo vaghi" in rounds[1]
    f.db.close()


def test_real_photo_rejects_off_topic_titles(tmp_path, monkeypatch):
    import httpx

    from yt_factory import visuals

    monkeypatch.delenv("YTF_OFFLINE", raising=False)

    def handler(req):
        return httpx.Response(200, json={"results": [
            {"url": "https://img/t.jpg", "width": 2000, "height": 1500, "license": "by",
             "title": "Woolpit Steam Rally, Vintage Tractors", "tags": [{"name": "suffolk"}]}]})

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            return await visuals.real_photo(http, "Woolpit Suffolk village", "short", tmp_path)

    assert asyncio.run(go()) is None


def test_github_models_provider_caps_output_and_scopes_limits(monkeypatch):
    from yt_factory.ghmodels import GitHubModels, github_models_providers

    monkeypatch.delenv("GITHUB_MODELS_TOKEN", raising=False)
    assert github_models_providers() == []
    monkeypatch.setenv("GITHUB_MODELS_TOKEN", "ghs_x")
    (p,) = github_models_providers()
    assert isinstance(p, GitHubModels) and p.url == "https://models.github.ai/inference/chat/completions"
    assert p.adapt_payload({"max_tokens": 9000})["max_tokens"] == 4000
    assert p.adapt_payload({"max_tokens": 100})["max_tokens"] == 100
    assert p.rate_limit_scope("") == "model"


def test_telegram_report_sends_summary_and_videos(tmp_path, monkeypatch):
    import httpx

    from yt_factory import notify

    monkeypatch.delenv("YTF_OFFLINE", raising=False)
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123:abc")
    monkeypatch.setenv("TELEGRAM_CHAT_ID", "42")
    video = tmp_path / "00001_short.mp4"
    video.write_bytes(b"mp4")
    video.with_suffix(".json").write_text(json.dumps({"description": "desc"}))
    sent = []

    def handler(req):
        sent.append((req.url.path.rsplit("/", 1)[-1], req.content))
        return httpx.Response(200, json={"ok": True})

    res = pipeline.RunResult("mysteries", produced=[{"channel": "mysteries", "title": "T", "file": str(video),
                                                     "youtube_id": None}], errors=["e"])

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            await notify.daily_report(http, [res])

    asyncio.run(go())
    assert [m for m, _ in sent] == ["sendMessage", "sendVideo"]
    assert b"desc" in sent[1][1] and b"chat_id" in sent[1][1]


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="serve ffmpeg")
def test_qc_blocks_black_silent_and_wrong_format(tmp_path, monkeypatch):
    import subprocess

    from yt_factory import qc

    monkeypatch.delenv("YTF_OFFLINE_TTS", raising=False)
    monkeypatch.delenv("YTF_NO_AI_IMAGES", raising=False)
    bad = tmp_path / "bad.mp4"   # 6 s di nero orizzontale con audio muto
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=black:s=1920x1080:d=6",
                    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", "6", "-shortest", str(bad)], check=True)
    r = qc.inspect(bad, "short", 6.0, fallback_ratio=0.8)
    text = " ".join(i["issue"] for i in r["issues"])
    assert not r["ok"]
    assert "risoluzione" in text and "nero" in text and "silenzio" in text and "presentazione" in text
    good = tmp_path / "good.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=1080x1920:d=5",
                    "-f", "lavfi", "-i", "sine=f=220:d=5", "-shortest", str(good)], check=True)
    assert qc.inspect(good, "short", 5.0)["ok"]


def test_deterministic_grounding_checks():
    from yt_factory.factcheck import numbers_not_in_notes, quote_in_notes
    notes = "In 2011, 98% of people reported earworms. Lyrics caused 73.7% of cases. Population 1,234,567 in 1990."
    spoken = "Il 98% delle persone, il 73,7% dei casi, in 3 secondi, nel 2015 il campo salì del 40%, 1.234.567 nel 1990"
    assert numbers_not_in_notes(spoken, notes) == ["2015", "40%"]   # cifre inventate; "3 secondi" è un'espressione
    assert quote_in_notes("Lyrics caused 73.7% of cases", notes)
    assert not quote_in_notes("workers saw a tall glowing figure at the pumps", notes)


def test_story_without_quotes_in_sources_is_rejected(tmp_path, monkeypatch):
    monkeypatch.delenv("YTF_OFFLINE", raising=False)
    s = _settings(tmp_path)

    class Brain(OfflineBrain):
        async def ask_json(self, system, user, *, schema, max_tokens=0, model=None, temperature=0.0):
            if '"quote"' in schema:
                return {"angle": "a", "twist": "t", "payoff": "p", "facts": [
                    {"fact": f"f{i}", "quote": "a glowing figure measured by a 2015 electromagnetic test"} for i in range(4)]}
            return await super().ask_json(system, user, schema=schema)

    f = pipeline.Factory(s, brain=Brain())

    async def notes(*a, **k):
        return "### Elizabeth, New Jersey\\nElizabeth is a city in Union County, New Jersey. " * 20

    monkeypatch.setattr(pipeline.factcheck, "research_notes", notes)

    async def go():
        import httpx
        async with httpx.AsyncClient() as f.http:
            return await f.produce(s.channel("mysteries"), {"topic": "NJ glowing figure"}, "short", "12:30", "2030-01-01", {})

    assert asyncio.run(go()) is None
    assert "fonti" in f.db.videos("mysteries")[0]["error"]
    f.db.close()


def test_off_topic_sources_are_detected():
    from yt_factory.factcheck import notes_on_topic
    notes = "### Agriculture in ancient Rome (Wikipedia en)\nWheat...\n### Trade route (Wikipedia en)\nSilk..."
    assert not notes_on_topic(notes, "Claude-only side hustle profit experiment")
    assert notes_on_topic("### Endowment effect (Wikipedia en)\n...", "endowment effect subscriptions")
    assert notes_on_topic("### Felix Moncla (Wikipedia en)\n...", "Felix Moncla Kinross incident")


def test_keyless_models_are_only_a_fallback_when_github_models_exist(monkeypatch):
    from yt_factory.llm import Brain

    monkeypatch.setenv("GITHUB_MODELS_TOKEN", "ghs_x")
    monkeypatch.setenv("GITHUB_MODELS_OK", "1")
    b = Brain()
    pri = {p.name: p.priority for p in b.llm.providers}
    assert pri["github"] < pri["kilo"] and pri["github"] < pri["ovh"]
    assert pri["pollinations"] < pri["github"]               # Pollinations GPT è il primo scelto


def test_github_models_only_after_the_workflow_verified_it(monkeypatch):
    from yt_factory.llm import Brain

    monkeypatch.setenv("GITHUB_MODELS_TOKEN", "ghs_x")
    monkeypatch.delenv("GITHUB_MODELS_OK", raising=False)
    names = [p.name for p in Brain().llm.providers]
    assert "github" not in names and "pollinations" in names


def test_pollinations_text_provider_is_keyless_and_uncapped(monkeypatch):
    from yt_factory.pollinations_text import pollinations_text_providers

    monkeypatch.delenv("POLLINATIONS_TOKEN", raising=False)
    (p,) = pollinations_text_providers()
    assert p.url == "https://text.pollinations.ai/openai" and "Authorization" not in p.headers(p.keys[0].key)
    assert "max_tokens" not in p.adapt_payload({"max_tokens": 9000, "messages": []})
    monkeypatch.setenv("POLLINATIONS_TOKEN", "tok")
    (p,) = pollinations_text_providers()
    assert p.headers(p.keys[0].key)["Authorization"] == "Bearer tok"


def test_motion_cards_only_use_data_spoken_in_the_scene():
    from yt_factory.motion import validate
    scene = "In 2011 the Durbin Amendment cut swipe fees from 44¢ to 21¢ and saved merchants $9.4 billion."
    assert validate({"kind": "stat", "value": "$9.4 billion", "label": "saved"}, scene)["value"] == "$9.4 billion"
    assert validate({"kind": "stat", "value": "$12 billion", "label": "saved"}, scene) is None       # cifra inventata
    ok = validate({"kind": "compare", "a": {"value": "44¢", "label": "Before"}, "b": {"value": "21¢", "label": "After"}}, scene)
    assert ok and ok["b"]["value"] == "21¢"
    assert validate({"kind": "compare", "a": {"value": "44¢"}, "b": {"value": "30¢"}}, scene) is None
    assert validate({"kind": "timeline", "points": [{"year": "2011", "label": "x"}, {"year": "2015", "label": "y"}]}, scene) is None
    assert validate({"kind": "quote", "text": "nobody expected this"}, scene) is None
    assert validate({"kind": "chart3d"}, scene) is None


def test_card_scene_is_a_single_shot(tmp_path):
    card = tmp_path / "card_01.mp4"
    shots = render.plan_shots([(0.0, 6.0), (6.0, 12.0)], [{"image": None}, {"image": None}], 2.8, {1: card})
    assert [s["kind"] for s in shots if s["scene"] == 1] == ["card"]
    assert shots[-1]["path"] == card and shots[-1]["end"] == 12.0
    assert len([s for s in shots if s["scene"] == 0]) == 2


def test_pipeline_keeps_first_and_last_scene_free_of_cards(tmp_path):
    s = _settings(tmp_path)
    f = pipeline.Factory(s, brain=OfflineBrain())
    scenes = [{"text": "Hook 2011."}, {"text": "Fees fell from 44¢ to 21¢."}, {"text": "End 2011."}]
    cards = f.validate_cards(s.channel("money"), scenes, {"cards": [
        {"scene": 0, "kind": "stat", "value": "2011"},
        {"scene": 1, "kind": "compare", "a": {"value": "44¢", "label": "a"}, "b": {"value": "21¢", "label": "b"}},
        {"scene": 2, "kind": "stat", "value": "2011"}]}, "#1")
    assert list(cards) == ["1"]
    f.db.close()


def test_split_beats_one_image_per_sentence():
    beats = pipeline.split_beats([
        {"text": "In 1953 a jet took off from Kinross. Vanished. Radar lost it over Lake Superior.", "on_screen": "1953"},
        {"text": "The Air Force blamed a crash into the lake.", "on_screen": ""}])
    assert [b["text"] for b in beats] == ["In 1953 a jet took off from Kinross.",
                                         "Vanished. Radar lost it over Lake Superior.",
                                         "The Air Force blamed a crash into the lake."]
    assert beats[0]["on_screen"] == "1953" and beats[1]["on_screen"] == ""


def test_scene_times_follow_spoken_words():
    words = [Word(f"w{i}", i * 0.5, i * 0.5 + 0.4) for i in range(10)]
    t = render.scene_times([{"text": "one two"}, {"text": "three four five six seven eight nine ten!!!!!!!!!!!!"}],
                           words, 5.2)
    assert t[0][1] == 1.0          # cambio immagine esattamente all'inizio della terza parola detta


def test_visual_qa_replaces_mismatched_images(tmp_path, monkeypatch):
    s = _settings(tmp_path)
    calls = []

    class Brain(OfflineBrain):
        async def ask_vision(self, prompt, image, *, schema, max_tokens=0):
            calls.append(prompt)
            return {"match": "jet" in str(image), "shows": "x", "fix_prompt": "1950s F-89 jet over a lake"}

    f = pipeline.Factory(s, brain=Brain())

    async def fake_ai(http, prompt, style, fmt, seed, cache):
        return tmp_path / "regenerated_jet.jpg"

    monkeypatch.setattr(pipeline.visuals, "ai_image", fake_ai)
    assets = [{"image": tmp_path / "jet.jpg"}, {"image": tmp_path / "fog.jpg"},
              {"image": tmp_path / "photo.jpg", "image2": tmp_path / "ai_jet.jpg", "photo": True, "credit": "c"}]
    scenes = [{"text": "A jet took off."}, {"text": "The jet vanished."}, {"text": "Radar saw the jet."}]

    async def go():
        import httpx
        async with httpx.AsyncClient() as f.http:
            await f.visual_qa(s.channel("mysteries"), scenes, {}, assets, "short", 1)

    asyncio.run(go())
    assert assets[0]["image"].name == "jet.jpg"                  # corrispondeva: resta
    assert assets[1]["image"].name == "regenerated_jet.jpg"      # nebbia generica: rifatta
    assert assets[2]["image"].name == "ai_jet.jpg" and not assets[2]["photo"]   # foto fuori tema -> immagine AI
    assert len(calls) == 4 and any("Radar saw the jet" in c for c in calls)   # la rifatta viene riverificata
    f.db.close()


def test_visual_qa_reverifies_and_falls_back_to_object_only(tmp_path, monkeypatch):
    s = _settings(tmp_path)
    prompts = []

    class Brain(OfflineBrain):
        async def ask_vision(self, prompt, image, *, schema, max_tokens=0):
            return {"match": "object" in str(image), "shows": "a girl", "fix_prompt": "the Friedmans"}

    f = pipeline.Factory(s, brain=Brain())

    async def fake_ai(http, prompt, style, fmt, seed, cache):
        prompts.append(prompt)
        return tmp_path / ("object.jpg" if "no people," in prompt else "couple.jpg")

    monkeypatch.setattr(pipeline.visuals, "ai_image", fake_ai)
    assets = [{"image": tmp_path / "girl.jpg"}]

    async def go():
        import httpx
        async with httpx.AsyncClient() as f.http:
            await f.visual_qa(s.channel("mysteries"), [{"text": "The Friedmans cracked ciphers."}], {}, assets, "short", 1)

    asyncio.run(go())
    assert len(prompts) == 2 and assets[0]["image"].name == "object.jpg"
    f.db.close()


def test_visual_qa_removes_revealing_images_and_stops_when_vision_is_down(tmp_path, monkeypatch):
    s = _settings(tmp_path)
    calls = []

    class Brain(OfflineBrain):
        async def ask_vision(self, prompt, image, *, schema, max_tokens=0):
            calls.append(str(image))
            if "down" in str(image):
                return None
            return {"match": True, "revealing": True, "shows": "topless woman"}

    f = pipeline.Factory(s, brain=Brain())

    async def fake_ai(http, prompt, style, fmt, seed, cache):
        return tmp_path / "again_bare.jpg"

    monkeypatch.setattr(pipeline.visuals, "ai_image", fake_ai)
    bare = [{"image": tmp_path / "bare.jpg"}, {"image": tmp_path / "desk.jpg"}]

    async def go(assets, lines):
        import httpx
        async with httpx.AsyncClient() as f.http:
            await f.visual_qa(s.channel("fatti"), [{"text": t} for t in lines], {}, assets, "short", 1)

    asyncio.run(go(bare[:1], ["Il cervello sceglie la velocita."]))
    assert bare[0]["image"] is None                                  # mai in onda: la riempie la scena vicina
    assert pipeline.fill_gaps(bare)[0]["image"].name == "desk.jpg"
    calls.clear()
    seq = [{"image": tmp_path / f"down{i}.jpg"} for i in range(4)]
    asyncio.run(go(seq, ["a", "b", "c", "d"]))
    assert len(calls) <= 3                                           # vista esaurita: niente attese per ogni immagine
    f.db.close()


def test_scene_times_align_on_the_exact_words_spoken():
    # la voce legge "350" come una parola sola nel boundary ma la durata è lunga: conta la posizione nel testo
    scenes = [{"text": "An estimated 350 ships vanished."}, {"text": "The Mi'kmaq called it where the land ends."},
              {"text": "In 1778, 25 men stranded."}]
    seq = "An estimated 350 ships vanished The Mi'kmaq called it where the land ends In 1778 25 men stranded".split()
    words, t = [], 0.0
    for w in seq:
        d = 1.2 if w[0].isdigit() else 0.3   # i numeri durano molto di più a voce
        words.append(Word(w, t, t + d))
        t += d + 0.05
    times = render.scene_times(scenes, words, t + 0.3)
    second = next(w for w in words if w.text == "The").start
    third = next(w for w in words if w.text == "In").start
    assert abs(times[1][0] - (second - 0.05)) < 1e-6 and abs(times[2][0] - (third - 0.05)) < 1e-6


def test_kilo_curated_has_no_toolcall_only_model():
    from freelm.providers.kilo import Kilo

    from yt_factory.kilo_models import curate

    [k] = curate([Kilo()])
    ids = [m.id for m in k.models]
    assert not k.discover and ids and not any("toolcall" in i for i in ids)
    assert k.resolve_models("vision")  # un modello che vede per il controllo delle immagini


def test_pollinations_pace_limit_does_not_disable_key(monkeypatch):
    from freelm._types import Event

    from yt_factory.llm import Brain

    monkeypatch.delenv("YTF_NO_POLLINATIONS_TEXT", raising=False)
    b = Brain()
    [p] = [p for p in b.providers if p.name == "pollinations"]
    assert p.rpm == 1  # anonimo: 1 risposta ogni 45 s per IP
    k = p.keys[0]
    k.disabled = True  # quello che fa freelm con un 402
    b.llm._on_event(Event(kind="error", provider="pollinations", status=402,
                          error='[pollinations] 402 {"error":{"code":"FREE_LIMIT"}}'))
    assert not k.disabled and k.cooldown_until > 0


def test_topic_check_accepts_source_named_in_query():
    from yt_factory.factcheck import notes_on_topic

    notes = "### Epidemia di risate del Tanganica (Wikipedia it)\n" + "testo " * 60
    q = "La risata contagiosa di massa: perché nel 1962 un'epidemia di risate colpì tre scuole in Tanganica"
    assert notes_on_topic(notes, q)
    assert not notes_on_topic("### Duct tape (Wikipedia en)\n" + "x " * 60, "Brooklyn bridge cables zinc rust")


def test_wikitext_marks_dead_people():
    from yt_factory.factcheck import clean_wikitext

    src = ("{{Infobox person\n| death_date = {{death date and age|2026|12|1|1930|8|30}}\n}}\n"
           "Buffett still lives in the house he bought in 1958.")
    t = clean_wikitext(src)
    assert t.startswith("[DIED 2026-12-01") and "still lives" in t
    assert not clean_wikitext("Plain text about a bridge.").startswith("[DIED")


def test_rejected_topics_stay_forbidden_for_a_few_days(tmp_path):
    import datetime as dt

    from yt_factory.db import DB

    db = DB(tmp_path / "f.sqlite")
    vid = db.add_video("fatti", dt.date.today().isoformat(), "short", "Epidemia di risate del Tanganica")
    db.update_video(vid, status="rejected")
    old = db.add_video("fatti", "2020-01-01", "short", "Vecchio scarto")
    db.update_video(old, status="rejected")
    topics = db.recent_topics("fatti")
    assert "Epidemia di risate del Tanganica" in topics and "Vecchio scarto" not in topics


def test_meta_lines_are_caught():
    from yt_factory.pipeline import _meta_lines

    t = ("Three keepers vanished. But that explanation isn't established by the facts here. "
         "The $1.50 breakfast story isn't in the primary record. The light was out.")
    assert len(_meta_lines(t)) == 2
    assert not _meta_lines("A wave swept them away, some investigators believed.")


def test_topic_check_reads_article_leads_and_concept_title():
    from yt_factory.factcheck import notes_on_topic

    snow = ("### Epidemia di colera a Broad Street del 1854 (Wikipedia it)\nL'epidemia fu studiata dal medico John Snow, "
            "che disegnò una mappa dei casi attorno a una pompa d'acqua.\n")
    assert notes_on_topic(snow, "John Snow cholera map", "La mappa di Londra che ha fermato un'epidemia")
    nyos = "### Lago Nyos (Wikipedia it)\nIl lago Nyos è un lago craterico del Camerun.\n"
    assert notes_on_topic(nyos, "Lake Nyos limnic eruption", "Il lago che esplode: il disastro del lago Nyos")
    junk = "### IOS 26 (Wikipedia it)\niOS 26 è un sistema operativo.\n### NVIDIA (Wikipedia it)\nAzienda di GPU.\n"
    assert not notes_on_topic(junk, "single word consumer effect", "L'effetto di una sola parola sui consumi")


def test_long_caption_words_shrink_to_fit(tmp_path):
    from yt_factory.render import Word, build_ass, caption_scale

    assert caption_scale([Word("cut", 0, 1), Word("two", 1, 2)], 84, 1080) == 100
    long_word = [Word("three-forty-five-kay-vee", 0, 1)]
    assert caption_scale(long_word, 84, 1080) < 70
    out = tmp_path / "c.ass"
    build_ass(long_word, [{"text": "x"}], [(0.0, 1.0)], "short", ["#000", "#111", "#4ade80"], out)
    ev = out.read_text().split("[Events]")[1]
    assert "fscx59" in ev and "fscx100" not in ev


def test_topic_check_acronyms_and_long_concept_titles():
    from yt_factory.factcheck import notes_on_topic

    ftc = "### Federal Trade Commission (Wikipedia en)\nThe Federal Trade Commission (FTC) is an agency.\n"
    assert notes_on_topic(ftc, "", "The FTC's negative-option rule and why a court vacated it")
    panda = ("### Ailuropoda melanoleuca (Wikipedia it)\nIl panda gigante si nutre quasi solo di bambù; il falso "
             "pollice è un osso sesamoide del polso.\n")
    assert notes_on_topic(panda, "", "Il falso pollice del panda è un osso del polso riciclato per afferrare il bambù")
    assert not notes_on_topic("### Ossido di zirconio (Wikipedia it)\nUn ceramico bianco.\n", "",
                              "Il mare che brilla di notte e che un satellite ha fotografato dallo spazio")


def test_year_is_not_a_counting_stat_card():
    from yt_factory.motion import validate

    assert validate({"kind": "stat", "value": "2009", "title": "CARD Act"}, "In 2009, Congress passed it.") is None
    assert validate({"kind": "stat", "value": "$80 billion", "title": "x"}, "Americans spent $80 billion.") is not None


def test_quote_card_needs_a_real_quotation_and_its_author():
    from yt_factory.motion import validate
    real = 'Anton Philips: "Non ricadiamo nella palude delle lampadine longeve".'
    card = {"kind": "quote", "text": "Non ricadiamo nella palude delle lampadine longeve", "author": "Anton Philips"}
    assert validate(card, real)["author"] == "Anton Philips"
    assert validate(dict(card, author="Olala"), real) is None                    # autore inventato
    narration = "E questa stranezza racconta perché l'evoluzione non costruisce animali perfetti."
    assert validate({"kind": "quote", "text": narration, "author": "Gould"}, narration) is None  # non è una citazione


def test_vague_concepts_are_caught():
    from yt_factory.pipeline import _VAGUE
    assert _VAGUE.search("A famous music contract lawsuit that dragged on")
    assert _VAGUE.search("Il caso di un famoso processo")
    assert not _VAGUE.search("The 1925 Phoebus cartel")


def test_card_text_is_cut_at_word_boundaries():
    from yt_factory import motion

    c = motion.validate({"kind": "stat", "value": "80 millimeters per second", "label": "Rock speed"},
                        "they slid at 80 millimeters per second")
    assert c is None                                    # cifra troppo lunga: niente card monca
    assert motion._cut("two hamburgers and special sauce on a bun", 30) == "two hamburgers and special"


def test_hook_is_not_said_twice():
    hook = "Durante i lavori, Tacoma Narrows oscillava già: e i cavi d'acciaio non riuscirono a fermarlo."
    out = pipeline.clean_scenes([{"text": "Tacoma Narrows oscillava già durante la costruzione."},
                                 {"text": "La soluzione? Cavi ancorati alla riva."},
                                 {"text": "Poi arrivò il vento."}], hook)
    assert [x["text"] for x in out][:2] == [hook, "La soluzione? Cavi ancorati alla riva."]
    kept = pipeline.clean_scenes([{"text": "Nel 1940 un ponte nuovo crollò nello stretto."}, {"text": "Poi."}], hook)
    assert len(kept) == 3


def test_initials_do_not_split_sentences():
    beats = pipeline.split_beats([{"text": "In their 1996 book, Thomas J. Stanley and William D. Danko studied "
                                           "millionaires. They found them in blue-collar neighborhoods.", "on_screen": ""}])
    assert [b["text"] for b in beats] == ["In their 1996 book, Thomas J. Stanley and William D. Danko studied millionaires.",
                                          "They found them in blue-collar neighborhoods."]


def test_exclamation_inside_a_name_does_not_split():
    beats = pipeline.split_beats([{"text": "The Wow! signal lasted 72 seconds. Nobody heard it again.", "on_screen": ""}])
    assert [b["text"] for b in beats] == ["The Wow! signal lasted 72 seconds.", "Nobody heard it again."]


def test_proper_name_for_second_search():
    from yt_factory import factcheck

    assert factcheck.proper_name("The Taos Hum: a sound many residents report") == "Taos Hum"
    assert factcheck.proper_name("The 1930s discovery of the Kensington Runestone—and the debate") == "Kensington Runestone"
    assert factcheck.proper_name("why people overspend on weddings") == ""


def test_article_notes_follows_redirect_and_uses_exact_title(monkeypatch):
    import httpx

    from yt_factory import factcheck
    monkeypatch.delenv("YTF_OFFLINE", raising=False)
    body = "The bystander effect occurs when the presence of others discourages an individual from intervening. " * 4
    pages = {"Mandela_effect": "#REDIRECT [[False memory]]", "False_memory": body}

    def handler(req: httpx.Request) -> httpx.Response:
        key = urllib.parse.unquote(req.url.path.rsplit("/", 1)[1])
        if key not in pages:
            return httpx.Response(404, json={})
        return httpx.Response(200, json={"title": key.replace("_", " "), "source": pages[key]})

    async def go():
        factcheck._CACHE.clear()
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as h:
            return await factcheck.article_notes(h, "Mandela effect"), await factcheck.article_notes(h, "Nope")

    notes, missing = asyncio.run(go())
    assert notes.startswith("### False memory (Wikipedia en)") and "bystander" in notes
    assert missing == ""


def test_broad_topics_are_tried_last():
    assert pipeline._BROAD.search("The Science Behind Why We Overspend")
    assert pipeline._BROAD.search("Why we overspend after payday")
    assert not pipeline._BROAD.search("The 1968 Darley-Latane smoke-filled room experiment")
    assert not pipeline._BROAD.search("Taos Hum: one mystery, many causes")


def test_visual_qa_reuses_neighbour_when_image_still_wrong(tmp_path, monkeypatch):
    s = _settings(tmp_path)

    class Brain(OfflineBrain):
        async def ask_vision(self, prompt, image, *, schema, max_tokens=0):
            return {"match": "puppy" not in str(image), "shows": "a puppy"}

    f = pipeline.Factory(s, brain=Brain())

    async def fake_ai(http, prompt, style, fmt, seed, cache):
        return tmp_path / f"puppy{seed}.jpg"

    monkeypatch.setattr(pipeline.visuals, "ai_image", fake_ai)
    assets = [{"image": tmp_path / "bill.jpg"}, {"image": tmp_path / "puppy.jpg"}]

    async def go():
        import httpx
        async with httpx.AsyncClient() as f.http:
            await f.visual_qa(s.channel("money"), [{"text": "The bill arrives."}, {"text": "You pick up the tab."}],
                              {}, assets, "short", 1)

    asyncio.run(go())
    assert assets[1]["image"].name == "bill.jpg"
    f.db.close()


def test_people_are_adults_and_candid():
    from yt_factory import visuals
    assert "adults aged 35 to 60" in visuals.safe_prompt("students fill in a questionnaire as smoke enters")
    assert "candid" in visuals.safe_prompt("a young woman at a desk") and "young" not in visuals.safe_prompt("a young woman")
    assert "adults" not in visuals.safe_prompt("a radio telescope at night")


def test_visual_qa_does_not_spread_one_image_when_most_fail(tmp_path, monkeypatch):
    s = _settings(tmp_path)

    class Brain(OfflineBrain):
        async def ask_vision(self, prompt, image, *, schema, max_tokens=0):
            return {"match": "good" in str(image), "shows": "something else"}

    f = pipeline.Factory(s, brain=Brain())

    async def fake_ai(http, prompt, style, fmt, seed, cache):
        return tmp_path / f"bad{seed}.jpg"

    monkeypatch.setattr(pipeline.visuals, "ai_image", fake_ai)
    assets = [{"image": tmp_path / "good.jpg"}] + [{"image": tmp_path / f"orig{i}.jpg"} for i in range(3)]

    async def go():
        import httpx
        async with httpx.AsyncClient() as f.http:
            await f.visual_qa(s.channel("money"), [{"text": f"line {i}"} for i in range(4)], {}, assets, "short", 1)

    asyncio.run(go())
    assert [a["image"].name for a in assets[1:]] == ["orig0.jpg", "orig1.jpg", "orig2.jpg"]
    f.db.close()


def test_visual_qa_keeps_a_near_miss_instead_of_a_neighbour(tmp_path, monkeypatch):
    s = _settings(tmp_path)

    class Brain(OfflineBrain):
        async def ask_vision(self, prompt, image, *, schema, max_tokens=0):
            return {"match": "card" in str(image), "shows": "older man in suit at a senate podium"}

    f = pipeline.Factory(s, brain=Brain())

    async def fake_ai(http, prompt, style, fmt, seed, cache):
        return tmp_path / f"senator{seed}.jpg"

    monkeypatch.setattr(pipeline.visuals, "ai_image", fake_ai)
    assets = [{"image": tmp_path / "card.jpg"}, {"image": tmp_path / "senator.jpg"}]

    async def go():
        import httpx
        async with httpx.AsyncClient() as f.http:
            await f.visual_qa(s.channel("money"), [{"text": "You swipe the card."},
                                                   {"text": "Then a senator slipped in an amendment."}],
                              {}, assets, "short", 1)

    asyncio.run(go())
    assert assets[1]["image"].name.startswith("senator")
    f.db.close()


def test_no_children_in_ai_prompts():
    from yt_factory import visuals
    p = visuals.safe_prompt("a child sits on the beach after a day at the sea")
    assert "child" not in p and "adult" in p and "adults aged 35 to 60" in p
    assert "kids" not in visuals.safe_prompt("two kids playing with a little girl")


def test_stat_card_label_must_describe_its_own_sentence():
    from yt_factory import motion
    scene = "Lo noti in 5 secondi. In gruppo?"
    assert motion.validate({"kind": "stat", "value": "5 secondi", "label": "noti fumo", "sub": "in gruppo"}, scene) is None
    ok = motion.validate({"kind": "stat", "value": "5 secondi", "label": "lo noti", "sub": ""}, scene)
    assert ok and ok["value"] == "5 secondi"


def test_men_are_dressed_too():
    from yt_factory import visuals
    assert "fully dressed" in visuals.safe_prompt("a man gazes at the smoke")


def test_dates_are_not_counting_stats():
    from yt_factory import motion
    scene = "On November 6, 1978, Congress enacted Section 401(k)."
    assert motion.validate({"kind": "stat", "value": "November 6, 1978", "label": "Congress enacted"}, scene) is None
    assert motion.validate({"kind": "stat", "value": "15 dicembre 1900", "label": "x"}, "Il 15 dicembre 1900 x.") is None


def test_visual_qa_drops_people_who_do_not_belong(tmp_path, monkeypatch):
    s = _settings(tmp_path)

    class Brain(OfflineBrain):
        async def ask_vision(self, prompt, image, *, schema, max_tokens=0):
            if "rock" in str(image):
                return {"match": True, "shows": "layered rock strata on a coast"}
            return {"match": False, "shows": "a young woman in a white dress by the sea"}

    f = pipeline.Factory(s, brain=Brain())

    async def fake_ai(http, prompt, style, fmt, seed, cache):
        return tmp_path / f"girl{seed}.jpg"

    monkeypatch.setattr(pipeline.visuals, "ai_image", fake_ai)
    assets = [{"image": tmp_path / "rock.jpg"}, {"image": tmp_path / "girl.jpg"}]

    async def go():
        import httpx
        async with httpx.AsyncClient() as f.http:
            await f.visual_qa(s.channel("fatti"), [{"text": "Strati di roccia sulla costa."},
                                                   {"text": "Le ondulazioni provano un antico fondale oceanico."}],
                              {}, assets, "short", 1)

    asyncio.run(go())
    assert assets[1]["image"] is None
    assert pipeline.fill_gaps(assets)[1]["image"].name == "rock.jpg"
    f.db.close()


def test_visual_qa_rejects_a_model_even_when_vision_says_match(tmp_path, monkeypatch):
    """Blood Falls: per "ossido di ferro: in pratica, ruggine" è andata in onda una ragazza dai capelli rossi."""
    s = _settings(tmp_path)
    prompts = []

    class Brain(OfflineBrain):
        async def ask_vision(self, prompt, image, *, schema, max_tokens=0):
            if "rust" in str(image) or "falls" in str(image):
                return {"match": True, "shows": "Rust-red iron deposits on ice"}
            return {"match": True, "shows": "Woman with red hair in a white dress"}

    f = pipeline.Factory(s, brain=Brain())

    async def fake_ai(http, prompt, style, fmt, seed, cache):
        prompts.append(prompt)
        return tmp_path / f"rust{seed}.jpg"

    monkeypatch.setattr(pipeline.visuals, "ai_image", fake_ai)
    assets = [{"image": tmp_path / "falls.jpg"}, {"image": tmp_path / "redhead.jpg"},
              {"image": tmp_path / "hikers.jpg"}]

    async def go():
        import httpx
        async with httpx.AsyncClient() as f.http:
            await f.visual_qa(s.channel("fatti"), [{"text": "Le Blood Falls scendono dal ghiacciaio."},
                                                   {"text": "Si ossida: in pratica, ruggine."},
                                                   {"text": "Nine experienced hikers fled into the cold."}],
                              {}, assets, "short", 1)

    asyncio.run(go())
    assert assets[1]["image"].name.startswith("rust")  # rifatta, senza persone
    assert "no people" in prompts[0]
    assert assets[2]["image"].name == "hikers.jpg"  # la frase parla di persone: restano
    f.db.close()


def test_on_screen_numbers_must_be_spoken():
    sc = pipeline.clean_scenes([{"text": "Each hearer registered a different pitch.", "on_screen": "0.5-2 Hz"},
                                {"text": "Welles a ventitré anni diventò famoso.", "on_screen": "23 anni"},
                                {"text": "In 1938 the broadcast aired.", "on_screen": "1938"}])
    assert [s["on_screen"] for s in sc] == ["", "23 anni", "1938"]


def test_visual_qa_does_not_keep_garbled_text_as_a_near_miss(tmp_path, monkeypatch):
    s = _settings(tmp_path)

    class Brain(OfflineBrain):
        async def ask_vision(self, prompt, image, *, schema, max_tokens=0):
            if "desk" in str(image):
                return {"match": True, "shows": "AI revenue chart on a desk"}
            return {"match": False, "garbled_text": True, "shows": "AI revenue magazine with garbled title"}

    f = pipeline.Factory(s, brain=Brain())

    async def fake_ai(http, prompt, style, fmt, seed, cache):
        return tmp_path / f"mag{seed}.jpg"

    monkeypatch.setattr(pipeline.visuals, "ai_image", fake_ai)
    assets = [{"image": tmp_path / "desk.jpg"}, {"image": tmp_path / "mag.jpg"}]

    async def go():
        import httpx
        async with httpx.AsyncClient() as f.http:
            await f.visual_qa(s.channel("money"), [{"text": "AI revenue did not budge."},
                                                   {"text": "Most companies saw zero AI revenue."}],
                              {}, assets, "short", 1)

    asyncio.run(go())
    assert assets[1]["image"].name == "desk.jpg"
    f.db.close()


def test_repeated_facts_are_flagged():
    lines = ["You saw a UFO crash.", "Still, the Navy sent divers to search the seafloor for 3 days.",
             "Navy divers searched for three days.", "What vanished beneath Shag Harbour?"]
    assert [b for _, b in pipeline._repeats(lines)] == ["Navy divers searched for three days."]
    assert pipeline._repeats(["The CARD Act blocked hikes.", "Read the notice.", "The CARD Act blocked hikes."]) == []


def test_lines_without_people_ask_for_an_empty_scene(tmp_path, monkeypatch):
    s = _settings(tmp_path)
    f = pipeline.Factory(s, brain=OfflineBrain())
    prompts = []

    async def fake_ai(http, prompt, style, fmt, seed, cache):
        prompts.append(prompt)
        return None

    async def none(*a, **k):
        return None

    monkeypatch.setattr(pipeline.visuals, "ai_image", fake_ai)
    monkeypatch.setattr(pipeline.visuals, "real_photo", none)
    monkeypatch.setattr(pipeline.visuals, "pexels_clip", none)
    art = {"shots": [{"scene": 0, "image_prompt": "a woman behind a store counter holding a credit card"},
                     {"scene": 1, "image_prompt": "two RCMP officers on a pier, 1967"}]}

    async def go():
        import httpx
        async with httpx.AsyncClient() as f.http:
            await f.acquire_assets(s.channel("money"), [{"text": "A credit card only works if stores accept it."},
                                                        {"text": "About 15 minutes later, 2 RCMP officers arrived."}],
                                   art, "short", 1)

    asyncio.run(go())
    assert "no people" in prompts[0] and "woman" not in prompts[0]
    assert "no people" not in prompts[1]
    f.db.close()


def test_chip_goes_on_the_sentence_that_says_it():
    beats = pipeline.split_beats([{"text": "That mattered because a bill could leave you squeezed. "
                                           "It took effect 9 months later.", "on_screen": "9 months"}])
    assert [b["on_screen"] for b in beats] == ["", "9 months"]
    beats = pipeline.split_beats([{"text": "Lo chiamavano tutti con un soprannome strano. Galloping Gertie, dicevano.",
                                   "on_screen": "Galloping Gertie"}])
    assert [b["on_screen"] for b in beats] == ["", "Galloping Gertie"]


def test_viewer_address_is_not_a_person_to_show():
    assert not pipeline._about_people("Check your statement: when was it mailed?")
    assert not pipeline._about_people("That bill could leave you squeezed.")
    assert pipeline._about_people("She paid the bill late.")


def test_long_short_is_trimmed_by_deleting_sentences_only(tmp_path):
    s = _settings(tmp_path)

    class Brain(OfflineBrain):
        async def ask_json(self, system, user, *, schema, **k):
            if '"delete"' in schema:
                return {"delete": [0, 2, 99]}  # 0 (hook) e 99 (inesistente) si ignorano
            return await super().ask_json(system, user, schema=schema, **k)

    f = pipeline.Factory(s, brain=Brain())
    filler = " ".join(["word"] * 18)
    scenes = [{"text": "The hook line.", "on_screen": ""}] + \
        [{"text": f"Fact {k} is here {filler}.", "on_screen": f"{k} facts"} for k in range(1, 9)] + \
        [{"text": "The last line.", "on_screen": ""}]
    out = asyncio.run(f.trim(s.channel("money"), scenes, "#1"))
    text = [x["text"] for x in out]
    assert text[0] == "The hook line." and text[-1] == "The last line."
    assert sum(len(t.split()) for t in text) <= 118
    assert not any("Fact 2 " in t for t in text)  # il Cutter l'ha tolta
    assert all(set(t.split()) <= set(" ".join(x["text"] for x in scenes).split()) for t in text)  # nulla di nuovo
    f.db.close()


def test_stock_clip_with_a_stranger_is_dropped(tmp_path, monkeypatch):
    s = _settings(tmp_path)

    class Brain(OfflineBrain):
        async def ask_vision(self, prompt, image, *, schema, max_tokens=0):
            if "frames" in str(image):
                return {"match": False, "shows": "an old woman standing in a crowd"}
            return {"match": True, "shows": "a suspension bridge deck twisting"}

    f = pipeline.Factory(s, brain=Brain())

    async def frame(clip, out):
        return out

    monkeypatch.setattr(pipeline.visuals, "video_frame", frame)
    assets = [{"image": tmp_path / "bridge.jpg", "stock": tmp_path / "crowd.mp4"}]

    async def go():
        import httpx
        async with httpx.AsyncClient() as f.http:
            await f.visual_qa(s.channel("fatti"), [{"text": "Il vento faceva torcere il ponte."}], {}, assets, "short", 1)

    asyncio.run(go())
    assert assets[0]["stock"] is None and assets[0]["image"].name == "bridge.jpg"
    f.db.close()


def test_greedy_cutter_cannot_leave_a_skeleton(tmp_path):
    s = _settings(tmp_path)

    class Brain(OfflineBrain):
        async def ask_json(self, system, user, *, schema, **k):
            if '"delete"' in schema:
                return {"delete": list(range(1, 9))}  # 157 -> 74: toglie tutto il centro
            return await super().ask_json(system, user, schema=schema, **k)

    f = pipeline.Factory(s, brain=Brain())
    filler = " ".join(["word"] * 12)
    scenes = [{"text": "The hook line.", "on_screen": ""}] + \
        [{"text": f"Fact {k} is here {filler}.", "on_screen": ""} for k in range(1, 9)] + \
        [{"text": "The last line.", "on_screen": ""}]
    out = asyncio.run(f.trim(s.channel("money"), scenes, "#1"))
    words = sum(len(x["text"].split()) for x in out)
    assert 73 <= words <= 118  # resta una storia, non solo hook + chiusura
    f.db.close()


def test_unsourced_claim_is_cut_out_not_rewritten():
    scenes = [{"text": "Star Dust vanished over the Andes in 1947.", "on_screen": "1947"},
              {"text": "Its last Morse word was STENDEC, sent four minutes before landing. "
                       "Locals later reported 50 strange lights over the glacier.", "on_screen": "50 LIGHTS"},
              {"text": "In 1998 climbers found engine parts on Tupungato glacier.", "on_screen": ""},
              {"text": "The ice had carried the wreck down for half a century.", "on_screen": ""},
              {"text": "So what did STENDEC mean?", "on_screen": ""}]
    out, n = pipeline._excise(scenes, ["the number '50'", "Locals reported strange lights over the glacier"], min_words=20)
    text = " ".join(x["text"] for x in out)
    assert n == 1 and "lights" not in text and "STENDEC, sent four minutes" in text
    assert out[1]["on_screen"] == ""  # la scritta "50" non resta senza la frase che la dice
    # una falsità nell'hook o nella chiusura non si toglie: lì serve la riscrittura
    assert pipeline._excise(scenes, ["Star Dust vanished over the Andes in 1947"], min_words=20) is None
    assert pipeline._excise(scenes, ["something nobody said at all here"], min_words=20) is None


def test_image_prompts_never_name_what_must_not_appear():
    from yt_factory import visuals
    out, empty = visuals.positive_prompt("a 1582 Julian calendar on a desk, the object or place only, empty scene, no people")
    assert empty and "people" not in out and "calendar" in out
    out, empty = visuals.positive_prompt("lighthouse keepers at a table, no text, no writing")
    assert not empty and "text" not in out and "keepers" in out


def test_filler_cliches_are_flagged():
    t = "Sweden logged 2,000 sightings. Debate over their origins continues to this day. Il caso rimane un mistero."
    assert len(pipeline._cliches(t)) == 2 and not pipeline._cliches("Sweden logged 2,000 sightings.")


def test_real_photo_only_when_the_line_names_it():
    assert not pipeline._names_in("Wow signal", "Seventy-two seconds. One narrowband burst.")
    assert pipeline._names_in("Jerry Ehman printout", "Days later, Jerry Ehman circled 6EQUJ5 on the printout.")
    assert not pipeline._names_in("Big Ear telescope", "It was so strong it broke the usual noise pattern.")
