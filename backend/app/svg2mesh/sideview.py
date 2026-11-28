"""Measured front-to-back layout from an F13 side view of the same subject (D-016).

F13 draws the front and the side view as two separate diagrams. Where both name the same part,
the side view shows where that part sits front to back and how deep it is, which is a
measurement rather than a guess. The two drawings are not in one coordinate frame, so they are
first registered on their shared vertical axis; if they do not agree, or agree in more than one
way, nothing is returned, because a wrong measurement would silently override a sane default
(D-016).

Every name is matched exactly as InflationBuilder.build names parts, so `parts[].name` is a
manifest `Part.name`. Nothing here knows anatomy: which side of the side image is the front of
the body comes in as `anterior`.
"""
from __future__ import annotations

import itertools
import math
from dataclasses import dataclass, field

import numpy as np
import shapely
from shapely import affinity
from shapely.ops import unary_union

from . import labels, parse

DEPTH_MIN, DEPTH_MAX = 0.2, 2.5          # the contract's range for a thickness multiplier (D-016)
# A piece of a part under this share of its area is a sliver (a stroke tip, a stray fragment) and
# would stretch a bounding box without being where the part is.
MIN_PIECE_SHARE = 0.05
# An edge this close (normalised units, 2.0 = larger frame side) to the drawing's own top or
# bottom is where F13 cut a long bone off, not where the part ends; both views cut at the same
# margin, so such edges would "agree" without being evidence.
CUT_TOL = 0.02
# Agreement thresholds, in front-view normalised units. 0.08 is 4% of the frame side (about 25 px
# on F13's 640 px canvas), roughly the height of the smallest parts F13 labels (a meniscus), so
# beyond it a name plausibly sits on a different structure. A single part missing by more than
# 0.10 on average is set aside as drawn differently in the two views (a "taken away" ghost, a
# section that adds pieces) rather than allowed to bend the fit.
MAX_RMS = 0.08
MAX_PART_MISS = 0.10
# Two consistent fits on different parts that differ by more than this are two readings of the
# drawings; picking one would be a guess.
AMBIGUOUS_SCALE = 1.15
AMBIGUOUS_OFFSET = 0.05
# One generator, one canvas size: a scale outside this range is not the same frame.
SCALE_RANGE = (0.5, 2.0)
MIN_PROFILE_PARTS = 3
# Left and right edges this close in both drawings, for every part that registered, mean one view
# drawn twice. 0.03 is the builder's TOUCH: the distance at which outlines count as the same line.
SAME_VIEW_TOL = 0.03
MAX_REG_PARTS = 12       # 2^12 subsets stays well under the 0.3 s budget
# Per-row profile (D-018). 64 rows over a part's height is a row every ~1-2% of the frame for a
# bone, finer than F13's own outline detail, and 64 line cuts per part keep the whole pair under
# the 0.3 s budget.
PROFILE_ROWS = 64
# Gaussian sigma along the rows, in rows: enough to remove the step a polygon vertex makes in a
# row's extent, small enough (about 2% of a bone's height) to keep a condyle's bulge.
PROFILE_SMOOTH = 1.5
# A row cut shorter than this (front units) is a tangent touch at a rounded end, not a depth.
MIN_ROW_SPAN = 0.004
MAX_NAME_PAIRS = 200     # an untrusted map longer than any drawing's part list is not a map


@dataclass
class _View:
    viewbox: tuple[float, float, float, float]
    named: dict[str, tuple[float, float, float, float]]   # part name -> minx, miny, maxx, maxy
    content: tuple[float, float, float, float]            # every part, named or not
    shapes: dict = field(default_factory=dict)            # part name -> normalised footprint, slivers dropped


@dataclass
class Registration:
    scale: float                 # side_y = scale * front_y + offset, normalised units
    offset: float
    rms: float                   # RMS edge residual, front units
    mode: str                    # "free": scale fitted; "frame": scale fixed by a shared frame
    used: list[str]              # parts that agree under the fit (and get measured)
    dropped: list[str] = field(default_factory=list)   # shared parts that disagree between views
    edges: int = 0


