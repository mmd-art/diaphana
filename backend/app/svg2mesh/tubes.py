"""Stroked paths -> tubes draped on the surface built so far (Teddy-style: paint strokes onto the
surface by projecting them along the view direction)."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import trimesh

SIDES = 10


@dataclass
class TubeMesh:
    vertices: np.ndarray
    faces: np.ndarray
    normals: np.ndarray


def resample(points: np.ndarray, spacing: float, closed: bool, max_samples: int = 400) -> np.ndarray:
    pts = np.asarray(points, float)
    keep = np.concatenate([[True], np.hypot(*np.diff(pts, axis=0).T) > 1e-12])
    pts = pts[keep]
    if closed and len(pts) > 2 and np.hypot(*(pts[0] - pts[-1])) > 1e-12:
        pts = np.vstack([pts, pts[:1]])
    if len(pts) < 2:
        return pts
    seg = np.hypot(*np.diff(pts, axis=0).T)
    s = np.concatenate([[0], np.cumsum(seg)])
    total = s[-1]
    if total <= 0:
        return pts[:1]
    n = int(np.clip(np.ceil(total / spacing), 2, max_samples))
    t = np.linspace(0, total, n + 1 if closed else n)
    out = np.column_stack([np.interp(t, s, pts[:, 0]), np.interp(t, s, pts[:, 1])])
    if closed:
        out = out[:-1]
    return out


def smooth(values: np.ndarray, closed: bool, passes: int = 2) -> np.ndarray:
    v = np.asarray(values, float).copy()
    if len(v) < 3:
        return v
    for _ in range(passes):
        if closed:
            v = 0.25 * np.roll(v, 1, axis=0) + 0.5 * v + 0.25 * np.roll(v, -1, axis=0)
        else:
            inner = 0.25 * v[:-2] + 0.5 * v[1:-1] + 0.25 * v[2:]
            v = np.concatenate([v[:1], inner, v[-1:]])
    return v


def drape(points2d: np.ndarray, radius: float, surface: trimesh.Trimesh | None, closed: bool,
          allow: np.ndarray | None = None, empty_z: float | None = None, bridge: bool = False) -> np.ndarray:
    """Lift each sample to the top surface below it plus the tube radius (z = radius if nothing).

    `allow` masks the surface faces a stroke may rest on, `empty_z` replaces the radius where
    nothing is below, and `bridge` carries the height across gaps between supported samples."""
    xy = smooth(points2d, closed)
    z = np.full(len(xy), radius if empty_z is None else empty_z)
    if surface is not None and len(surface.faces) and len(xy):
        top = float(surface.bounds[1][2]) + 1.0
        origins = np.column_stack([xy, np.full(len(xy), top)])
        dirs = np.tile([0.0, 0.0, -1.0], (len(xy), 1))
        try:
            locs, ray_idx, tri_idx = surface.ray.intersects_location(origins, dirs, multiple_hits=True)
            if allow is not None and len(tri_idx):
                keep = allow[tri_idx]
                locs, ray_idx = locs[keep], ray_idx[keep]
            hit = np.full(len(xy), -np.inf)
            np.maximum.at(hit, ray_idx, locs[:, 2])
            ok = np.isfinite(hit)
            z[ok] = hit[ok] + radius
            if bridge and ok.any() and not ok.all():
                k = np.arange(len(z))
                z[~ok] = np.interp(k[~ok], k[ok], z[ok], period=len(z) if closed else None)
        except Exception:
            pass
    z = smooth(z, closed, passes=3)
    return np.column_stack([xy, z])


def tube(center: np.ndarray, radius: float, closed: bool, sides: int = SIDES) -> TubeMesh | None:
    """Closed tube along a polyline: rings with parallel-transported frames, capped if open."""
    c = np.asarray(center, float)
    if len(c) < 2:
        return None
    if closed:
        tang = np.roll(c, -1, axis=0) - np.roll(c, 1, axis=0)
    else:
        tang = np.gradient(c, axis=0)
    tl = np.linalg.norm(tang, axis=1, keepdims=True)
    if np.all(tl < 1e-12):
        return None
    tang = tang / np.maximum(tl, 1e-12)
    ref = np.array([0.0, 0.0, 1.0]) if abs(tang[0, 2]) < 0.9 else np.array([1.0, 0.0, 0.0])
    nrm = np.cross(tang[0], ref)
    nrm /= np.linalg.norm(nrm)
    normals, binormals = [], []
    for t in tang:
        nrm = nrm - t * np.dot(nrm, t)
        ln = np.linalg.norm(nrm)
        if ln < 1e-9:
            nrm = np.cross(t, ref)
            ln = np.linalg.norm(nrm) or 1.0
        nrm = nrm / ln
        normals.append(nrm)
        binormals.append(np.cross(t, nrm))
    N, B = np.array(normals), np.array(binormals)
    ang = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    dirs = np.cos(ang)[None, :, None] * N[:, None, :] + np.sin(ang)[None, :, None] * B[:, None, :]
    verts = (c[:, None, :] + radius * dirs).reshape(-1, 3)
    vnorm = dirs.reshape(-1, 3)
    m = len(c)
    faces = []
    rings = m if closed else m - 1
    for i in range(rings):
        j = (i + 1) % m
        for k in range(sides):
            k2 = (k + 1) % sides
            a, b, cc, d = i * sides + k, i * sides + k2, j * sides + k2, j * sides + k
            faces.append((a, b, cc))
            faces.append((a, cc, d))
    faces = np.array(faces, dtype=np.int64)
    if not closed:
        start, end = len(verts), len(verts) + 1
        verts = np.vstack([verts, c[0], c[-1]])
        vnorm = np.vstack([vnorm, -tang[0], tang[-1]])
        caps = []
        for k in range(sides):
            k2 = (k + 1) % sides
            caps.append((start, k2, k))
            caps.append((end, (m - 1) * sides + k, (m - 1) * sides + k2))
        faces = np.vstack([faces, np.array(caps, dtype=np.int64)])
    mesh = trimesh.Trimesh(verts, faces, process=False)
    if mesh.volume < 0:
        faces = faces[:, [0, 2, 1]]
    return TubeMesh(verts, faces, vnorm)
