"""Run a cord in 3D from one anchored part to another instead of laying it on the skin (D-017).

The layout says, per cord, which parts it is fixed to and where on each, front to back as the
viewer sees it. This module only does geometry: names are opaque strings, and every input from
outside (names, `at` values, coordinates) is checked before use, so junk gives None, not an error.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from matplotlib.tri import LinearTriInterpolator, Triangulation

from . import inflate, tubes

PLACES = ("front", "centre", "back")

# Tuning constants, not from a paper: picked on the F13 knee sample in a scene 2.0 wide.
TOUCH = 0.03        # same meaning as builder.TOUCH: outlines this close in the plane count as touching
PROUD = 0.5         # an end on a sheet stands this × the radius out of it, so half the cord shows there
SAMPLE_RINGS = (0.5, 1.0)   # sample discs at these fractions of the sample radius, plus the centre
SAMPLE_SPOKES = 8
BACK_LEAN = 0.15    # a buried stretch surfaces on the back only if it runs this far (× the part's depth) behind the middle
EASE = 0.3          # depth changes this much slower along the stretch over an anchored part than over a gap


@dataclass
class Solid:
    name: str
    flat: inflate.Flat
    front: np.ndarray
    back: np.ndarray


@dataclass
class _Piece:
    front: LinearTriInterpolator
    back: LinearTriInterpolator
    seg_a: np.ndarray   # (k, 2) outline edge starts
    seg_b: np.ndarray   # (k, 2) outline edge ends
    lo: np.ndarray
    hi: np.ndarray


def _xy(a) -> np.ndarray:
    try:
        v = np.asarray(a, float)
    except Exception:
        return np.zeros((0, 2))
    if v.ndim == 1 and v.size == 2:
        v = v[None, :]
    if v.ndim != 2 or v.shape[1] != 2:
        return np.zeros((0, 2))
    return v


def _piece(s: Solid) -> _Piece | None:
    try:
        xy = np.asarray(s.flat.xy, float)
        faces = np.asarray(s.flat.faces, np.int64)
        front = np.asarray(s.front, float).ravel()
        back = np.asarray(s.back, float).ravel()
        n = len(xy)
        if (xy.ndim != 2 or xy.shape[1] != 2 or n < 3 or len(front) != n or len(back) != n
                or faces.ndim != 2 or faces.shape[1] != 3 or len(faces) == 0
                or faces.min() < 0 or faces.max() >= n):
            return None
        if not (np.isfinite(xy).all() and np.isfinite(front).all() and np.isfinite(back).all()):
            return None
        tri = Triangulation(xy[:, 0], xy[:, 1], faces)
        # Edges used by one triangle are the outline, whatever the boundary flags say.
        e = np.sort(np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), axis=1)
        uniq, counts = np.unique(e, axis=0, return_counts=True)
        rim = uniq[counts == 1]
        return _Piece(LinearTriInterpolator(tri, front), LinearTriInterpolator(tri, back),
                      xy[rim[:, 0]], xy[rim[:, 1]], xy.min(axis=0), xy.max(axis=0))
    except Exception:
        return None


def _interp(f: LinearTriInterpolator, xy: np.ndarray) -> np.ndarray:
    try:
        return np.ma.filled(np.ma.asarray(f(xy[:, 0], xy[:, 1]), float), np.nan)
    except Exception:
        return np.full(len(xy), np.nan)


class Surfaces:
    """The front and back sheets of every built part, looked up by name (D-017)."""

    def __init__(self, solids: list[Solid]):
        self._parts: dict[str, list[_Piece]] = {}
        for s in solids or []:
            if not isinstance(getattr(s, "name", None), str):
                continue
            pc = _piece(s)
            if pc is not None:
                self._parts.setdefault(s.name, []).append(pc)

    def names(self) -> set[str]:
        return set(self._parts)

    def span(self, name: str, xy: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        q = _xy(xy)
        lo = np.full(len(q), np.nan)
        hi = np.full(len(q), np.nan)
        ok = np.isfinite(q).all(axis=1)
        if not ok.any():
            return lo, hi
        for pc in self._parts.get(name, []) if isinstance(name, str) else []:
            b, f = _interp(pc.back, q[ok]), _interp(pc.front, q[ok])
            lo[ok] = np.fmin(lo[ok], b)
            hi[ok] = np.fmax(hi[ok], f)
        bad = ~(np.isfinite(lo) & np.isfinite(hi))
        lo[bad], hi[bad] = np.nan, np.nan
        return lo, hi

    def nearest(self, name: str, xy: np.ndarray) -> np.ndarray:
        q = _xy(xy)
        out = np.full((len(q), 2), np.nan)
        pieces = self._parts.get(name, []) if isinstance(name, str) else []
        ok = np.isfinite(q).all(axis=1)
        if not pieces or not ok.any():
            return out
        p = q[ok]
        cand = np.full((len(p), 2), np.nan)
        dist = np.full(len(p), np.inf)
        for pc in pieces:
            if len(pc.seg_a) == 0:
                continue
            d = pc.seg_b - pc.seg_a
            ll = np.maximum((d * d).sum(axis=1), 1e-30)
            t = np.clip(((p[:, None, :] - pc.seg_a[None]) * d[None]).sum(axis=2) / ll, 0.0, 1.0)
            foot = pc.seg_a[None] + t[..., None] * d[None]
            dd = ((p[:, None, :] - foot) ** 2).sum(axis=2)
            k = dd.argmin(axis=1)
            dk = dd[np.arange(len(p)), k]
            better = dk < dist
            cand[better], dist[better] = foot[better, k[better]], dk[better]
        inside = np.isfinite(self.span(name, p)[1])
        cand[inside] = p[inside]
        out[ok] = cand
        return out


def _anchors(anchors, names: set[str]) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    seen = set()
    for a in anchors if isinstance(anchors, (list, tuple)) else []:
        try:
            to, at = a
        except Exception:
            continue
        if not isinstance(to, str) or not isinstance(at, str):
            continue
        at = "centre" if at == "center" else at
        if to in names and at in PLACES and to not in seen:
            seen.add(to)
            out.append((to, at))
    return out


def _gap(surfaces: Surfaces, name: str, xy: np.ndarray) -> np.ndarray:
    near = surfaces.nearest(name, xy)
    d = np.hypot(*(near - xy).T)
    return np.where(np.isfinite(d), d, np.inf)


def _end_depth(surfaces: Surfaces, name: str, at: str, end: np.ndarray, radius: float) -> float | None:
    """Depth for a cord end fixed to `name`, read from a disc of the part around the end, so one
    odd triangle cannot decide it (D-017)."""
    near = surfaces.nearest(name, end[None])[0]
    if not np.isfinite(near).all():
        return None
    r = max(3.0 * radius, TOUCH)
    centre = near
    step = near - end
    ln = float(np.hypot(*step))
    # An end drawn just outside the part would read the rim, where front and back meet and every
    # place looks the same; move the disc a radius inside, along the way the end points in.
    if ln > 1e-9:
        centre = near + step / ln * r
    ang = np.linspace(0, 2 * np.pi, SAMPLE_SPOKES, endpoint=False)
    ring = np.column_stack([np.cos(ang), np.sin(ang)])
    disc = np.vstack([centre[None]] + [centre + f * r * ring for f in SAMPLE_RINGS])
    lo, hi = surfaces.span(name, disc)
    ok = np.isfinite(lo) & np.isfinite(hi)
    if not ok.any():
        lo, hi = surfaces.span(name, near[None])
        ok = np.isfinite(lo) & np.isfinite(hi)
        if not ok.any():
            return None
    b, f = float(np.median(lo[ok])), float(np.median(hi[ok]))
    if at == "front":
        return f + PROUD * radius
    if at == "back":
        return b - PROUD * radius
    return 0.5 * (b + f)


def _run(gap: np.ndarray, reach: float, from_end: bool) -> int:
    """How many samples, counted from one end, lie over (or touching) the part."""
    g = gap[::-1] if from_end else gap
    off = np.flatnonzero(g > reach)
    return int(off[0]) if len(off) else len(g)


def _surfaced(surfaces: Surfaces, xy: np.ndarray, z: np.ndarray, r: float) -> np.ndarray:
    """Move the stretches that run inside a solid onto its nearer sheet.

    A cord buried in a part cannot be seen or tapped, and a cord fixed at the centre of a part it
    is drawn along would be buried over its whole length; on the nearer sheet it keeps the side
    of the part the layout gave it and stays in view (D-017)."""
    out = np.array(z, dtype=float)
    for name in sorted(surfaces.names()):
        back, front = surfaces.span(name, xy)
        ok = np.isfinite(back) & np.isfinite(front)
        inside = ok & (out > back - PROUD * r) & (out < front + PROUD * r)
        if not inside.any():
            continue
        # One side per part, or the cord would weave through it. Anything not clearly in the
        # back half goes to the viewer's side: that is the side the drawing shows the cord on.
        lean = float(np.mean(((out - 0.5 * (back + front)) / np.maximum(front - back, 1e-9))[inside]))
        out[inside] = (front + PROUD * r if lean >= -BACK_LEAN else back - PROUD * r)[inside]
    if len(out) >= 3:
        ends = out[[0, -1]].copy()
        out = tubes.smooth(out, False, passes=3)
        out[[0, -1]] = ends
    return out


def anchored_path(points2d: np.ndarray, radius: float, closed: bool,
                  anchors: list[tuple[str, str]], surfaces: Surfaces, fallback_z: float) -> np.ndarray | None:
    """(n, 3) centre line for tubes.tube, or None when it cannot be anchored (D-017)."""
    try:
        return _anchored_path(points2d, radius, closed, anchors, surfaces, fallback_z)
    except Exception:
        return None


def _anchored_path(points2d, radius, closed, anchors, surfaces, fallback_z):
    if closed or not isinstance(surfaces, Surfaces):
        return None
    pts = _xy(points2d)
    if len(pts) < 2 or not np.isfinite(pts).all():
        return None
    r = float(radius) if isinstance(radius, (int, float)) and np.isfinite(radius) and radius > 0 else 0.0
    fz = float(fallback_z) if isinstance(fallback_z, (int, float)) and np.isfinite(fallback_z) else 0.0
    usable = _anchors(anchors, surfaces.names())
    if not usable:
        return None
    xy = tubes.smooth(pts, False)
    # A drawn end is the centre of the cord's round cap, which reaches a radius further, so an end
    # counts as touching a part when the outlines would: within TOUCH plus that radius (D-017).
    reach = TOUCH + r
    ends = xy[[0, -1]]
    gaps = {to: _gap(surfaces, to, ends) for to, _ in usable}

    pick: list[tuple[str, str] | None] = [None, None]
    best = np.inf
    for a in usable:
        for b in usable:
            if a[0] == b[0]:
                continue
            ga, gb = gaps[a[0]][0], gaps[b[0]][1]
            if ga <= reach and gb <= reach and ga + gb < best:
                best, pick = ga + gb, [a, b]
    if pick[0] is None:
        # Only one end reaches an anchored part (a cord drawn as several strokes, or one anchor):
        # fix the end closest to any part and let the other sit at the caller's depth.
        cands = [(gaps[a[0]][e], e, a) for a in usable for e in (0, 1) if gaps[a[0]][e] <= reach]
        if not cands:
            return None
        _, e, a = min(cands, key=lambda c: (c[0], c[1]))
        pick[e] = a

    z_end = [fz, fz]
    runs = [0, 0]
    for e in (0, 1):
        if pick[e] is None:
            continue
        to, at = pick[e]
        z = _end_depth(surfaces, to, at, ends[e], r)
        if z is None or not np.isfinite(z):
            pick[e] = None
            continue
        z_end[e] = z
        runs[e] = _run(_gap(surfaces, to, xy), reach, from_end=e == 1)
    if pick[0] is None and pick[1] is None:
        return None

    n = len(xy)
    seg = np.hypot(*np.diff(xy, axis=0).T)
    # Depth moves along arc length; over an anchored part it moves slower, so the cord leaves the
    # part near the depth it is fixed at and does most of its travel across the gap (D-017).
    rate = np.ones(n - 1)
    if runs[0]:
        rate[: max(runs[0] - 1, 0)] = EASE
    if runs[1]:
        rate[n - 1 - max(runs[1] - 1, 0):] = EASE
    rate = tubes.smooth(rate, False, passes=3) if len(rate) >= 3 else rate
    w = np.concatenate([[0.0], np.cumsum(seg * np.maximum(rate, 1e-6))])
    total = w[-1]
    t = w / total if total > 1e-12 else np.linspace(0.0, 1.0, n)
    # Smoothstep keeps the ends tangent to their sheets and stays monotonic on [0, 1].
    t = t * t * (3.0 - 2.0 * t)
    z = _surfaced(surfaces, xy, z_end[0] + (z_end[1] - z_end[0]) * t, r)
    out = np.column_stack([xy, z])
    return out if np.isfinite(out).all() else None
