"""Gemini's estimate of how the named parts of a flat picture sit front to back (D-016, D-018).

Gemini never produces geometry: it says which part is in front, how thick each is, what is
attached to what, where a cord is fixed on the parts it joins, and which side-view names are the
same structures as the front's; the mesh builder places the parts. A missing layout only means the builder
falls back to its plain stacking rules, so every failure here ends in None, never an exception.
"""
from __future__ import annotations

import asyncio
import copy
import html
import json
import logging
import math
import re
from typing import Any

from pydantic import BaseModel

from . import config, planner
from .svg2mesh import raster
from .svg2mesh.labels import slug

log = logging.getLogger(__name__)

Z_MIN, Z_MAX = -1.0, 1.0
DEPTH_MIN, DEPTH_MAX = 0.2, 2.5
FORMS = {"solid", "sheet", "cord"}
MAX_FOCUS = 3
TISSUES = {"bone", "cartilage", "ligament", "tendon", "muscle", "skin", "fat", "artery", "vein", "nerve",
           "membrane", "fluid", "organ", "other"}
AT = {"front": "front", "centre": "centre", "center": "centre", "back": "back"}
MAX_ANCHORS = 4  # a cord runs between two places; more than a few entries is noise, not anatomy
TIMEOUT_S = 45.0
MAX_TEXT = 2000  # an F13 <desc> is a paragraph; anything longer is not a description
# Measured on gemini-3.8-flash: LOW answers in ~7 s against ~20-28 s by default, with the same
# ordering; MINIMAL is refused with a 400 by that model, so LOW is the floor (D-016)
THINKING_LEVEL: str | None = "LOW"
SEED = 13


class _DraftAnchor(BaseModel):
    to: str
    at: str


class _DraftPart(BaseModel):
    name: str
    z: float
    depth: float
    form: str
    attached_to: list[str]
    anchors: list[_DraftAnchor]
    tissue: str


class _DraftPair(BaseModel):
    # A list of pairs, not a dict: Gemini's structured output takes no free-form keys (D-018)
    front: str
    side: str


class _DraftLayout(BaseModel):
    # Field order is the order Gemini writes in: view, then the ordering, then the numbers, so the
    # numbers are written after the model has committed to who is in front of whom
    view: str
    front_to_back: list[str]
    parts: list[_DraftPart]
    side_anterior: str
    side_names: list[_DraftPair]
    focus: list[str]