def _view(svg: str) -> _View | None:
    parsed = parse.parse_svg(svg)
    parts = labels.group_parts(parsed)
    labels.assign_labels(parsed, parts)
    # Only parts the SVG itself named can be matched across views: the builder's fallback names
    # (part_1, ...) are positional and would pair unrelated shapes.
    has_name = {id(p) for p in parts if p.key or labels.slug(p.label)}
    labels.name_parts(parsed, parts)

    minx, miny, w, h = parsed.viewbox
    s = 2.0 / max(w, h)
    cx, cy = minx + w / 2, miny + h / 2
    named, every, shapes = {}, [], {}
    for p in parts:
        g = _robust_shape(p)
        if g is None:
            continue
        x0, y0, x1, y1 = g.bounds
        # Same affine as InflationBuilder.build: centred on the viewBox, y up, larger side = 2.0.
        nb = ((x0 - cx) * s, -(y1 - cy) * s, (x1 - cx) * s, -(y0 - cy) * s)
        every.append(nb)
        if id(p) in has_name:
            named[p.name] = nb
            shapes[p.name] = g, (s, cx, cy)
    if not every:
        return None
    a = np.array(every)
    content = (float(a[:, 0].min()), float(a[:, 1].min()), float(a[:, 2].max()), float(a[:, 3].max()))
    return _View(parsed.viewbox, named, content, shapes)


def _normalised(view: _View, name: str):
    """The part's footprint in normalised units; built only for parts that get a profile."""
    g, (s, cx, cy) = view.shapes[name]
    return affinity.affine_transform(g, [s, 0, 0, -s, -cx * s, cy * s])


def _robust_shape(p: labels.PartSpec):
    """The part's union with slivers dropped (its bounds are the part's robust bounding box).

    A bbox of the union rather than an area-weighted spread: a side section often draws one part
    as several separated pieces (cartilage on two bones), and the part's front-to-back extent is
    the span they cover, which a weighted spread would shrink by an amount that depends on how
    the pieces are split. Slivers are dropped first so a stroke tip cannot stretch the box. Parts
    with no fill fall back to their stroke outlines, which `footprint()` already buffers.
    """
    geoms = [g for g in p.footprint() if g is not None and not g.is_empty]
    if not geoms:
        return None
    u = unary_union(geoms)
    pieces = list(getattr(u, "geoms", [u]))
    total = sum(g.area for g in pieces)
    if total <= 0:
        return None
    g = unary_union([g for g in pieces if g.area >= MIN_PIECE_SHARE * total])
    b = g.bounds
    if not all(math.isfinite(v) for v in b) or b[2] <= b[0] or b[3] <= b[1]:
        return None
    return g


def _edges(name: str, front: _View, side: _View, side_name: str | None = None):
    """(part, front_y, side_y) for the part's bottom and top, skipping edges cut by the frame."""
    f, s = front.named[name], side.named[side_name or name]
    out = []
    for k in (1, 3):
        if abs(f[k] - front.content[k]) <= CUT_TOL or abs(s[k] - side.content[k]) <= CUT_TOL:
            continue
        out.append((name, f[k], s[k]))
    return out


@dataclass
class _Fit:
    parts: tuple[str, ...]
    a: float
    b: float
    rms: float
    edges: int


def _fit(per: dict[str, list], parts, scale: float | None) -> _Fit | None:
    """Least squares on the parts' edges; `scale` fixed means only the offset is fitted.

    Accepted only with three edges or more (a fit through as many edges as unknowns has zero
    residual and proves nothing; two parts each offering one edge agree with any shift) and with
    every part inside MAX_PART_MISS.
    """
    obs = [o for n in parts for o in per[n]]
    fy = np.array([o[1] for o in obs], dtype=float)
    sy = np.array([o[2] for o in obs], dtype=float)
    if scale is None:
        if len(obs) < 3 or np.ptp(fy) < 0.05:
            return None
        a, b = (float(v) for v in np.polyfit(fy, sy, 1))
    else:
        if len(obs) < 3:
            return None
        a, b = scale, float(np.mean(sy - scale * fy))
        # The frame hypothesis says both drawings fill the same span of one canvas; a shift beyond
        # what a single part may miss by contradicts it.
        if abs(b) > MAX_PART_MISS:
            return None
    if not (math.isfinite(a) and math.isfinite(b)) or not (SCALE_RANGE[0] <= a <= SCALE_RANGE[1]):
        return None
    res = (sy - (a * fy + b)) / a   # read back in front units so thresholds ignore the side's scale
    for n in parts:
        miss = [abs(r) for o, r in zip(obs, res) if o[0] == n]
        if float(np.mean(miss)) > MAX_PART_MISS:
            return None
    rms = float(np.sqrt(np.mean(res ** 2)))
    if rms > MAX_RMS:
        return None
    return _Fit(tuple(parts), a, b, rms, len(obs))


def _consensus(per, names, scale) -> tuple[_Fit | None, bool]:
    """Largest set of parts that agree on one fit; (fit, ambiguous).

    Exhaustive over subsets rather than fit-then-trim: with four or five shared parts, one part
    drawn elsewhere pulls a joint fit toward itself and the trim then throws out an honest part.
    """
    for k in range(len(names), 1, -1):
        fits = [f for sub in itertools.combinations(names, k) if (f := _fit(per, sub, scale))]
        if not fits:
            continue
        fits.sort(key=lambda f: f.rms)
        best = fits[0]
        for f in fits[1:]:
            if f.rms > 1.5 * best.rms + 0.005:
                break
            if abs(math.log(f.a / best.a)) > math.log(AMBIGUOUS_SCALE) or abs(f.b - best.b) > AMBIGUOUS_OFFSET:
                return None, True
        return best, False
    return None, False


