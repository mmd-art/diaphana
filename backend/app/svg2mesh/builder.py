"""SVG -> (GLB bytes, [Part]) behind the ModelBuilder seam (D-014)."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

import numpy as np
import shapely
import trimesh
from matplotlib.tri import LinearTriInterpolator, Triangulation
from shapely import affinity
from shapely.geometry import Polygon
from shapely.ops import unary_union

from . import export, inflate, labels, parse, tubes

LIFT = 0.6              # product brief: base = 0.6 × highest earlier front under the footprint
FRONT_BUDGET = 50000    # front triangles over the whole picture; keeps build < 3 s and GLB small
MIN_TRIS, MAX_TRIS = 80, 4000
# Tuning constant, not from a paper: a big organ's natural peak (its inscribed radius) would dwarf
# the valves and vessels drawn on it, so a part's peak is capped (Ink-and-Ray's per-region scale).
PEAK_CAP = 0.16
MIN_TUBE_R = 0.004      # thinner tubes cannot be seen or clicked at the default camera distance
RASTER = 384


# Layout mode (D-016). Tuning constants, not from a paper: chosen on renders of the F13 samples.
DEPTH_RANGE = 0.36      # centre-plane offset at |z| = 1, × thickness, in a scene 2.0 wide
SHEET_RATIO = 0.3       # a sheet's peak against a solid's at the same depth
CLEAR = 0.012           # how far a later-painted piece's core must stand proud of what it covers, × thickness
CORE = 0.5              # the core is where a piece is at least this fraction of its own peak
TOUCH = 0.03            # outlines this close in the plane count as touching
REACH = 0.15            # a part touching none is tied to its nearest neighbour within this distance
SPREAD = 0.45           # touching parts' planes stay within this × the sum of their half-depths
DEPTH_LIMITS = (0.2, 2.5)
FORMS = ("solid", "sheet", "cord")
MAX_LAYOUT_PARTS = 400
# Tuning constants for telling a drawn pointer from a body part, set on the one live case and
# checked to leave every fixture and sample drawing unchanged (D-017).
POINTER_SHARE = 0.05    # at most this share of its part's area
POINTER_COLOUR = 0.5    # at least this far from the part's main colour, RGB distance on 0..1
POINTER_CROSS = 0.1     # it "crosses" another part when this share of its outline runs along that part
POINTER_NEAR = 0.02     # outlines within this × the shape's own size count as running along each other
ANCHOR_AT = ("front", "centre", "back")
MAX_ANCHORS = 8         # a cord joins two parts; more than a handful is not an attachment list
# A measured half-extent outside this range (scene is 2.0 wide) is a failed registration, not a
# subject: thinner than a sheet or deeper than the picture is wide (D-017).
SPAN_LIMITS = (0.05, 1.5)


@dataclass
class _Place:
    z: float
    depth: float = 1.0
    form: str = "solid"
    anchors: tuple[tuple[str, str], ...] = ()
    rows: object | None = None   # a rowprofile.RowProfile measured from the side view (D-017)


def _finite(v) -> float | None:
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    v = float(v)
    return v if np.isfinite(v) else None


def _read_layout(layout, names: set[str]) -> dict[str, _Place] | None:
    """Keep only the entries we can use; the layout is an estimate from outside and never trusted."""
    if not isinstance(layout, dict):
        return None
    rows = layout.get("parts")
    if not isinstance(rows, list):
        return None
    plan: dict[str, _Place] = {}
    for row in rows[:MAX_LAYOUT_PARTS]:
        if not isinstance(row, dict):
            continue
        name = row.get("name")
        if not isinstance(name, str) or name not in names or name in plan:
            continue
        z = _finite(row.get("z"))
        if z is None:
            continue
        d = _finite(row.get("depth"))
        form = row.get("form")
        plan[name] = _Place(float(np.clip(z, -1.0, 1.0)),
                            1.0 if d is None else float(np.clip(d, *DEPTH_LIMITS)),
                            form if form in FORMS else "solid",
                            _read_anchors(row.get("anchors"), name, names), _read_rows(row.get("profile")))
    return plan or None


def _read_anchors(raw, own: str, names: set[str]) -> tuple[tuple[str, str], ...]:
    if not isinstance(raw, list):
        return ()
    out: list[tuple[str, str]] = []
    for a in raw[:MAX_ANCHORS]:
        if not isinstance(a, dict):
            continue
        to, at = a.get("to"), a.get("at")
        if isinstance(to, str) and to in names and to != own and at in ANCHOR_AT and (to, at) not in out:
            out.append((to, at))
    return tuple(out)


def _read_rows(raw):
    if raw is None:
        return None
    try:
        from . import rowprofile
        return rowprofile.read(raw)
    except Exception:
        return None   # a profile we cannot read only costs the part its measured depth (D-017)


def _read_span(layout) -> float | None:
    v = _finite(layout.get("depth_span")) if isinstance(layout, dict) else None
    return v if v is not None and SPAN_LIMITS[0] <= v <= SPAN_LIMITS[1] else None


class ModelBuilder(Protocol):
    def build(self, svg: str, thickness: float = 1.0, layout: dict | None = None) -> tuple[bytes, list[dict]]: ...


class GeminiBuilder:
    def build(self, svg: str, thickness: float = 1.0) -> tuple[bytes, list[dict]]:
        # TODO: later experiment: ask Gemini for a mesh / depth per part instead of inflating.
        raise NotImplementedError("GeminiBuilder is a later experiment; use InflationBuilder")


@dataclass
class _Piece:
    part: labels.PartSpec
    poly: Polygon
    members: list[tuple[int, Polygon, str]]   # (doc index, normalized geom, fill)
    depth: int
    flat: inflate.Flat | None = None
    prof: inflate.Profile | None = None


class _HeightField:
    """Highest front surface so far, rasterised, for the layering lift."""

    def __init__(self, n: int = RASTER, extent: float = 1.05, floor: float = 0.0):
        self.n, self.ext = n, extent
        self.z = np.full((n, n), floor)
        self.ax = np.linspace(-extent, extent, n)

    def values(self, xy: np.ndarray) -> np.ndarray:
        i, j = self._ij(xy)
        return self.z[i, j]

    def _ij(self, xy):
        k = np.clip(np.round((xy + self.ext) / (2 * self.ext) * (self.n - 1)).astype(int), 0, self.n - 1)
        return k[:, 1], k[:, 0]

    def sample(self, xy: np.ndarray) -> float:
        i, j = self._ij(xy)
        return float(self.z[i, j].max()) if len(xy) else 0.0

    def add(self, flat: inflate.Flat, front: np.ndarray) -> None:
        lo, hi = flat.xy.min(axis=0), flat.xy.max(axis=0)
        cols = np.flatnonzero((self.ax >= lo[0]) & (self.ax <= hi[0]))
        rows = np.flatnonzero((self.ax >= lo[1]) & (self.ax <= hi[1]))
        if len(cols) == 0 or len(rows) == 0:
            i, j = self._ij(flat.xy)
            np.maximum.at(self.z, (i, j), front)
            return
        try:
            interp = LinearTriInterpolator(Triangulation(flat.xy[:, 0], flat.xy[:, 1], flat.faces), front)
            X, Y = np.meshgrid(self.ax[cols], self.ax[rows])
            Z = interp(X, Y)
            vals = np.ma.filled(Z, -np.inf)
            sub = self.z[np.ix_(rows, cols)]
            self.z[np.ix_(rows, cols)] = np.maximum(sub, vals)
        except Exception:
            pass
        i, j = self._ij(flat.xy)
        np.maximum.at(self.z, (i, j), front)


class InflationBuilder:
    @staticmethod
    def _setup(svg: str):
        parsed = parse.parse_svg(svg)
        parts = labels.group_parts(parsed)
        labels.assign_labels(parsed, parts)
        labels.name_parts(parsed, parts)

        minx, miny, w, h = parsed.viewbox
        s = 2.0 / max(w, h)
        cx, cy = minx + w / 2, miny + h / 2

        def norm_geom(g):
            return affinity.affine_transform(g, [s, 0, 0, -s, -cx * s, cy * s])

        def norm_pts(p):
            return np.column_stack([(p[:, 0] - cx) * s, -(p[:, 1] - cy) * s])

        return parts, s, norm_geom, norm_pts

    @staticmethod
    def _stroke_paths(p: labels.PartSpec, s: float, norm_pts):
        """(stroke, radius, resampled centre line) for every stroke build() turns into a tube."""
        out = []
        strokes = [(st, False) for st in p.tubes] + [(st, True) for st in p.outlines]
        for st, outline in strokes:
            r = max(st.radius * s, MIN_TUBE_R * (1.5 if outline else 1.0))
            pts = tubes.resample(norm_pts(st.points), max(r * 1.5, 0.004), st.closed)
            if len(pts) < 2:
                continue
            out.append((st, r, pts))
        return out

    def describe(self, svg: str) -> list[dict]:
        """The parts build() would emit, in manifest order, from parsing alone (D-016)."""
        parts, s, norm_geom, norm_pts = self._setup(svg)
        pieces = self._pieces(parts, norm_geom)
        out = []
        for p in parts:
            polys = [pc.poly for pc in pieces if pc.part is p]
            boxes, area = [], 0.0
            for q in polys:
                boxes.append(q.bounds)
                area += q.area
            for _, r, pts in self._stroke_paths(p, s, norm_pts):
                length = float(np.hypot(*np.diff(pts, axis=0).T).sum())
                # Same test tubes.tube() fails on: a centre line with no length.
                if length <= 1e-12:
                    continue
                lo, hi = pts.min(axis=0) - r, pts.max(axis=0) + r
                boxes.append((lo[0], lo[1], hi[0], hi[1]))
                area += length * 2 * r
            if not boxes:
                continue
            b = np.asarray(boxes, float)
            out.append({"name": p.name, "label": p.label or p.name,
                        "color": self._dominant(p, self._visible_fill(p) if polys else None),
                        "kind": "region" if p.regions else "tube",
                        "bbox": [round(float(v), 5) for v in (b[:, 0].min(), b[:, 1].min(), b[:, 2].max(), b[:, 3].max())],
                        "area": round(area, 6)})
        return out

    @staticmethod
    def _visible_fill(p: labels.PartSpec) -> dict[str, float] | None:
        # Mirrors _face_colors: a later member of the part paints over an earlier one.
        try:
            covered = None
            acc: dict[str, float] = {}
            for r in sorted(p.regions, key=lambda r: -r.index):
                g = r.geom if covered is None else r.geom.difference(covered)
                acc[r.fill] = acc.get(r.fill, 0.0) + g.area
                covered = r.geom if covered is None else covered.union(r.geom)
            return acc or None
        except Exception:
            return None

    def build(self, svg: str, thickness: float = 1.0, layout: dict | None = None) -> tuple[bytes, list[dict]]:
        parts, s, norm_geom, norm_pts = self._setup(svg)
        plan = _read_layout(layout, {p.name for p in parts})
        if plan is not None:
            return self._build_layout(parts, s, norm_geom, norm_pts, thickness, plan, _read_span(layout))

        pieces = self._mesh_pieces(self._pieces(parts, norm_geom), thickness)
        peak = self._peaks(pieces)
        cap = PEAK_CAP * thickness

        visible: dict[int, dict[str, float]] = {}
        field = _HeightField()
        geo: dict[int, list] = {id(p): [] for p in parts}
        surface_parts = []
        for pc in sorted(pieces, key=lambda q: (q.depth, q.part.order)):
            pk = peak[id(pc.part)]
            if pk > cap > 0:
                pc.prof.scale *= cap / pk
            base = LIFT * field.sample(pc.flat.xy)
            blob = inflate.solid(pc.flat, pc.prof, base)
            field.add(pc.flat, blob.front)
            fc = self._face_colors(blob.face_xy, pc.members)
            geo[id(pc.part)].append((blob.vertices, blob.faces, blob.normals, fc))
            self._tally(visible.setdefault(id(pc.part), {}), pc.flat, fc[: len(pc.flat.faces)])
            surface_parts.append((blob.vertices, blob.faces))

        surface = self._merge(surface_parts)
        for p in parts:
            for st, r, pts in self._stroke_paths(p, s, norm_pts):
                center = tubes.drape(pts, r, surface, st.closed)
                tm = tubes.tube(center, r, st.closed and len(pts) > 2)
                if tm is None:
                    continue
                fc = np.tile(export.hex_to_rgb(st.color), (len(tm.faces), 1))
                geo[id(p)].append((tm.vertices, tm.faces, tm.normals, fc))

        return self._finish(parts, geo, visible)

    def _build_layout(self, parts, s, norm_geom, norm_pts, thickness, plan,
                      span: float | None = None) -> tuple[bytes, list[dict]]:
        """Place each part at the depth the layout gives it, keeping the drawing's paint order
        visible from the front (D-016)."""
        pieces = self._mesh_pieces(self._pieces(parts, norm_geom), thickness)
        peak = self._peaks(pieces)
        # With a side view the subject's real depth is known, so estimated parts are placed and
        # sized on the measured scale instead of the relief's: a part the side view could not
        # measure may be as deep as it is wide, up to the subject's own half-depth, or it would
        # sit as a thin plate between measured neighbours (D-017).
        cap = (span if span is not None else PEAK_CAP) * thickness
        unit = (span if span is not None else DEPTH_RANGE) * thickness
        anchored = any(pl.anchors for pl in plan.values())
        solids: list = []

        visible: dict[int, dict[str, float]] = {}
        field = _HeightField(floor=-np.inf)
        geo: dict[int, list] = {id(p): [] for p in parts}
        surface_parts, painted = [], []
        owner = {id(pc.part): pc.part.name for pc in pieces}
        half = {k: self._target_peak(pk, cap, plan.get(owner[k])) for k, pk in peak.items()}
        # Unplanned parts start on the middle plane; _compact and the visibility rule below move them.
        start = {k: unit * plan[owner[k]].z if owner[k] in plan else 0.0 for k in peak}
        # Compacting pulls parts towards each other to hide an estimate's gaps; measured planes
        # are where the parts are, so they are left alone (D-017).
        planes = self._compact(pieces, start, half) if span is None else start
        centre: dict[int, float] = {}
        for pc in sorted(pieces, key=lambda q: (q.depth, q.part.order)):
            pk = peak[id(pc.part)]
            if pk > 0:
                pc.prof.scale *= half[id(pc.part)] / pk
            c = planes[id(pc.part)]
            pl = plan.get(pc.part.name)
            blob = self._measured(pc, pl, thickness)
            if blob is None:
                h = pc.prof.scale * np.sqrt(pc.prof.u)
                # The front view must still show what the SVG painted last, so a piece whose core would
                # sit behind earlier fronts comes forward just enough; its rim may still tuck in.
                core = ~pc.flat.boundary & (h >= CORE * h.max())
                if core.any():
                    need = field.values(pc.flat.xy[core]) + CLEAR * thickness - (c + h[core])
                    need = need[np.isfinite(need)]
                    if len(need):
                        c += max(0.0, float(np.percentile(need, 90)))
                blob = inflate.solid(pc.flat, pc.prof, c, back_ratio=1.0)
            else:
                # A measured part stays where the side view puts it, even if that hides it from
                # the front: moving it would trade a measurement for a guess (D-017).
                c = float(np.median(blob.front[pc.flat.boundary])) if pc.flat.boundary.any() else c
            centre[id(pc.part)] = max(centre.get(id(pc.part), -np.inf), c)
            if anchored:
                solids.append(self._solid_of(pc, blob))
            field.add(pc.flat, blob.front)
            fc = self._face_colors(blob.face_xy, pc.members)
            geo[id(pc.part)].append((blob.vertices, blob.faces, blob.normals, fc))
            self._tally(visible.setdefault(id(pc.part), {}), pc.flat, fc[: len(pc.flat.faces)])
            surface_parts.append((blob.vertices, blob.faces))
            painted.append(np.full(len(blob.faces), pc.depth))

        surface = self._merge(surface_parts)
        order = np.concatenate(painted) if painted else np.zeros(0, int)
        surfaces = self._surfaces(solids)
        for p in parts:
            pl = plan.get(p.name)
            c = centre.get(id(p), unit * pl.z if pl else 0.0)
            for st, r, pts in self._stroke_paths(p, s, norm_pts):
                center = self._anchored(pts, r, st.closed, pl, surfaces, c + r)
                if center is None:
                    # A stroke rests on what was painted before it, as in the drawing; gaps between
                    # supports are bridged so a cord spans them instead of dropping to its plane.
                    center = tubes.drape(pts, r, surface, st.closed, allow=order <= st.index,
                                         empty_z=c + r, bridge=True)
                tm = tubes.tube(center, r, st.closed and len(pts) > 2)
                if tm is None:
                    continue
                fc = np.tile(export.hex_to_rgb(st.color), (len(tm.faces), 1))
                geo[id(p)].append((tm.vertices, tm.faces, tm.normals, fc))

        return self._finish(parts, geo, visible)

    @staticmethod
    def _measured(pc: _Piece, pl: _Place | None, thickness: float):
        """The piece shaped by its side-view rows, or None to inflate it as usual (D-017)."""
        if pl is None or pl.rows is None:
            return None
        try:
            from . import rowprofile
            blob = rowprofile.solid(pc.flat, pc.prof, pl.rows, thickness)
            if np.isfinite(blob.vertices).all() and np.isfinite(blob.normals).all():
                return blob
        except Exception:
            pass
        return None

    @staticmethod
    def _solid_of(pc: _Piece, blob):
        from . import anchor
        n = len(pc.flat.xy)
        back = np.array(blob.front, dtype=float)
        inner = np.flatnonzero(~pc.flat.boundary)
        # Only the first rows after the front sheet are the back sheet: a measured blob appends more.
        back[inner] = blob.vertices[n:n + len(inner), 2]
        return anchor.Solid(pc.part.name, pc.flat, np.asarray(blob.front, float), back)

    @staticmethod
    def _surfaces(solids: list):
        if not solids:
            return None
        try:
            from . import anchor
            return anchor.Surfaces(solids)
        except Exception:
            return None

    @staticmethod
    def _anchored(pts, r: float, closed: bool, pl: _Place | None, surfaces, fallback_z: float):
        """A cord run between the parts it is fixed to, or None to lay it on the surface (D-017)."""
        if pl is None or not pl.anchors or surfaces is None:
            return None
        try:
            from . import anchor
            path = anchor.anchored_path(pts, r, closed, list(pl.anchors), surfaces, fallback_z)
        except Exception:
            return None
        if path is None or len(path) < 2 or not np.isfinite(path).all():
            return None
        return path

    @staticmethod
    def _compact(pieces: list[_Piece], plane: dict[int, float], half: dict[int, float]) -> dict[int, float]:
        """Keep the layout's front-to-back order but close the gaps it leaves, so the model reads
        as one object and not an exploded view. The biggest part is the anchor; each next part,
        biggest first, is clamped into a band around the planes of the placed parts it touches
        in the drawing (or, touching none, the nearest one within reach)."""
        foot: dict[int, list] = {}
        for pc in pieces:
            foot.setdefault(id(pc.part), []).append(pc.poly)
        try:
            shapes = {k: unary_union(v) for k, v in foot.items()}
        except Exception:
            return dict(plane)
        out: dict[int, float] = {}
        for k in sorted(shapes, key=lambda q: -shapes[q].area):
            c, h = plane[k], half[k]
            try:
                dist = sorted((shapes[k].distance(shapes[q]), i, q) for i, q in enumerate(out))
            except Exception:
                dist = []
            near = [q for d, _, q in dist if d <= TOUCH] or [q for d, _, q in dist[:1] if d <= REACH]
            if near:
                # With no band common to every neighbour, the biggest neighbour (placed first) wins.
                near.sort(key=list(out).index)
                bands = [(out[q] - SPREAD * (h + half[q]), out[q] + SPREAD * (h + half[q])) for q in near]
                lo, hi = max(b[0] for b in bands), min(b[1] for b in bands)
                if lo > hi:
                    lo, hi = bands[0]
                c = float(np.clip(c, lo, hi))
            out[k] = c
        # Clamping drags everything towards the anchor's plane; recentre so the model still
        # turns about its middle, as the flat one does.
        w = np.array([shapes[k].area for k in out])
        mid = float(np.dot(w, list(out.values())) / w.sum()) if w.sum() > 0 else 0.0
        return {k: v - mid for k, v in out.items()}

    @staticmethod
    def _target_peak(pk: float, cap: float, pl: _Place | None) -> float:
        base = min(pk, cap) if cap > 0 else pk
        if pl is None:
            return base
        if pl.form == "cord":
            return max(pk, base * pl.depth)
        return base * pl.depth * (SHEET_RATIO if pl.form == "sheet" else 1.0)

    @staticmethod
    def _mesh_pieces(pieces: list[_Piece], thickness: float) -> list[_Piece]:
        total = sum(p.poly.area for p in pieces) or 1.0
        for pc in pieces:
            target = int(np.clip(FRONT_BUDGET * pc.poly.area / total, MIN_TRIS, MAX_TRIS))
            try:
                pc.flat = inflate.triangulate(pc.poly, inflate.max_triangle_area(pc.poly, target))
                if pc.flat is not None:
                    pc.prof = inflate.profile(pc.flat, pc.poly, thickness)
            except Exception:
                pc.flat = None
        return [p for p in pieces if p.flat is not None and p.prof is not None]

    @staticmethod
    def _peaks(pieces: list[_Piece]) -> dict[int, float]:
        peak: dict[int, float] = {}
        for pc in pieces:
            peak[id(pc.part)] = max(peak.get(id(pc.part), 0.0), pc.prof.peak)
        return peak

    @staticmethod
    def _merge(surface_parts) -> trimesh.Trimesh | None:
        if not surface_parts:
            return None
        vs, fs, off = [], [], 0
        for v, f in surface_parts:
            vs.append(v)
            fs.append(f + off)
            off += len(v)
        return trimesh.Trimesh(np.vstack(vs), np.vstack(fs), process=False)

    def _finish(self, parts, geo, visible) -> tuple[bytes, list[dict]]:
        out: list[export.PartMesh] = []
        for p in parts:
            items = geo[id(p)]
            if not items:
                continue
            vs, fs, ns, cs, off = [], [], [], [], 0
            for v, f, n, c in items:
                vs.append(v)
                fs.append(f + off)
                ns.append(n)
                cs.append(c)
                off += len(v)
            out.append(export.PartMesh(p.name, p.label or p.name, "region" if p.regions else "tube",
                                       np.vstack(vs), np.vstack(fs), np.vstack(ns), np.vstack(cs),
                                       self._dominant(p, visible.get(id(p)))))
        if not out:
            raise ValueError("SVG has no region or stroke that can be turned into 3D")
        return export.build_glb(out), export.manifest(out)

    @staticmethod
    def _pointers(parts) -> set[int]:
        """Regions that are a pointer drawn over the picture, not a piece of the body.

        Asked to show an injury, F13 can draw a coloured arrow at it and file the arrow under
        whichever part it starts on (live, 2026-11-28: a red arrow to a torn ligament, filed
        under "skin"). Built in 3D it is a slab of that part lying across the others. It is told
        apart by all of: a colour far from its part's own, a sliver of the part's area, an outline
        that mostly does not run along the rest of its part, and one that runs along at least
        two other parts (D-017)."""
        out: set[int] = set()
        for p in parts:
            if len(p.regions) < 2:
                continue
            try:
                area: dict[str, float] = {}
                for r in p.regions:
                    area[r.fill] = area.get(r.fill, 0.0) + r.geom.area
                total = sum(area.values())
                own = np.array(export.hex_to_rgb(max(area, key=area.get)))
                for r in p.regions:
                    if r.geom.area <= 0 or r.geom.area > POINTER_SHARE * total:
                        continue
                    if np.linalg.norm(np.array(export.hex_to_rgb(r.fill)) - own) < POINTER_COLOUR:
                        continue
                    # Regions arrive already cut to what is visible, so "over" another shape
                    # shows as a shared edge, not an overlap.
                    edge = r.geom.boundary
                    near = POINTER_NEAR * float(np.hypot(*np.subtract(edge.bounds[2:], edge.bounds[:2])))

                    def along(geoms) -> float:
                        return edge.intersection(unary_union(geoms).buffer(near)).length / edge.length

                    if along([q.geom for q in p.regions if q is not r]) > 0.5:
                        continue
                    crossed = sum(along([q.geom for q in other.regions]) > POINTER_CROSS
                                  for other in parts if other is not p and other.regions)
                    if crossed >= 2:
                        out.add(id(r))
            except Exception:
                continue   # a shape we cannot test is built as before
        return out

    @classmethod
    def _pieces(cls, parts, norm_geom) -> list[_Piece]:
        pieces = []
        pointers = cls._pointers(parts)
        for p in parts:
            if not p.regions:
                continue
            members = []
            for r in p.regions:
                if id(r) in pointers:
                    continue
                try:
                    members.append((r.index, norm_geom(r.geom), r.fill))
                except Exception:
                    continue
            if not members:
                continue
            # Same-part shapes repainted on top of each other (outline, then inset lumen) are one
            # solid, not a stack of storeys; their fills survive as face colours.
            try:
                union = unary_union([m[1] for m in members])
            except Exception:
                union = shapely.make_valid(shapely.GeometryCollection([m[1] for m in members]))
            for poly in inflate._polygons(union):
                for q in inflate._prepare(poly, 0.0008):
                    mine = [m for m in members if m[1].intersects(q)]
                    if not mine:
                        continue
                    pieces.append(_Piece(p, q, mine, max(m[0] for m in mine)))
        return pieces

    @staticmethod
    def _face_colors(face_xy: np.ndarray, members) -> np.ndarray:
        cols = np.tile(export.hex_to_rgb(members[0][2]), (len(face_xy), 1))
        if len(members) == 1:
            return cols
        for _, g, fill in sorted(members, key=lambda m: m[0]):
            try:
                inside = shapely.contains_xy(g, face_xy[:, 0], face_xy[:, 1])
            except Exception:
                continue
            cols[inside] = export.hex_to_rgb(fill)
        return cols

    @staticmethod
    def _tally(acc: dict[str, float], flat: inflate.Flat, colors: np.ndarray) -> None:
        a = flat.xy[flat.faces]
        area = 0.5 * np.abs((a[:, 1, 0] - a[:, 0, 0]) * (a[:, 2, 1] - a[:, 0, 1])
                            - (a[:, 2, 0] - a[:, 0, 0]) * (a[:, 1, 1] - a[:, 0, 1]))
        for c in np.unique(colors, axis=0):
            hexc = "#{:02x}{:02x}{:02x}".format(*(int(round(v * 255)) for v in c))
            acc[hexc] = acc.get(hexc, 0.0) + float(area[(colors == c).all(axis=1)].sum())

    @staticmethod
    def _dominant(p: labels.PartSpec, visible: dict[str, float] | None) -> str:
        # The colour a viewer sees most of: an inset lumen painted over a wall wins over the wall.
        if visible:
            return max(visible, key=visible.get)
        if p.regions:
            area: dict[str, float] = {}
            for r in p.regions:
                area[r.fill] = area.get(r.fill, 0.0) + r.geom.area
            return max(area, key=area.get)
        strokes = p.tubes or p.outlines
        return strokes[-1].color if strokes else "#cccccc"
