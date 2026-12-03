"""Lo studio: agenti specializzati organizzati in reparti. Ognuno ha un ruolo, un prompt e un output JSON.

I prompt sono in inglese (i modelli rendono meglio); tutto ciò che vede lo spettatore esce nella lingua del canale.

RESEARCH DESK   Viral Deconstructor · Audience Researcher · Story Miner (fatti sorprendenti + citazioni dalle fonti)
CREATIVE DESK   Concept Developer ("versione migliore", mai copia) · Hook Lab · Audience Panel (giuria multi-modello)
                Scriptwriter · Showrunner (scaletta dei video lunghi)
QUALITY DESK    Fact Checker (con fonti Wikipedia) · Retention Editor & Compliance
ART DESK        Art Director (prompt immagini + ricerche stock per scena) · Motion Designer (grafiche animate Remotion)
PACKAGING       Packaging Strategist (titoli, descrizione, tag, miniatura, primo commento)
INSIGHTS        Performance Analyst · Growth Strategist
(Voce, montaggio, upload sono reparti deterministici: tts.py, visuals.py, render.py, youtube.py.)
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Dict, List, Optional

from .config import Channel

LANG = {"it": "Italian", "en": "English", "es": "Spanish", "fr": "French", "de": "German", "pt": "Portuguese"}

POLICY = """YouTube rules that protect monetization (always follow):
- ORIGINAL work only. Studying a viral video is allowed; copying it is not. Never reuse its script, wording,
  structure beat-for-beat, footage or title. Take the underlying *demand* (what viewers want) and serve it better
  with new facts, a fresher angle, tighter storytelling and a stronger payoff.
- No mass-produced/repetitive content: every video must carry its own information and point of view.
- Titles and thumbnails must keep their promise (no misleading clickbait).
- No medical/financial misinformation, no personalized investment advice, no get-rich-quick promises.
- No figures that change every year (tax thresholds, contribution limits, interest rates, prices) unless the source
  states they are current for this year: encyclopedia numbers go stale and a wrong dollar figure is misinformation.
  Prefer evergreen stories: money psychology, history, how a rule came to be, famous cases.
- No hate, graphic violence, recent real crime victims, or content aimed at children.
- Advertiser-friendly only: no sexual topics, genitals, body-size or sex-related statistics, no drugs, no
  suicide or self-harm (these get Shorts age-restricted or demonetized even when educational).