def _same_frame(front: _View, side: _View) -> float | None:
    """Scale implied by a shared frame, or None.

    When both views come on the same canvas and their drawings span the same height of it, the
    generator has drawn both at one scale; that pins the one unknown the shared parts often
    cannot settle (two parts, each with one usable edge, fit any scale).
    """
    fw, fh = front.viewbox[2:]
    sw, sh = side.viewbox[2:]
    if abs(fw - sw) > 0.02 * fw or abs(fh - sh) > 0.02 * fh:
        return None
    if abs(front.content[1] - side.content[1]) > CUT_TOL or abs(front.content[3] - side.content[3]) > CUT_TOL:
        return None
    return (side.content[3] - side.content[1]) / (front.content[3] - front.content[1])


def register(front: _View, side: _View, shared: list[str]) -> Registration | None:
    per = {n: _edges(n, front, side) for n in shared}
    # Parts whose every edge is cut by the frame cannot be checked, so they are not measured.
    names = sorted((n for n in shared if per[n]), key=lambda n: -len(per[n]))[:MAX_REG_PARTS]
    if len(names) < 2:
        return None
    best, _ = _consensus(per, names, None)
    mode = "free"
    if best is None:
        scale = _same_frame(front, side)
        if scale is None:
            return None
        best, _ = _consensus(per, names, scale)
        mode = "frame"
        if best is None:
            return None
    used = list(best.parts)
    for n in shared:
        if n in used or not per[n]:
            continue
        miss = [abs((sy - (best.a * fy + best.b)) / best.a) for _, fy, sy in per[n]]
        if float(np.mean(miss)) <= MAX_PART_MISS:
            used.append(n)
    dropped = [n for n in shared if n not in used]
    if len(dropped) * 2 > len(shared):
        return None   # most shared names disagree: the two drawings are not of one thing
    return Registration(best.a, best.b, best.rms, mode, sorted(used), dropped, best.edges)


def _pairs(names, front: _View, side: _View, shared: list[str]) -> dict[str, str]:
    """The usable entries of an untrusted front-to-side name map (D-018).

    An exactly shared name wins over a mapped one: F13 naming the part the same way in both
    drawings is evidence, a map from Gemini is a reading of them.
    """
    if not isinstance(names, dict):
        return {}
    out = {}
    for k, v in itertools.islice(names.items(), MAX_NAME_PAIRS):
        if isinstance(k, str) and isinstance(v, str) and k in front.named and v in side.named and k not in shared:
            out[k] = v
    return out


def _checked(name: str, side_name: str, front: _View, side: _View, reg: Registration) -> bool:
    """The same agreement test register() applies to shared parts it did not fit on."""
    obs = _edges(name, front, side, side_name)
    if not obs:
        return False   # every edge cut by the frame: nothing shows the pair is one structure
    miss = [abs((sy - (reg.scale * fy + reg.offset)) / reg.scale) for _, fy, sy in obs]
    return float(np.mean(miss)) <= MAX_PART_MISS


def _smooth(v: np.ndarray, sigma: float) -> np.ndarray:
    r = int(math.ceil(3 * sigma))
    if r < 1 or len(v) < 3:
        return v
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    return np.convolve(np.pad(v, r, mode="edge"), k, mode="valid")


def _profile(name: str, side_name: str, front: _View, side: _View, reg: Registration,
             centre: float, sign: float) -> dict | None:
    """Front-to-back centre and half depth of a part, row by row, in front-view units (D-018)."""
    f0, f1 = front.named[name][1], front.named[name][3]
    if f1 - f0 <= 1e-9:
        return None
    geom = _normalised(side, side_name)
    fy = np.linspace(f0, f1, PROFILE_ROWS)
    sy = reg.scale * fy + reg.offset
    x0, x1 = side.content[0] - 1.0, side.content[2] + 1.0
    cuts = shapely.intersection(geom, shapely.linestrings([[(x0, y), (x1, y)] for y in sy]))
    b = shapely.bounds(cuts)   # NaN where the row misses the part
    # The outer span, not the pieces: a section cuts a curved or hollow part (a ring, cartilage
    # lining two bones, an outline-only part) more than once, and the solid built from the front
    # outline has one cross-section per row, which must reach both of the part's faces (D-018).
    lo, hi = b[:, 0], b[:, 2]
    ok = np.isfinite(lo) & np.isfinite(hi) & ((hi - lo) / reg.scale >= MIN_ROW_SPAN)
    if ok.sum() < 2:
        return None
    mid = sign * ((lo + hi) / 2 - centre) / reg.scale
    half = (hi - lo) / 2 / reg.scale
    # Rows the side view does not cover take the nearest covered row (np.interp holds the ends and
    # bridges gaps): past a frame cut the bone continues as it was drawn last, and a registration
    # residual must not pinch a part's end to nothing (D-018).
    mid = np.interp(fy, fy[ok], mid[ok])
    half = np.interp(fy, fy[ok], half[ok])
    mid, half = _smooth(mid, PROFILE_SMOOTH), _smooth(half, PROFILE_SMOOTH)
    if not (np.isfinite(mid).all() and np.isfinite(half).all()):
        return None
    return {"y": [round(float(v), 4) for v in fy], "mid": [round(float(v), 4) for v in mid],
            "half": [round(float(max(v, 0.0)), 4) for v in half]}


