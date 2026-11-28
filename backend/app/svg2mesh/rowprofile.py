"""A solid whose depth follows a per-row profile measured from a side view (D-017).

Plain inflation (inflate.py) makes every part as deep as it is wide, so from the side the model is
a flat relief. When the F13 side view measures a part, each row y of the front picture knows where
the part sits front to back (`mid`) and how deep it is (`half`). The front outline stays exactly
the front drawing; only z changes:

    front_z(x, y) = mid(y) + thickness * half(y) * w(x, y)
    back_z(x, y)  = mid(y) - thickness * half(y) * w(x, y)

w is the Poisson inflation shape √u divided by its own (smoothed) maximum along the row, so each
horizontal cross-section keeps inflation's rounded, vertical-at-the-rim section and reaches the
measured depth at its ridge, and w = 0 on the outline, where front and back still meet.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
from matplotlib.tri import LinearTriInterpolator, Triangulation

from . import inflate

MAX_ROWS = 512   # sideview.py writes 64; an untrusted list far longer than that is not a profile
# The drawing spans 2.0; a centre or half depth beyond 10 is not a measurement in these units.
MAX_ABS = 10.0
# Rows and samples per row for the row-wise ridge of √u: 128 rows resolve a condyle's waist on a
# 2.0-high picture; 192 samples per row keep the sampled ridge within ~1% of the vertex maximum.
RIDGE_ROWS, RIDGE_SAMPLES = 128, 192
# Smoothing of that ridge along y, in ridge rows: a row's sampled maximum jumps where the outline
# has a corner, and the jump would show as a crease across the part.
RIDGE_SMOOTH = 2.0


@dataclass
class RowProfile:
    y: np.ndarray      # ascending, front-view units
    mid: np.ndarray    # centre front to back, positive towards the viewer
    half: np.ndarray   # half depth, >= 0


def _numbers(v) -> np.ndarray | None:
    if not isinstance(v, (list, tuple)) or not (2 <= len(v) <= MAX_ROWS):
        return None
    if any(isinstance(x, bool) or not isinstance(x, (int, float)) for x in v):
        return None
    a = np.asarray(v, dtype=float)
    if not np.isfinite(a).all() or np.abs(a).max() > MAX_ABS:
        return None
    return a


def read(raw) -> RowProfile | None:
    """A profile from a layout entry, or None; the layout comes from outside and is never trusted (D-017)."""
    if not isinstance(raw, dict):
        return None
    y, mid, half = (_numbers(raw.get(k)) for k in ("y", "mid", "half"))
    if y is None or mid is None or half is None or not (len(y) == len(mid) == len(half)):
        return None
    if (half < 0).any():
        return None
    order = np.argsort(y, kind="stable")
    y, mid, half = y[order], mid[order], half[order]
    # Two rows at one y give two depths for one row: there is no telling which one was measured.
    if not (np.diff(y) > 0).all():
        return None
    return RowProfile(y, mid, half)


def _smooth(v: np.ndarray, sigma: float) -> np.ndarray:
    r = int(math.ceil(3 * sigma))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    return np.convolve(np.pad(v, r, mode="edge"), k, mode="valid")


def _row_ridge(flat: inflate.Flat, s: np.ndarray) -> np.ndarray:
    """Per vertex: the smoothed maximum of s along the vertex's row."""
    lo, hi = flat.xy.min(axis=0), flat.xy.max(axis=0)
    ry = np.linspace(lo[1], hi[1], RIDGE_ROWS)
    ridge = np.zeros(RIDGE_ROWS)
    try:
        interp = LinearTriInterpolator(Triangulation(flat.xy[:, 0], flat.xy[:, 1], flat.faces), s)
        X, Y = np.meshgrid(np.linspace(lo[0], hi[0], RIDGE_SAMPLES), ry)
        ridge = np.ma.filled(interp(X, Y), 0.0).max(axis=1)
    except Exception:
        pass
    # Vertices are exact samples of s; a row's sampled maximum must not sit below them.
    k = np.clip(np.round((flat.xy[:, 1] - lo[1]) / max(hi[1] - lo[1], 1e-12) * (RIDGE_ROWS - 1)).astype(int),
                0, RIDGE_ROWS - 1)
    np.maximum.at(ridge, k, s)
    # A running maximum over neighbours before smoothing, so the smoothed ridge stays at or above
    # the row's own peak almost everywhere and w rarely needs clipping.
    p = np.pad(ridge, 1, mode="edge")
    ridge = np.maximum.reduce([p[:-2], p[1:-1], p[2:]])
    ridge = _smooth(ridge, RIDGE_SMOOTH)
    return np.interp(flat.xy[:, 1], ry, ridge)


def _normals(vertices: np.ndarray, faces: np.ndarray) -> np.ndarray:
    tri = vertices[faces]
    fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])   # length = 2 × area: area-weighted
    n = np.zeros_like(vertices)
    for k in range(3):
        np.add.at(n, faces[:, k], fn)
    return n