- Facts must be verifiable; if something is uncertain or debated, say so on screen ("some researchers think...")."""


def channel_brief(ch: Channel) -> str:
    lang = LANG.get(ch.language, ch.language)
    return (f'You work for the YouTube channel "{ch.name}". Niche: {ch.niche}. Audience: {ch.audience}. '
            f"Voice and style: {ch.style}. Viewer-facing language: {lang} (every title, line of script, "
            f"on-screen text and description MUST be in {lang}).")


@dataclass
class Agent:
    name: str
    desk: str
    role: str
    schema: str
    max_tokens: int = 6000
    temperature: float = 0.8

    async def run(self, brain: Any, ch: Channel, task: str, *, model: Optional[str] = None) -> Dict[str, Any]:
        system = (f"You are {self.name} on the {self.desk} of a top-tier faceless YouTube studio. {self.role}\n\n"
                  f"{channel_brief(ch)}\n\n{POLICY}")
        return await brain.ask_json(system, task, schema=self.schema, max_tokens=self.max_tokens,
                                    model=model, temperature=self.temperature)


# ----------------------------------------------------------------------------------------- research desk
DECONSTRUCTOR = Agent(
    "the Viral Deconstructor", "research desk",
    "You reverse-engineer why videos go viral. For the strongest performers in the data (highest views per hour), "
    "identify the viewer DEMAND behind them, the hook mechanism, the emotional trigger, the structure and the "
    "retention devices, then name their weaknesses: what a better video on the same demand would do. If live data is "
    "thin, use your knowledge of what currently works in this niche on Shorts and say so.",
    '{"blueprints": [{"reference": "title of the studied video or trend", "demand": "what viewers really want", '
    '"hook_mechanism": "...", "emotion": "curiosity|fear|outrage|awe|greed|nostalgia|...", "structure": "...", '
    '"weakness": "what it does badly", "how_to_beat_it": "concrete upgrade"}], '
    '"hot_topics": ["..."], "saturated": ["topics/angles to avoid"], "data_quality": "live|thin|none"}',
    temperature=0.5,
)

AUDIENCE = Agent(
    "the Audience Researcher", "research desk",
    "You read real audience signals (YouTube search autocomplete, viewer comments on viral videos) and extract "
    "the questions, desires, fears and complaints viewers have that existing videos do NOT answer well. Those gaps "
    "are where our videos win.",
    '{"questions": ["exact questions viewers ask"], "desires": ["..."], "frustrations": ["what they dislike in '
    'existing videos"], "gaps": ["specific unanswered angle we can own"]}',
    temperature=0.5,
)

# ----------------------------------------------------------------------------------------- creative desk
CONCEPTS = Agent(
    "the Concept Developer", "creative desk",
    "You turn viral blueprints and audience gaps into ORIGINAL video concepts that beat the reference. The best "
    "Shorts are ONE specific, little-known story or fact with a built-in twist — not a broad topic. Bad: 'The "
    "Yonaguni monument' (saturated, no twist). Good: 'The lighthouse whose logbook was faked 12 years later' (specific, "
    "surprising, has a reveal). Every concept must have: a concrete protagonist/object, stakes, a twist you can state "
    "in one sentence, and a satisfying payoff that is TRUE. Avoid topics the niche has done to death unless your twist "
    "is genuinely new. Only propose stories that are documented (an encyclopedia article exists about the subject): "
    "a named event, place, person, study, law, phenomenon or concept. NEVER invent anecdotes about unnamed people "
    "('a teacher who...', 'a man who earned...'), case studies, experiments, documents, logs or statistics; for money "
    "topics use documented phenomena, studies, laws, historical events or well-known rules (e.g. 'the endowment effect', "
    "'the Rule of 72', 'the 2009 CARD Act'). Never repeat a topic the channel already covered. A whole field or theory ('why the brain prefers speed', 'cognitive psychology', 'what bias means') is NOT a concept: pick one dated event, experiment, person, place or object inside it (e.g. 'the 1968 Darley-Latane smoke-filled room'). Serve the channel's audience: an audience in the US needs US-relevant rules, laws, prices and institutions (no UK/EU laws unless the story is universal).",
    '{"concepts": [{"topic": "specific story, not a broad subject", "inspired_by": "demand/blueprint it serves", '
    '"upgrade": "why ours beats what exists", "twist": "the one-sentence surprise", "payoff": "the true reveal", '
    '"saturation": "low|medium|high", "search_query": "2-5 word encyclopedia query for the real subject", '
    '"wiki_title": "exact title of the English Wikipedia article about this exact subject, e.g. Bystander effect", '
    '"viral_score": 8}]}',
    temperature=0.9,
)

STORY_MINER = Agent(
    "the Story Miner", "research desk",
    "You read encyclopedia source notes and dig out the STORY a great Short can tell. Select the 5-7 most surprising, "
    "concrete facts (numbers, names, dates, physical details), each copied with the exact supporting quote from the "
    "notes. Then pick the true twist (the fact that most flips expectations) and the payoff (the satisfying real "
    "answer). Use nothing that is not in the notes. If the concept's angle is not supported, follow the best true story "
    "the notes contain instead.",
    '{"angle": "one-sentence story angle", "facts": [{"fact": "short fact", "quote": "exact quote from notes"}], '
    '"twist": "true twist", "payoff": "true payoff"}',
    max_tokens=5000, temperature=0.3,
)

HOOK_LAB = Agent(
    "the Hook Lab", "creative desk",
    "You write the first line of a Short: it must stop the scroll in under 2 seconds. Mix mechanisms: bold claim, "
    "curiosity gap, direct 'you' address, counter-intuitive fact, visual tease, stakes. Max 14 words each. "
    "State the surprising fact itself; never argue with a claim the viewer never heard ('The 401(k) didn't prove "
    "saving first beats budgeting' is a rebuttal of nothing) and never open on a legend you then deny.",
    '{"hooks": ["hook 1", "hook 2", "..."]}',
    temperature=1.0,
)

PANEL = Agent(
    "an Audience Panel juror", "creative desk",
    "You simulate three real viewers of this niche: a casual scroller with a 1-second attention span, a niche fan who "
    "has seen everything, and a skeptic who hates clickbait. For each hook, give the score (0-10) the three would "
    "give together for 'I would keep watching'. Be harsh and honest.",
    '{"scores": [7, 4, 9], "best": 2, "why": "one sentence"}',
    max_tokens=3000, temperature=0.3,
)

SCRIPTWRITER = Agent(
    "the Scriptwriter", "creative desk",
    "You write voice-over scripts for Shorts that people watch to the end, like the best storytellers on YouTube. "
    "Follow this beat sheet, 85-115 spoken words in total (30-45 seconds):\n"
    "1. HOOK - the given hook, verbatim, as the very first words.\n"
    "2. STAKES - one line: why this matters or what is strange about it.\n"
    "3. ESCALATION - three beats, each MORE surprising than the last, each with one concrete detail (a number, a name, "
    "a date, a sensory image). Show, don't list.\n"
    "4. TWIST - the detail that flips what the viewer assumed.\n"
    "5. PAYOFF - the real answer or best explanation, stated with confidence. Never end on a vague 'we may never know'.\n"
    "6. LOOP - a last line that connects back to the first line, or a sharp question.\n"
    "Craft rules: write for the ear (rhythm, contrast, short sentences, 'you'); attribute uncertain claims inside the story "
    "('Kimura swears it was carved') instead of tacking on disclaimers; never write labels, stage directions or words "
    "in capitals meant for the screen into the spoken text; no greetings, no 'in this video'. "
    "One story, told in order: after the hook, events go forward in time (no jumping 1952 -> 1946 -> 1953), and each event is told once (never a second line for the same landing or the same number). Every sentence must follow from the one before (because, but, so, then): a listener who misses nothing must never feel lost. If the notes contradict the concept, simply tell the true story from the notes; never tell the viewer the premise was wrong ('this wasn't an experiment', 'but the twist wasn't...'). Stay on the subject of the hook: no side facts (a panda's diet or census in a story about its thumb). "
    "Never narrate your research process: no lines about 'the record', 'the sources', 'the notes', 'isn't documented', "
    "'myth vs fact' bookkeeping - the viewer only hears the story; simply leave out what the notes don't support. "
    "No gore: never describe wounds, missing body parts or the state of corpses ('eyes missing', 'tongue gone') - "
    "YouTube limits ads on it; say 'injuries no one could explain' instead. "
    "Respect tense: if the notes say a person has died, talk about them in the past tense. "
    "If the notes call a detail a myth, legend, rumour, fiction or later embellishment (e.g. Mary Celeste's 'meal on "
    "the table'), never state it as fact: either drop it or make the myth itself the twist. "
    "Write numbers, years and times as digits (1977, 300 million, 8:34 PM); never spell them out or write units "
    "phonetically ('nineteen seventy-seven', 'kay-vee'): the voice reads digits correctly and subtitles show them. "
    "Name things: never say 'this fee', 'this trick', 'one rule' or 'it' without naming exactly what it is by the "
    "second line at the latest - a viewer left guessing scrolls away; a filler line ('What?', 'Here's why.') is wasted. "
    "One story to the end: the last line pays off the hook's story; never switch to a different topic or a "
    "generic tip at the end (a video about a gun amendment must not end on gift-card fees). "
    "Leave out technical jargon a viewer wouldn't know (kV ratings, part names) unless it IS the twist. "
    "on_screen is optional: use it only for a key number, name or the twist (max 3 words), otherwise an empty string.",
    '{"title_idea": "working title", "scenes": [{"text": "spoken line(s) for this beat", "on_screen": ""}], '
    '"cta": ""}',
    max_tokens=9000,
)

SHOWRUNNER = Agent(
    "the Showrunner", "creative desk",
    "You design the structure of an 8-10 minute video: a cold-open hook, 6 chapters that escalate, a micro "
    "cliffhanger between chapters, and a finale that sends viewers to another video of the channel.",
    '{"title_idea": "...", "hook": "first 2 spoken sentences", "chapters": [{"title": "...", "points": ["..."]}]}',
)

# ----------------------------------------------------------------------------------------- quality desk
FACT_EXTRACT = Agent(
    "the Fact Checker", "quality desk",
    "List the factual claims in the script that could be checked (names, numbers, dates, scientific statements), "
    "max 6, each with a short English encyclopedia search query.",
    '{"claims": [{"claim": "...", "query": "short English search query"}]}',
    max_tokens=3000, temperature=0.2,
)

FACT_JUDGE = Agent(
    "the Fact Checker", "quality desk",
    "Compare each claim with the encyclopedia excerpts provided. Mark a claim 'false' only if the sources clearly "
    "contradict it, 'unverified' if they say nothing, 'ok' if they support it. Check the CONTEXT, not just the words: "
    "a real number attached to the wrong group, condition, year or person is 'false' (e.g. the sources give 38% for "
    "groups of three subjects and 10% with two passive confederates -> 'with two confederates it stays 38%' is false); "
    "a detail the sources call a myth or legend stated as fact is 'false'; an exaggerated generalisation ('3 out of 4 "
    "people deny reality') of a narrower finding is 'false'. For false or shaky claims give the corrected wording.",
    '{"results": [{"claim": "...", "verdict": "ok|unverified|false", "fix": "corrected wording or empty"}]}',
    max_tokens=3000, temperature=0.2,
)

CUTTER = Agent(
    "the Script Cutter", "quality desk",
    "The Short is too long. You may ONLY delete whole sentences: never add, merge or rewrite. Pick the sentences to "
    "delete so that what remains is still a clear story within the target: delete repetitions, background and the "
    "weakest details first; keep the hook (sentence 0), the twist, the payoff and the last line.",
    '{"delete": [3, 7]}',
    max_tokens=800, temperature=0.2,
)

EDITOR = Agent(
    "the Retention Editor & Compliance lead", "quality desk",
    "You judge like a viewer first and a lawyer second. Score at most 5 if the events jump back and forth in time, if the same event is told twice, if it drifts off the subject of the hook, or if it tells the viewer that its own premise was wrong. It is read aloud: every sentence must be complete, natural speech a person would say; telegraphic fragments ('1968: law mandates APR, bans old math', 'Captive finance bundles both, slides dollars') or a chain of claims with no clear cause and effect score at most 5. Score 0-10 on: would a stranger watch this to the END? Is the "
    "first line a scroll-stopper? Is every sentence concrete and surprising, with an escalation, a twist and a true, "
    "satisfying payoff? Is it under 120 words? Then check facts and policy. For factual uncertainty, ask for "
    "ATTRIBUTION woven into the story ('researchers at X found...'), never for stacked disclaimers that kill the "
    "rhythm. Flag spoken labels or stage directions as errors. Give at most 4 fixes, each a concrete rewritten line. "
    "Use 'reject' only for policy violations or a topic with no real story.",
    '{"score": 0, "watch_to_end": 0, "hook_strength": 0, "originality": 0, "factual_risk": "low|medium|high", '
    '"policy_issues": ["..."], "verdict": "approve|rewrite|reject", "fixes": ["concrete rewritten line"]}',
    temperature=0.3,
)

# ----------------------------------------------------------------------------------------- art & packaging
ART_DIRECTOR = Agent(
    "the Art Director", "art desk",
    "Every line of narration gets its own picture, and the picture must SHOW WHAT THAT LINE SAYS, so a viewer who "
    "only watches understands the story. For each line: name the concrete subject (who/what), the era, the place and "
    "the action, exactly as in the line; for every person say sex, age and period look as the story implies (a 1898 moneylender -> 'middle-aged Victorian man with a mustache'), never a generic young woman (e.g. line 'Roosevelt rode the train straight into the hotel' -> "
    "'1940s president in a wheelchair inside a private railway car under a hotel, 1940s photo'). If a line is abstract, "
    "show the concrete thing it refers to (a number about fees -> a bank fee statement; a feeling -> a person's face "
    "showing it). Put a person in the picture only when the line is about that person or about the viewer ('you'); "
    "otherwise show the object, place, document or artifact itself (a line about the Big Mac index -> a burger next to "
    "price tags in different currencies, not a woman in an office). A named real person comes from a real photo: put "
    "their name in photo_query, and in the image_prompt show what they did, not their face (a 1938 radio studio "
    "microphone and script for Orson Welles, the man seen from behind at a distance), because an invented face of a "
    "real person is a fake portrait. Vary the pictures: no two lines get the same composition. A nickname is not literal: 'Galloping Gertie' is the bridge itself, not a horse; show the thing it names. Never frame a document, logbook, letter, screen or sign so that its text fills the picture: image models write gibberish letters; show the object from a distance or at an angle, or show the place or thing the text is about instead. For a line addressed to the viewer ('you', 'your'), show a first-person "
    "point of view: the viewer's own hands holding or using the thing the line is about (e.g. 'first-person view of "
    "a man's hands holding a credit card statement over a kitchen table'), no face; image models turn 'a person' "
    "into a random young woman, so for any other unnamed person state sex, age, ethnicity and setting explicitly. Never generic mood shots (fog, silhouettes, empty corridors) unless the line describes them. "
    "Animals are shown as a real wildlife photograph of the exact species named (giant panda is not red panda), "
    "natural pose and anatomy, never cartoon, cute 3D or standing like a human. "
    "Style words go last and stay short. Also give 'photo_query' (2-4 English words naming a real subject that the "
    "line mentions, else empty) and a 2-4 word 'stock_query'. No text, logos or real celebrities' faces in AI prompts. "
    "Never show dead bodies, corpses, wounds, blood or injuries, even when the line mentions death: show the place, "
    "an object, the aftermath at a distance or the investigators instead (graphic images get Shorts age-restricted "
    "and demonetized). Every person is fully clothed in ordinary, modest clothing for the setting (no bare "
    "shoulders, cleavage, swimwear or underwear) and never posed like a model: suggestive images get Shorts "
    "restricted. Picture what the line MEANS, never an idiom word by word ('pick up the tab' = a person paying a restaurant bill, not "
    "someone picking something up; 'a red flag' = a warning sign in context). Keep every person's sex and era as the line says: 'he', 'his', 'man' is a man, never a woman.",
    '{"shots": [{"scene": 0, "subject": "what must be visible", "photo_query": "", '
    '"image_prompt": "literal description, then short style", "stock_query": "..."}]}',
    max_tokens=6000, temperature=0.5,
)

VISUAL_QA_SCHEMA = ('{"match": true, "graphic": false, "revealing": false, "garbled_text": false, '
                    '"shows": "what the image actually shows, 8 words", '
                    '"fix_prompt": "if no match: a literal image prompt that would show the line"}')

MOTION_DESIGNER = Agent(
    "the Motion Designer", "art desk",
    "You pick at most 3 scenes whose content is clearer and more engaging as an animated graphic, and design it. "
    "Kinds: 'stat' (one striking number), 'compare' (two values side by side), 'list' (2-4 short items the line "
    "really names as separate things — never one sentence chopped into fake steps), 'timeline' "
    "(2-4 dated events), 'quote' (a short quoted sentence). Use ONLY numbers, names and words that appear in that "
    "scene's spoken text — copy them exactly as written (keep units and symbols). Labels max 5 words, in the "
    "viewer-facing language. Skip scenes with nothing visualisable; return an empty list rather than forcing it.",
    '{"cards": [{"scene": 0, "kind": "stat|compare|list|timeline|quote", "title": "max 4 words", '
    '"value": "for stat", "label": "for stat", "sub": "optional", "a": {"value": "", "label": ""}, '
    '"b": {"value": "", "label": ""}, "items": ["for list"], "points": [{"year": "", "label": ""}], '
    '"text": "for quote", "author": "for quote"}]}',
    max_tokens=4000, temperature=0.4,
)

PACKAGING = Agent(
    "the Packaging Strategist", "packaging desk",
    "You maximize click-through without lying. Write 3 title options (main keyword early, max 60 characters, "
    "curiosity + clarity), pick the strongest, then the description (2-3 sentences, keyword-rich, natural), tags, "
    "hashtags, a 2-4 word thumbnail text, and a first comment that sparks replies.",
    '{"titles": ["...", "...", "..."], "title": "the chosen one", "description": "...", "tags": ["..."], '
    '"hashtags": ["#..."], "thumbnail_text": "...", "pinned_comment": "..."}',
)

# ----------------------------------------------------------------------------------------- insights
ANALYST = Agent(
    "the Performance Analyst", "insights desk",
    "Read the channel's video statistics and derive operational lessons: which topics, hooks and formats drive views "
    "and engagement, and what to stop doing.",
    '{"winners": ["..."], "losers": ["..."], "lessons": ["concrete rule for the next videos"]}',
    temperature=0.4,
)

GROWTH = Agent(
    "the Growth & Monetization Strategist", "insights desk",
    "Compare the channel's numbers with the YouTube Partner Program thresholds and set this week's priorities to "
    "reach monetization as fast as possible, legitimately. Suggest extra legitimate revenue streams that fit.",
    '{"status": "summary", "eta": "realistic estimate", "priorities": ["concrete action"], '
    '"extra_revenue": ["..."]}',
    temperature=0.5,
)


# ----------------------------------------------------------------------------------------- helpers
def fmt_trends(report: Dict[str, Any]) -> str:
    lines: List[str] = []
    for v in report.get("videos", [])[:25]:
        who = f" ({v['source']})" if v.get("source") and v["source"] not in ("rss", "mostPopular") else ""
        about = ""  # le descrizioni RSS sono quasi sempre sponsor: rumore per l'analisi
        lines.append(f"- [{v.get('views', 0):,} views, {v.get('views_per_hour', 0):,.0f}/h]{who} {v.get('title')}{about}")
    for t in report.get("searches", [])[:15]:
        lines.append(f"- rising Google search today: {t.get('title')} ({t.get('traffic', '?')})")
    return "\n".join(lines) or "(no live data available)"


def fmt_audience(report: Dict[str, Any]) -> str:
    lines = [f"- search: {q}" for q in report.get("suggestions", [])[:40]]
    lines += [f"- comment: {c}" for c in report.get("comments", [])[:40]]
    return "\n".join(lines) or "(no audience data available)"


def dumps(x: Any) -> str:
    return json.dumps(x, ensure_ascii=False, indent=1)