def analyse(front_svg: str, side_svg: str, anterior: str, names: dict[str, str] | None = None):
    """(partial Layout | None, Registration | None): measure_side_view with its working; may raise."""
    if anterior not in ("left", "right"):
        return None, None
    front, side = _view(front_svg), _view(side_svg)
    if front is None or side is None:
        return None, None
    shared = sorted(n for n in front.named if n in side.named)
    if len(shared) < 2:
        return None, None
    reg = register(front, side, shared)
    if reg is None:
        return None, None
    if _same_view(front, side, reg):
        return None, reg
    sx0, _, sx1, _ = side.content
    mid, half = (sx0 + sx1) / 2, (sx1 - sx0) / 2
    if half <= 1e-9:
        return None, reg
    sign = 1.0 if anterior == "right" else -1.0
    # One number per part forgives a loose fit; a profile trusts it row by row, so it asks for
    # more parts to agree than the two a registration can pass with (D-018).
    rows_ok = len(reg.used) >= MIN_PROFILE_PARTS
    # Mapped pairs are measured but never fitted on: a wrong pair from Gemini could bend the fit or
    # make it ambiguous and so lose every measurement, and a map must not change what the shared
    # names alone measure. They pass the same per-part agreement test as a shared part (D-018).
    pairs = [(n, n) for n in reg.used]
    pairs += [(n, sn) for n, sn in sorted(_pairs(names, front, side, shared).items())
              if _checked(n, sn, front, side, reg)]
    out = []
    for n, sn in pairs:
        f, s = front.named[n], side.named[sn]
        front_w = f[2] - f[0]
        side_w = (s[2] - s[0]) / reg.scale
        z = sign * ((s[0] + s[2]) / 2 - mid) / half
        depth = side_w / front_w if front_w > 1e-9 else float("nan")
        if not (math.isfinite(z) and math.isfinite(depth)):
            continue
        row = {"name": n, "z": round(float(np.clip(z, -1.0, 1.0)), 4),
               "depth": round(float(np.clip(depth, DEPTH_MIN, DEPTH_MAX)), 4),
               "form": "solid", "attached_to": [], "source": "side_view"}
        prof = _profile(n, sn, front, side, reg, mid, sign) if rows_ok else None
        if prof is not None:
            row["profile"] = prof
        out.append(row)
    if sum(1 for n, sn in pairs[: len(reg.used)] if any(p["name"] == n for p in out)) < 2:
        return None, reg
    layout = {"source": "side_view", "estimated": True, "side_anterior": anterior, "parts": out}
    if rows_ok:
        layout["depth_span"] = round(float(half / reg.scale), 4)
    return layout, reg


def _same_view(front: _View, side: _View, reg: Registration) -> bool:
    """True when the "side" drawing shows its parts where the front drawing does, left to right.

    Asked for a lateral view, F13 sometimes draws the front again (live, 2026-11-28: the request
    named a torn ligament and came back as a second front view). Measured as a side view it would
    report every part as deep as it is wide. A real side view cannot put every shared part at the
    front view's own left and right edges (D-018)."""
    if not reg.used:
        return False
    for n in reg.used:
        f, s = front.named[n], side.named[n]
        if abs(s[0] / reg.scale - f[0]) > SAME_VIEW_TOL or abs(s[2] / reg.scale - f[2]) > SAME_VIEW_TOL:
            return False
    return True


def measure_side_view(front_svg: str, side_svg: str, anterior: str,
                      names: dict[str, str] | None = None) -> dict | None:
    """A partial Layout measured from the side view, or None when the views cannot be trusted (D-016).

    `names` maps a front part name to the side view's name for the same structure (D-018).
    """
    try:
        layout, _ = analyse(front_svg, side_svg, anterior, names)
        return layout
    except Exception:
        return None  # odd input from a vendor must never cost the picture its default depth