SYSTEM_INSTRUCTION = """\
You estimate the 3D arrangement of the named parts of a flat labelled picture, so that a simple \
teaching model can be built from it. You never draw or describe geometry. For each part you give \
a few facts; they are an estimate for a teaching model, not a measurement.

You are usually shown the picture itself as an image, with each part's exact name printed on it or \
in a column beside it, joined to the part by a line ending in a dot on the part. When a side-view \
picture exists it is shown as a second image, named the same way. Use the images to see the shapes, \
what overlaps what and where strands start and end; the text gives the same names with their \
positions. If no image is attached, work from the text alone.

Work in this order.

1. view: decide from which direction this picture shows its subject. Use the request, the title and \
the description: they often name the view (front/anterior, back/posterior, side/lateral/medial, from \
above, cross-section or cut). Use the parts shown and their positions as further evidence. If \
nothing tells you, assume the subject is seen from its front. Write one short phrase.

2. front_to_back: list every part name, ordered from the part nearest to the viewer of THIS picture \
to the part farthest away, as the real subject is arranged in space when seen from that direction. \
"Near the viewer" is about this picture's viewing direction, which is not always the subject's own \
front. Parts that sit at the same depth are listed next to each other.

3. parts: for every part, in any order:
- z: the position of the part's centre from the back of the model (-1) to the front, towards the \
viewer (+1). It must agree with front_to_back: a part listed nearer the viewer gets a larger z. \
Spread the values over the whole range: the nearest part close to +1, the farthest close to -1, the \
rest in between in proportion to how far apart they really are. Do not cluster everything near 0 \
unless the parts really lie in one plane. Identical paired structures at the same depth (a left and \
a right one, or an inner and an outer one) get exactly the same z; give two parts different z only \
when one really lies in front of the other. In a cross-section or cut, the parts cut by the plane sit around the \
middle and parts seen through the cut sit behind them.
- depth: how thick the real part is front to back, relative to how wide it appears in the picture, \
from 0.2 to 2.5. 1.0 means about as deep as it looks wide; a thin layer or membrane is far below 1; \
a part much deeper than it looks wide is above 1.
- form: "solid" for a bulky part (a bone, an organ, a muscle belly), "sheet" for a thin layer (a \
cartilage layer, a membrane, a capsule, a valve leaflet), "cord" for a long thin strand (a \
ligament, a tendon, a vessel, a nerve).
- attached_to: names of other parts in the list that this part is physically attached to or joined \
with. Empty if none. Never the part itself.
- tissue: what the part is made of, as one word from this list: bone, cartilage, ligament, tendon, \
muscle, skin, fat, artery, vein, nerve, membrane, fluid, organ, other. Use "organ" for the tissue of \
an organ that is none of the others, and "other" for anything that is not a body tissue (a label \
mark, an implant, a tool) or that you cannot tell. It only decides the colour the part is shown in.
- anchors: only for a part whose form is "cord"; empty for every other part. For each part in its \
attached_to where the real cord is fixed, one entry {to, at}: "to" is that part's name and "at" says \
where on that part, front to back, the cord is fixed, as the viewer of THIS picture sees it: \
"front" (the side of that part facing the viewer), "centre" (about midway through it) or "back" (the \
side facing away). Usually one entry for each end of the cord. A flat picture cannot show this: \
base it on the real structure of the subject.

4. side_anterior: only when a second, side-view picture of the same subject is given: in that side \
view, is the front (anterior side) of the subject towards the "left" or the "right" of the image? \
Otherwise "none".

5. side_names: only when a side-view picture is given, otherwise empty. The two pictures often name \
the same structure differently, or draw as two parts what the other draws as one. For each part of \
THIS picture that is the same real structure as a side-view part with a different name, one pair \
{front: name in this picture, side: name in the side picture}. When this picture draws two or more \
parts (a left and a right one, an inner and an outer one) and the side picture draws them as one, \
each of them gets a pair with that one side name. Leave out parts whose name is the same in both \
pictures and parts the side picture does not show.

6. focus: the names of the parts of THIS picture that the user's question is about: the structure \
the question names as injured, diseased, treated or simply asked about. Usually one part, sometimes \
two or three. Empty when the question is about the subject as a whole or about none of the listed \
parts. It is used to point the part out to the reader; it does not say the picture shows damage.

Rules:
- Answer only for the names in the given lists, each name of this picture exactly once in parts, \
spelled exactly as given.
- Base the answer on the real structure of the subject. When unsure, give your best estimate.

A toy example, not about the body: a wristwatch lying face up, seen from above, with parts glass, \
hands, dial, case, strap. view: "from above". front_to_back: glass, hands, dial, case, strap. \
glass z 0.9 depth 0.2 sheet attached_to [case] anchors []; hands z 0.6 depth 0.2 cord attached_to \
[dial] anchors [{to dial, at front}]; dial z 0.3 depth 0.2 sheet attached_to [case] anchors []; case \
z -0.2 depth 0.8 solid attached_to [glass, dial, strap] anchors []; strap z -0.8 depth 0.3 sheet \
attached_to [case] anchors []. side_anterior: "none". side_names: [].
The same watch with a side-view picture that names the glass "crystal" and draws one "lug" where \
this picture draws "left_lug" and "right_lug": side_names [{front glass, side crystal}, {front \
left_lug, side lug}, {front right_lug, side lug}]; case and strap keep their names and are left out.
"""


def _svg_text(svg: str) -> tuple[str, str]:
    # Only the words: path data can be 130 KB and says nothing Gemini can use (D-016)
    def first(tag: str) -> str:
        m = re.search(rf"<{tag}\b[^>]*>(.*?)</{tag}>", svg or "", re.S | re.I)
        if not m:
            return ""
        text = html.unescape(re.sub(r"<[^>]+>", " ", m.group(1)))
        return " ".join(text.split())[:MAX_TEXT]
    return first("title"), first("desc")


