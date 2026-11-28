"""Gemini planner: a question about the body in, a plan of 1-4 pictures for F13 Espresso out (D-014)."""
from __future__ import annotations

import json
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

from . import config

MAX_TEXT = 500
MAX_REQUEST = 400
MAX_PICTURES = 4
NO_3D_KINDS = {"chart", "map"}
Kind = Literal["diagram", "drawing", "chart", "map"]
View = Literal["front", "side"]
SIDE_PURPOSE = "Side view, used to measure depth"


class PlannerError(Exception):
    pass


class Picture(BaseModel):
    id: str = Field(pattern=r"^p\d+$")
    kind: Kind
    request: str = Field(min_length=1, max_length=MAX_REQUEST)
    labels: bool = True
    language: str = "en"
    photo: bool = False
    make_3d: bool = False
    structures: list[str] = Field(default_factory=list)
    purpose: str = ""
    view: View = "front"
    side_of: str | None = None  # id of the front picture this is the side view of (D-016)


class Plan(BaseModel):
    topic: str = ""
    mock: bool = False
    pictures: list[Picture] = Field(min_length=1, max_length=MAX_PICTURES)


class _DraftPicture(BaseModel):
    """What Gemini fills in; ids, language and the 3D rule are ours to set."""
    kind: Kind
    request: str
    labels: bool
    photo: bool
    make_3d: bool
    structures: list[str]
    purpose: str
    # Optional so an answer without it still validates; empty means no side view (D-016).
    side_view_request: str = ""


class _DraftPlan(BaseModel):
    topic: str
    pictures: list[_DraftPicture]


SYSTEM_INSTRUCTION = """\
You plan pictures that explain a question about the human body. Return 1 to 4 pictures.

Each picture is one self-contained request to an image model that draws only: drawings of real \
things, textbook diagrams, charts from given data or steps, and maps. The image model remembers \
nothing between requests and cannot see the other pictures.

Rules:
- Name the kind of picture explicitly in the request: "..., labelled", "cross-section of ...", \
"flowchart of ...", "timeline of ...", "bar chart of ...", "map of ...".
- Phrase diagrams the way a school textbook names them.
- One subject per picture.
- Put all data into chart requests: the figures, steps or items the chart must show.
- Never refer to another picture ("as above", "the same knee", "picture 1").
- Prefer one anatomical diagram (labelled, or a cross-section if inner structure matters) plus at \
most one chart (a process, a timeline, or a decision tree).
- Set make_3d=true only for anatomical diagrams or drawings, never for charts or maps.
- In structures, list the anatomical structures the picture should show, using standard English \
anatomical names. Leave it empty for charts and maps.
- Keep each request under 400 characters.
- Language: write diagram, drawing and map requests in English, even when the user writes in \
another language; their labels are set separately. A chart's text comes out in the language its \
request is written in, so write chart requests in the user's language (language code "{language}").
- Set labels=true for drawings whose parts should be named. Set photo=false unless a photo of the \
real thing would clearly help.
- purpose: one short sentence saying what the picture explains, in the user's language.
- topic: a short title for the whole question, in the user's language.
- side_view_request: for the one main anatomical picture, if a lateral (side) view of the same \
subject is a standard textbook diagram, also give a request for it, worded like the main request \
but as a lateral view; otherwise leave it empty. Leave it empty for every other picture. When you \
give one, word the main request as the view it is, for example "anterior view of the human knee \
joint, labelled" with side_view_request "lateral view of the human knee joint, labelled". The \
side_view_request names only the normal structure and the view, never the condition, injury or \
treatment: it is used to measure the structure, and a request that names a condition is drawn \
freely instead of as the standard diagram.

Requests that are known to work:
- "the human heart, labelled"
- "cross-section of the human heart, labelled"
- "the DNA double helix, labelled"
- "a labelled plant cell"
- "cross-section of a volcano"
- "flowchart of how a pull request gets merged"
- "timeline of the Berlin Wall: built 1961, Kennedy's speech 1963, fall 1989, reunification 1990"
- "bar chart of votes: Yes 412, No 288, Abstain 37"
- "decision tree for whether to ship on Friday"
"""

REPHRASE_INSTRUCTION = """\
An image model refused a picture request because the words name nothing it can draw. It draws \
only drawings of real things, textbook diagrams, charts with their data or steps, and maps. Write \
one alternative wording of the same picture that names a drawable thing, the way a textbook names \
a diagram (for example "the human heart, labelled" or "cross-section of the human knee joint, \
labelled"). Answer with the request only: plain text, one line, under 400 characters, no quotes.
"""


def _trim(text: str, limit: int) -> str:
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    # Cut at a word so the image model never sees half a word
    cut = text[:limit].rsplit(" ", 1)[0]
    return (cut or text[:limit]).rstrip(" ,;:")


def _check_text(text: str) -> str:
    text = (text or "").strip()
    if not 1 <= len(text) <= MAX_TEXT:
        raise ValueError(f"Question must be 1 to {MAX_TEXT} characters")
    return text


