"""The picture Gemini is shown when it lays out the parts (D-018).

Drawn from what the parser kept, not from the SVG text: an untrusted SVG never reaches a renderer
that could fetch, script or blow up, and the image shows exactly the parts the builder will make,
each tagged with the Part.name the layout must answer with.
"""
from __future__ import annotations

import io
import logging

import numpy as np
from shapely.geometry import MultiPolygon, Polygon
from shapely.ops import polylabel, unary_union

from . import labels, parse

log = logging.getLogger(__name__)

EDGE = "#333333"
TEXT = "#000000"
HALO = "#ffffff"
FONT_PX = 13.0     # legible to the model at 768 px without hiding the small parts
MAX_PARTS = 400    # a picture with more parts than this is not a teaching picture; draw no names


def _ring_path(poly: Polygon):
    from matplotlib.path import Path
    verts, codes = [], []
    for ring in [poly.exterior, *poly.interiors]:
        pts = np.asarray(ring.coords, float)
        if len(pts) < 3:
            continue
        verts.extend(pts.tolist())
        codes.extend([Path.MOVETO] + [Path.LINETO] * (len(pts) - 2) + [Path.CLOSEPOLY])
    return Path(verts, codes) if verts else None


def _polys(geom) -> list[Polygon]:
    if isinstance(geom, Polygon):
        return [geom] if not geom.is_empty else []
    if isinstance(geom, MultiPolygon):
        return [g for g in geom.geoms if not g.is_empty]
    return [g for g in getattr(geom, "geoms", []) if isinstance(g, Polygon) and not g.is_empty]


def _region_spot(part: labels.PartSpec, later):
    # The name goes where the part is still seen: shapes painted over it would hide the tie
    try:
        own = unary_union([r.geom for r in part.regions])
        seen = own.difference(later) if later is not None else own
        polys = _polys(seen) or _polys(own)
        if not polys:
            return None, None
        big = max(polys, key=lambda g: g.area)
        pt = polylabel(big, tolerance=max(big.length / 200.0, 1e-6))
        return (float(pt.x), float(pt.y)), big
    except Exception:
        return None, None


def _stroke_spot(part: labels.PartSpec, others: np.ndarray) -> tuple[float, float] | None:
    strokes = part.tubes or part.outlines
    if not strokes:
        return None
    best = max(strokes, key=lambda s: float(np.hypot(*np.diff(s.points, axis=0).T).sum()) if len(s.points) > 1 else 0)
    pts = best.points
    if len(pts) == 1:
        return float(pts[0][0]), float(pts[0][1])
    seg = np.hypot(*np.diff(pts, axis=0).T)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    spots = []
    for f in (0.5, 0.35, 0.65, 0.25, 0.75):
        at = cum[-1] * f
        i = int(np.clip(np.searchsorted(cum, at) - 1, 0, len(seg) - 1))
        t = (at - cum[i]) / seg[i] if seg[i] > 0 else 0.0
        spots.append(pts[i] + t * (pts[i + 1] - pts[i]))
    if len(others):
        # Where two strands cross, a name at the crossing could belong to either of them
        clear = [float(np.min(np.hypot(*(others - q).T))) for q in spots]
        k = int(np.argmax(np.asarray(clear) - 1e-9 * np.arange(len(spots))))
    else:
        k = 0
    return float(spots[k][0]), float(spots[k][1])


def _overlaps(a, b) -> bool:
    return not (a[2] <= b[0] or b[2] <= a[0] or a[3] <= b[1] or b[3] <= a[1])


def svg_png(svg: str, size: int = 768) -> bytes | None:
    """PNG of the picture with each part's name printed on it; None on any failure."""
    try:
        return _render(svg, int(size))
    except Exception as exc:  # the layout falls back to words only; it never fails over a picture
        log.warning("picture not rasterised (%s)", type(exc).__name__)
        return None