def _num(v: Any) -> str:
    return f"{float(v):.2f}" if isinstance(v, (int, float)) and math.isfinite(v) else "?"


def _part_lines(parts: list[dict]) -> list[str]:
    lines = []
    for p in parts:
        b = list(p.get("bbox") or [])
        box = (f"x {_num(b[0])}..{_num(b[2])}, y {_num(b[1])}..{_num(b[3])}" if len(b) == 4 else "box unknown")
        label = p.get("label") or ""
        lines.append(f"- {p['name']}" + (f" (label \"{label}\")" if label and label != p["name"] else "")
                     + f", {p.get('kind') or 'region'}, {box}, area {_num(p.get('area'))}")
    return lines


def build_message(parts: list[dict], *, topic: str, request: str, svg: str,
                  side_parts: list[dict] | None = None) -> str:
    title, desc = _svg_text(svg)
    out = [f"Question asked by the user: {topic or '(none)'}",
           f"Picture request sent to the image model: {request or '(none)'}"]
    if title:
        out.append(f"Picture title: {title}")
    if desc:
        out.append(f"Picture description: {desc}")
    out += ["",
            "Parts of the picture. Coordinates: drawing centred at 0, x to the right of the image, y up, "
            "the larger side of the drawing spans 2.0. kind \"tube\" means drawn as a line or strand.",
            *_part_lines(parts)]
    if side_parts:
        out += ["", "A second picture shows the same subject from the side. Its parts, same coordinates:",
                *_part_lines(side_parts)]
    else:
        out += ["", "There is no side-view picture: answer side_anterior \"none\"."]
    return "\n".join(out)


def _finite(v: Any) -> float | None:
    if isinstance(v, bool):
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _clamp(v: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, v))


def _resolver(parts: list[dict]):
    exact = {p["name"]: p["name"] for p in parts if p.get("name")}
    by_slug: dict[str, str] = {}
    for p in parts:
        name = p.get("name")
        if not name:
            continue
        # Gemini sometimes answers with the label or changes case and spaces; never with a guess
        for key in (slug(name), slug(p.get("label"))):
            if key:
                by_slug.setdefault(key, name)

    def resolve(raw: Any) -> str | None:
        if not isinstance(raw, str):
            return None
        return exact.get(raw) or by_slug.get(slug(raw))
    return resolve


def _anchors(raw: Any, name: str, resolve) -> list[dict]:
    out: list[dict] = []
    for a in raw if isinstance(raw, list) else []:
        if not isinstance(a, dict) or len(out) >= MAX_ANCHORS:
            continue
        to = resolve(a.get("to"))
        at = AT.get(a.get("at").strip().lower()) if isinstance(a.get("at"), str) else None
        entry = {"to": to, "at": at}
        if to and to != name and at and entry not in out:
            out.append(entry)
    return out


def _side_names(raw: Any, resolve, side_parts: list[dict]) -> dict[str, str]:
    # A dict is accepted too, so a layout read back from our own JSON validates the same way
    pairs = raw.items() if isinstance(raw, dict) else \
        [(e.get("front"), e.get("side")) for e in raw if isinstance(e, dict)] if isinstance(raw, list) else []
    resolve_side = _resolver(side_parts)
    out: dict[str, str] = {}
    for f, sd in pairs:
        front, side = resolve(f), resolve_side(sd)
        # The same name in both pictures already pairs; a map entry would only add noise (D-018)
        if front and side and front != side and front not in out:
            out[front] = side
    return out