def _split_chords(flat: inflate.Flat, vertices: np.ndarray, back_id: np.ndarray,
                  front_f: np.ndarray, back_f: np.ndarray):
    """Separate the two sheets along chords: inner edges whose two ends are both on the outline.

    Outline vertices are shared by front and back, so such a chord (a box corner cut off by one
    triangle) would be an edge of four faces and the solid would not be closed. In each sheet the
    faces on a chord are re-fanned around their own centre, through their own chord midpoints, so
    the chord itself no longer exists. Rewrites front_f / back_f in place (the first fan triangle
    keeps the face's slot) and returns (new vertices, extra faces).
    """
    F = flat.faces
    e = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), axis=1)
    uniq, counts = np.unique(e, axis=0, return_counts=True)
    chords = {tuple(c) for c in uniq[(counts == 2) & flat.boundary[uniq].all(axis=1)]}
    if not chords:
        return [], []
    hit = [i for i, f in enumerate(F) if any(tuple(sorted((f[k], f[(k + 1) % 3]))) in chords for k in range(3))]
    new_v, extra_f = [], []
    nxt = len(vertices)

    def add(p):
        nonlocal nxt
        new_v.append(p)
        nxt += 1
        return nxt - 1

    for sheet, ids, faces, flip in ((0, np.arange(len(flat.xy)), front_f, False), (1, back_id, back_f, True)):
        mids: dict = {}
        for i in hit:
            ring = []
            for k in range(3):
                a, b = F[i, k], F[i, (k + 1) % 3]
                ring.append(ids[a])
                key = tuple(sorted((a, b)))
                if key in chords:
                    if key not in mids:
                        mids[key] = add((vertices[ids[a]] + vertices[ids[b]]) / 2)
                    ring.append(mids[key])
            g = add(vertices[ids[F[i]]].mean(axis=0))
            tris = [(ring[k], ring[(k + 1) % len(ring)], g) for k in range(len(ring))]
            if flip:
                tris = [(t[0], t[2], t[1]) for t in tris]
            faces[i] = tris[0]
            extra_f.extend(tris[1:])
    return [np.asarray(new_v)], [np.asarray(extra_f, dtype=faces.dtype)]


def solid(flat: inflate.Flat, prof: inflate.Profile, rows: RowProfile, thickness: float = 1.0) -> inflate.Blob:
    """Same Blob contract as inflate.solid, with z from the measured rows (D-017)."""
    n = len(flat.xy)
    s = np.sqrt(np.maximum(prof.u, 0.0))
    ridge = _row_ridge(flat, s)
    w = np.where(ridge > 1e-12, s / np.maximum(ridge, 1e-12), 0.0)
    w = np.clip(w, 0.0, 1.0)
    w[flat.boundary] = 0.0
    y = flat.xy[:, 1]
    # Outside the measured rows np.interp holds the end values (D-017).
    mid = np.interp(y, rows.y, rows.mid)
    h = thickness * np.interp(y, rows.y, rows.half) * w

    inner = np.flatnonzero(~flat.boundary)
    back_id = np.arange(n)
    back_id[inner] = n + np.arange(len(inner))
    front_z = mid + h
    vertices = np.vstack([np.column_stack([flat.xy, front_z]),
                          np.column_stack([flat.xy[inner], (mid - h)[inner]])])
    front_f = flat.faces.copy()
    back_f = back_id[flat.faces][:, [0, 2, 1]]
    extra_v, extra_f = _split_chords(flat, vertices, back_id, front_f, back_f)
    vertices = np.vstack([vertices, *extra_v])
    # Front faces first, one per flat face, as inflate.solid orders them (the builder reads the
    # first len(flat.faces) faces as the front).
    faces = np.vstack([front_f, back_f, *extra_f])
    fxy = vertices[faces][:, :, :2].mean(axis=1)

    normals = _normals(vertices, faces)
    # On the outline both sheets are vertical (√u has an infinite slope there), so the true normal
    # is the outline's outward normal in the plane whatever mid(y) does; the face average of a
    # thin front and back fan would tilt it and shade a band along the rim.
    g = inflate._vertex_gradients(flat, prof.u)[flat.boundary]
    gl = np.linalg.norm(g, axis=1, keepdims=True)
    rim = np.column_stack([-g / np.maximum(gl, 1e-30), np.zeros(len(g))])
    keep = gl[:, 0] > 1e-30
    idx = np.flatnonzero(flat.boundary)
    normals[idx[keep]] = rim[keep]
    ln = np.linalg.norm(normals, axis=1, keepdims=True)
    bad = ln[:, 0] < 1e-12
    normals = normals / np.maximum(ln, 1e-30)
    # A vertex whose faces all collapsed (zero half depth) has no surface direction; face the viewer.
    normals[bad] = [0.0, 0.0, 1.0]
    return inflate.Blob(vertices, faces, flat, front_z, fxy, normals)