def _render(svg: str, size: int) -> bytes | None:
    from matplotlib import patheffects
    from matplotlib.backends.backend_agg import FigureCanvasAgg
    from matplotlib.figure import Figure
    from matplotlib.patches import PathPatch

    if size < 64 or size > 4096:
        return None
    parsed = parse.parse_svg(svg)
    parts = labels.group_parts(parsed)
    labels.assign_labels(parsed, parts)
    labels.name_parts(parsed, parts)
    if not parts:
        return None
    minx, miny, w, h = parsed.viewbox
    scale = size / max(w, h)
    spots = _spots(parts) if len(parts) <= MAX_PARTS else []
    # Names that do not fit on their part go in a column beside the drawing, as in a textbook figure
    char_w, line_h = 0.6 * FONT_PX / scale, 1.25 * FONT_PX / scale
    longest = max((len(n) for n, _, _, _ in spots), default=0)
    margin = min(longest * char_w + 3 * line_h, 0.6 * max(w, h)) if spots else 0.0
    x0, x1 = minx - margin, minx + w + margin
    wpx, hpx = max(1, round((x1 - x0) * scale)), max(1, round(h * scale))

    dpi = 100
    fig = Figure(figsize=(wpx / dpi, hpx / dpi), dpi=dpi, facecolor="white")
    FigureCanvasAgg(fig)
    ax = fig.add_axes((0, 0, 1, 1))
    ax.set_xlim(x0, x1)
    ax.set_ylim(miny + h, miny)  # the SVG's own frame: y grows downwards
    ax.set_axis_off()
    ax.set_facecolor("white")
    lw_unit = scale * 72.0 / dpi  # viewBox units -> points

    # Paint order is document order, as in the SVG, so what covers what reads the same (D-018)
    items = []
    for p in parts:
        items += [(r.index, 0, r) for r in p.regions]
        items += [(st.index, 1, st) for st in p.tubes + p.outlines]
    items.sort(key=lambda t: (t[0], t[1]))
    edge_w = max(0.6, 0.0015 * max(w, h) * lw_unit)
    for _, kind, it in items:
        if kind == 0:
            for poly in _polys(it.geom):
                path = _ring_path(poly)
                if path is not None:
                    ax.add_patch(PathPatch(path, facecolor=it.fill, edgecolor=EDGE, linewidth=edge_w))
            continue
        pts = it.points
        if len(pts) < 2:
            continue
        if it.closed:
            pts = np.vstack([pts, pts[:1]])
        lw = max(1.0, it.width * lw_unit)
        if lw >= 2.5:  # a hairline with an edge would read as a thick dark strand
            ax.plot(pts[:, 0], pts[:, 1], color=EDGE, linewidth=lw + 1.2, solid_capstyle="round",
                    solid_joinstyle="round")
        ax.plot(pts[:, 0], pts[:, 1], color=it.color, linewidth=lw, solid_capstyle="round", solid_joinstyle="round")

    halo = [patheffects.withStroke(linewidth=3, foreground=HALO)]
    for name, (x, y), (tx, ty), ha in _place(spots, (minx, miny, w, h), char_w, line_h):
        if (tx, ty) != (x, y):
            ax.plot([x, tx], [y, ty], color=TEXT, linewidth=0.8)
        ax.plot([x], [y], marker="o", markersize=3, color=TEXT)
        ax.text(tx, ty, name, fontsize=FONT_PX * 72.0 / dpi, color=TEXT, ha=ha, va="center",
                fontfamily="DejaVu Sans", path_effects=halo)

    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=dpi, facecolor="white")
    return buf.getvalue()


def _spots(parts) -> list[tuple[str, tuple[float, float], object, bool]]:
    """(name, point on the part, visible shape or None, is a strand) for every named part."""
    by_index = sorted(((r.index, r.geom) for p in parts for r in p.regions), key=lambda t: t[0])
    out = []
    for p in parts:
        if not p.name:
            continue
        if p.regions:
            top = max(r.index for r in p.regions)
            later = [g for i, g in by_index if i > top]
            try:
                cover = unary_union(later) if later else None
            except Exception:
                cover = None
            spot, shape = _region_spot(p, cover)
        else:
            others = [st.points for q in parts if q is not p for st in q.tubes + q.outlines]
            spot, shape = _stroke_spot(p, np.vstack(others) if others else np.empty((0, 2))), None
        if spot is not None:
            out.append((p.name, spot, shape, not p.regions))
    return out


def _place(spots, vb, char_w, line_h):
    """Where each name goes: on its part when it fits there, else in the side column."""
    from shapely.geometry import box as shp_box
    minx, miny, w, h = vb
    dots = [xy for _, xy, _, _ in spots]
    placed: list[tuple[float, float, float, float]] = []
    out = []

    def free(b, own) -> bool:
        if any(_overlaps(b, q) for q in placed):
            return False
        return not any(b[0] < x < b[2] and b[1] < y < b[3] for x, y in dots if (x, y) != own)

    later = []
    for name, (x, y), shape, strand in spots:
        half_w = len(name) * char_w / 2
        b = (x - half_w, y - line_h / 2, x + half_w, y + line_h / 2)
        try:
            fits = shape is not None and shape.buffer(0.15 * line_h).contains(shp_box(*b))
        except Exception:
            fits = False
        if not strand and fits and free(b, (x, y)):
            placed.append(b)
            out.append((name, (x, y), (x, y), "center"))
        else:
            later.append((name, (x, y), half_w))
    # The column nearer to the part, at the row nearest to it that is still free
    gap = line_h
    for name, (x, y), half_w in sorted(later, key=lambda t: t[1][1]):
        left = x < minx + w / 2
        tx = minx - gap if left else minx + w + gap
        width = 2 * half_w
        chosen = None
        for k in range(0, int(h / line_h) + 2):
            for ty in ((y + k * line_h, y - k * line_h) if k else (y,)):
                ty = min(max(ty, miny + line_h / 2), miny + h - line_h / 2)
                b = (tx - width, ty - line_h / 2, tx, ty + line_h / 2) if left else \
                    (tx, ty - line_h / 2, tx + width, ty + line_h / 2)
                if not any(_overlaps(b, q) for q in placed):
                    chosen = (ty, b)
                    break
            if chosen:
                break
        ty, b = chosen or (y, None)
        if b is not None:
            placed.append(b)
        out.append((name, (x, y), (tx, ty), "right" if left else "left"))
    return out