def validate(raw: Any, parts: list[dict], *, has_side: bool, side_parts: list[dict] | None = None) -> dict | None:
    """Keep only what can be checked against the given parts; None if too little is left."""
    if not isinstance(raw, dict) or not isinstance(raw.get("parts"), list):
        return None
    resolve = _resolver(parts)
    got: dict[str, dict] = {}
    for e in raw["parts"]:
        if not isinstance(e, dict):
            continue
        name = resolve(e.get("name"))
        if name is None or name in got:
            continue
        z, depth = _finite(e.get("z")), _finite(e.get("depth"))
        if z is None or depth is None:
            continue
        form = e.get("form").strip().lower() if isinstance(e.get("form"), str) else ""
        attached: list[str] = []
        targets = e.get("attached_to") if isinstance(e.get("attached_to"), list) else []
        for a in targets:
            t = resolve(a)
            if t and t != name and t not in attached:
                attached.append(t)
        form = form if form in FORMS else "solid"
        got[name] = {"name": name, "z": round(_clamp(z, Z_MIN, Z_MAX), 3),
                     "depth": round(_clamp(depth, DEPTH_MIN, DEPTH_MAX), 3),
                     "form": form, "attached_to": attached, "source": "gemini"}
        tissue = e.get("tissue").strip().lower() if isinstance(e.get("tissue"), str) else ""
        if tissue in TISSUES:
            got[name]["tissue"] = tissue   # only a colour class; an unknown word is dropped (D-018)
        # Only a cord is run from one anchor to another; on any other form an anchor means nothing (D-018)
        anchors = _anchors(e.get("anchors"), name, resolve) if form == "cord" else []
        if anchors:
            for a in anchors:
                if a["to"] not in attached:
                    attached.append(a["to"])  # an anchor is an attachment, so attached_to names it too
            got[name]["anchors"] = anchors
    # Regions carry the model; a layout that misses most of them would mislead more than help
    regions = [p["name"] for p in parts if p.get("kind") == "region"] or [p["name"] for p in parts]
    if 2 * sum(1 for n in regions if n in got) < len(regions):
        return None
    side = raw.get("side_anterior")
    side = side.strip().lower() if isinstance(side, str) else None
    out = {"source": "gemini", "estimated": True,
           "side_anterior": side if has_side and side in ("left", "right") else None,
           # The builder's order, so two layouts of one picture diff cleanly
           "parts": [got[p["name"]] for p in parts if p["name"] in got]}
    side_parts = [p for p in side_parts or [] if isinstance(p, dict) and isinstance(p.get("name"), str) and p["name"]]
    names = _side_names(raw.get("side_names"), resolve, side_parts) if has_side and side_parts else {}
    if names:  # absent rather than empty, so a layout without a side view keeps its old shape (D-018)
        out["side_names"] = names
    focus: list[str] = []
    for f in (raw.get("focus") if isinstance(raw.get("focus"), list) else [])[:MAX_FOCUS * 4]:
        name = resolve(f)
        if name in got and name not in focus:
            focus.append(name)
    # Pointing at most of the picture points at nothing, so an answer that long is dropped whole (D-018)
    if focus and len(focus) <= MAX_FOCUS:
        out["focus"] = focus
    return out


def _config(thinking_level: str | None):
    from google.genai import types
    kw: dict[str, Any] = {}
    if thinking_level:
        kw["thinking_config"] = types.ThinkingConfig(thinking_level=thinking_level)
    return types.GenerateContentConfig(system_instruction=SYSTEM_INSTRUCTION, response_mime_type="application/json",
                                       response_schema=_DraftLayout, temperature=0.0,
                                       # A fixed seed so the same picture gets the same layout twice
                                       seed=SEED, **kw)


def _images(svg: str, side_svg: str | None) -> list[Any] | None:
    """The pictures as image parts with a caption each; None when the front cannot be drawn."""
    from google.genai import types
    front = raster.svg_png(svg)
    if front is None:
        return None
    out: list[Any] = ["Image 1: the picture to lay out, each part's name printed on or beside it.",
                      types.Part.from_bytes(data=front, mime_type="image/png")]
    side = raster.svg_png(side_svg) if side_svg else None
    if side is not None:
        out += ["Image 2: the side-view picture of the same subject, its parts named the same way.",
                types.Part.from_bytes(data=side, mime_type="image/png")]
    return out


async def _contents(message: str, svg: str, side_svg: str | None) -> Any:
    # Gemini sees the shapes, not only their boxes (D-018); without a picture the words still work
    try:
        images = await asyncio.to_thread(_images, svg, side_svg)
    except Exception as exc:
        log.warning("layout pictures skipped (%s)", type(exc).__name__)
        images = None
    return [message, *images] if images else message