def normalise(draft: _DraftPlan, language: str, *, mock: bool = False, side_views: bool = False) -> Plan:
    pictures = []
    side: tuple[Picture, str] | None = None
    for d in draft.pictures:
        request = _trim(d.request, MAX_REQUEST)
        if not request:
            continue
        pictures.append(Picture(
            id=f"p{len(pictures) + 1}", kind=d.kind, request=request, labels=d.labels, language=language,
            photo=d.photo, make_3d=d.make_3d and d.kind not in NO_3D_KINDS,
            # Same caps as the API's request model, or a plan Gemini wrote could not be posted back as a job
            structures=[s.strip()[:80] for s in d.structures if s and s.strip()][:30],
            purpose=_trim(d.purpose, 500),
        ))
        side_request = _trim(d.side_view_request or "", MAX_REQUEST)
        # Only the first 3D picture gets one: it is measured for depth, nothing else uses it (D-016).
        if side is None and side_request and pictures[-1].make_3d:
            side = (pictures[-1], side_request)
        if len(pictures) == MAX_PICTURES:
            break
    if not pictures:
        raise PlannerError("Gemini returned no usable pictures")
    # The side view counts inside the cap and is the one dropped when the plan is full (D-016).
    if side_views and side is not None and len(pictures) < MAX_PICTURES:
        main, side_request = side
        pictures.append(Picture(
            id=f"p{len(pictures) + 1}", kind=main.kind, request=side_request, labels=main.labels,
            language=language, photo=False, make_3d=False, structures=[], purpose=SIDE_PURPOSE,
            view="side", side_of=main.id,
        ))
    return Plan(topic=_trim(draft.topic, 500), mock=mock, pictures=pictures)


def mock_plan(text: str, language: str = "en") -> Plan:
    text = _check_text(text)
    return Plan(topic=text, mock=True, pictures=[Picture(
        id="p1", kind="diagram", request=_trim(f"{text}, labelled", MAX_REQUEST), labels=True, language=language,
        photo=False, make_3d=True, structures=[], purpose="Sample plan made without Gemini",
    )])


_clients: dict[str, Any] = {}


def _gemini():
    s = config.settings
    try:
        model = s.require_gemini_model()
    except config.ConfigError as exc:
        raise PlannerError(str(exc)) from exc
    if s.gemini_api_key not in _clients:
        from google import genai
        from google.genai import types
        _clients[s.gemini_api_key] = genai.Client(api_key=s.gemini_api_key,
                                                  http_options=types.HttpOptions(timeout=60_000))
    return _clients[s.gemini_api_key], model


async def _generate(client, model: str, contents: str, cfg) -> str:
    from google.genai import errors
    try:
        resp = await client.aio.models.generate_content(model=model, contents=contents, config=cfg)
    except errors.APIError as exc:
        raise PlannerError(f"Gemini error {exc.code}: {exc.message or exc.status or 'request failed'}") from exc
    except Exception as exc:  # network and SDK errors all end the plan the same way for the user
        raise PlannerError(f"Gemini request failed ({type(exc).__name__})") from exc
    text = None
    try:
        text = resp.text
    except (ValueError, AttributeError):
        pass
    if not text:
        fb = getattr(resp, "prompt_feedback", None)
        reason = getattr(fb, "block_reason", None)
        if reason:
            raise PlannerError(f"Gemini blocked the question ({getattr(reason, 'name', reason)})")
        raise PlannerError("Gemini returned an empty answer")
    return text


async def make_plan(text: str, language: str = "en", *, client=None, model: str | None = None,
                    side_views: bool | None = None) -> Plan:
    if side_views is None:
        side_views = config.settings.plan_side_views
    text = _check_text(text)
    if client is None:
        if config.settings.mock_planner:
            return mock_plan(text, language)
        client, model = _gemini()
    from google.genai import types
    cfg = types.GenerateContentConfig(
        system_instruction=SYSTEM_INSTRUCTION.format(language=language),
        response_mime_type="application/json",
        response_schema=_DraftPlan,
        temperature=0.4,
    )
    last = ""
    for _ in range(2):  # one retry: structured output still very occasionally breaks
        raw = await _generate(client, model or "", text, cfg)
        try:
            return normalise(_DraftPlan.model_validate(json.loads(raw)), language, side_views=side_views)
        except (ValueError, ValidationError, PlannerError) as exc:
            last = type(exc).__name__
    raise PlannerError(f"Gemini returned an invalid plan twice ({last})")


async def rephrase(request: str, error: str, *, client=None, model: str | None = None) -> str:
    request = (request or "").strip()
    if client is None:
        if config.settings.mock_planner:
            return _trim(f"{request}, labelled diagram", MAX_REQUEST)
        client, model = _gemini()
    from google.genai import types
    cfg = types.GenerateContentConfig(system_instruction=REPHRASE_INSTRUCTION, response_mime_type="text/plain",
                                      temperature=0.7)
    raw = await _generate(client, model or "", f"Refused request: {request}\nImage model said: {error}", cfg)
    lines = [ln for ln in raw.splitlines() if ln.strip()]
    out = _trim(lines[0].strip().strip("\"'` ") if lines else "", MAX_REQUEST)
    if not out:
        raise PlannerError("Gemini returned an empty rephrasing")
    return out