async def make_layout(parts: list[dict], *, topic: str, request: str, svg: str,
                      side_parts: list[dict] | None = None, side_svg: str | None = None, client=None,
                      model=None, thinking_level: str | None = THINKING_LEVEL) -> dict | None:
    parts = [p for p in parts or [] if isinstance(p, dict) and isinstance(p.get("name"), str) and p["name"]]
    if not parts:
        return None
    if client is None:
        if config.settings.mock_planner:
            return None  # no key, no layout: the plain rules apply (D-016)
        try:
            client, model = planner._gemini()
        except planner.PlannerError as exc:
            log.warning("layout skipped: %s", exc)
            return None
    message = build_message(parts, topic=topic, request=request, svg=svg, side_parts=side_parts)
    contents = await _contents(message, svg, side_svg)
    try:
        cfg = _config(thinking_level)
    except Exception as exc:  # an SDK without the thinking field must not cost us the layout
        log.warning("layout thinking config rejected (%s), sending without it", type(exc).__name__)
        cfg = _config(None)
    reason = ""
    for _ in range(2):  # one retry: a second sample usually covers what the first one dropped
        try:
            raw = await asyncio.wait_for(planner._generate(client, model or "", contents, cfg), TIMEOUT_S)
        except asyncio.TimeoutError:
            log.warning("layout skipped: Gemini took longer than %.0f s", TIMEOUT_S)
            return None
        except planner.PlannerError as exc:
            log.warning("layout skipped: %s", exc)
            return None
        except Exception as exc:  # whatever the vendor does, the picture still gets its plain model
            log.warning("layout skipped: Gemini request failed (%s)", type(exc).__name__)
            return None
        try:
            out = validate(json.loads(raw), parts, has_side=bool(side_parts), side_parts=side_parts)
        except ValueError:
            out, reason = None, "invalid JSON"
        else:
            reason = reason if out else "too few of the parts"
        if out:
            return out
    log.warning("layout skipped: Gemini answered twice with %s", reason)
    return None


def merge_layouts(base: dict | None, measured: dict | None) -> dict | None:
    """Where the side view measured a part, its z and depth replace Gemini's estimate (D-016); its
    row profile and the depth span ride along untouched, and Gemini's anchors and name map stay (D-018)."""
    measured_parts, profiles = [], {}
    for e in (measured or {}).get("parts") or []:
        if not isinstance(e, dict) or not isinstance(e.get("name"), str) or not e["name"]:
            continue
        if e.get("profile") is not None and e["name"] not in profiles:
            profiles[e["name"]] = e["profile"]
        z, depth = _finite(e.get("z")), _finite(e.get("depth"))
        if z is not None and depth is not None:
            measured_parts.append((e["name"], _clamp(z, Z_MIN, Z_MAX), _clamp(depth, DEPTH_MIN, DEPTH_MAX)))
    span = (measured or {}).get("depth_span") if isinstance(measured, dict) else None
    if base is None and not measured_parts:
        return None
    if not measured_parts and not profiles and span is None:
        return _copy(base)
    out = _copy(base) if base is not None else {"source": "side_view", "estimated": True,
                                                  "side_anterior": (measured or {}).get("side_anterior"), "parts": []}
    if base is not None and measured_parts:
        out["source"] = "gemini+side_view"
    out["estimated"] = True
    index = {p["name"]: p for p in out["parts"]}
    for name, z, depth in measured_parts:
        if name in index:
            index[name].update(z=z, depth=depth, source="side_view")
        else:
            entry = {"name": name, "z": z, "depth": depth, "form": "solid", "attached_to": [], "source": "side_view"}
            out["parts"].append(entry)
            index[name] = entry
    for name, prof in profiles.items():
        if name in index:
            index[name]["profile"] = copy.deepcopy(prof)
    if span is not None:
        out["depth_span"] = copy.deepcopy(span)
    return out


def _copy(layout: dict) -> dict:
    # Callers keep their own layout dicts; merging must never edit them in place, nested lists included
    return copy.deepcopy(layout)
