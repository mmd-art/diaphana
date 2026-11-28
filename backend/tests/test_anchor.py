"""Cords run from one anchored part to the other in 3D (D-017). Synthetic shapes are sample data."""
from pathlib import Path

import numpy as np
import pytest
from shapely.geometry import Point, box

from app.svg2mesh import inflate, tubes
from app.svg2mesh.anchor import Solid, Surfaces, anchored_path
from app.svg2mesh.builder import InflationBuilder

FIXTURE = Path(__file__).parent / "fixtures" / "f13_knee_front_view.svg"


def make_solid(name, poly, base=0.0, back_ratio=1.0, target=400):
    flat = inflate.triangulate(poly, inflate.max_triangle_area(poly, target))
    blob = inflate.solid(flat, inflate.profile(flat, poly), base, back_ratio=back_ratio)
    n = len(flat.xy)
    back = blob.front.copy()
    inner = np.flatnonzero(~flat.boundary)
    back[inner] = blob.vertices[n:, 2]
    return Solid(name, flat, blob.front, back)


@pytest.fixture
def two():
    # Two blocks one above the other with a gap of 0.2 between them, like two bones at a joint.
    top = make_solid("a", box(-0.3, 0.1, 0.3, 0.5), base=0.05)
    bottom = make_solid("b", box(-0.3, -0.5, 0.3, -0.1), base=-0.05)
    return top, bottom, Surfaces([top, bottom])


def line(p, q, n=40):
    t = np.linspace(0, 1, n)[:, None]
    return np.asarray(p, float) * (1 - t) + np.asarray(q, float) * t


def test_span_inside_and_outside(two):
    top, _, s = two
    lo, hi = s.span("a", np.array([[0.0, 0.3], [0.0, 0.0], [5.0, 5.0]]))
    peak = top.front.max()
    assert hi[0] == pytest.approx(peak, rel=0.05)
    assert lo[0] == pytest.approx(0.05 - (peak - 0.05), rel=0.1)
    assert np.isnan(lo[1]) and np.isnan(hi[1]) and np.isnan(lo[2])
    assert s.names() == {"a", "b"}
    lo, hi = s.span("nope", np.array([[0.0, 0.3]]))
    assert np.isnan(lo).all() and np.isnan(hi).all()


def test_span_takes_outermost_of_overlapping_pieces():
    small = make_solid("p", Point(0, 0).buffer(0.1), base=0.0)
    big = make_solid("p", Point(0, 0).buffer(0.3), base=0.0)
    lo, hi = Surfaces([small, big]).span("p", np.array([[0.0, 0.0]]))
    assert hi[0] == pytest.approx(big.front.max(), rel=0.05)
    assert lo[0] == pytest.approx(-big.front.max(), rel=0.05)


def test_nearest(two):
    _, _, s = two
    q = np.array([[0.0, 0.3], [0.0, 0.0], [0.5, 0.3]])
    near = s.nearest("a", q)
    assert np.allclose(near[0], q[0])
    assert near[1] == pytest.approx([0.0, 0.1], abs=1e-6)
    assert near[2] == pytest.approx([0.3, 0.3], abs=1e-6)
    assert np.isnan(s.nearest("nope", q)).all()


def test_front_to_back_across_gap_is_monotonic(two):
    top, bottom, s = two
    r = 0.02
    path = anchored_path(line([0.0, 0.25], [0.05, -0.25]), r, False, [("a", "front"), ("b", "back")], s, 0.0)
    assert path is not None and np.isfinite(path).all()
    a_lo, a_hi = s.span("a", path[:1, :2])
    b_lo, b_hi = s.span("b", path[-1:, :2])
    assert path[0, 2] == pytest.approx(a_hi[0] + 0.5 * r, abs=0.02)
    assert path[-1, 2] == pytest.approx(b_lo[0] - 0.5 * r, abs=0.02)
    assert path[0, 2] > 0.1 and path[-1, 2] < -0.1
    assert (np.diff(path[:, 2]) <= 1e-12).all()
    # The xy still follows the drawing from the front.
    assert np.allclose(path[:, :2], tubes.smooth(line([0.0, 0.25], [0.05, -0.25]), False))


def test_ends_pick_the_part_they_lie_in(two):
    _, _, s = two
    # Anchors listed in the opposite order to the stroke direction.
    path = anchored_path(line([0.0, 0.25], [0.0, -0.25]), 0.02, False, [("b", "back"), ("a", "front")], s, 0.0)
    assert path[0, 2] > 0 > path[-1, 2]


def test_centre_anchor(two):
    _, _, s = two
    path = anchored_path(line([0.0, 0.25], [0.0, -0.25]), 0.02, False, [("a", "centre"), ("b", "centre")], s, 0.0)
    # A cord fixed at the centre of a part it is drawn over is brought to the viewer's side of
    # that part, where the drawing shows it, instead of being buried (D-017).
    for k, name, y in ((0, "a", 0.25), (-1, "b", -0.25)):
        lo, hi = s.span(name, np.array([[0.0, y]]))
        assert path[k, 2] == pytest.approx(hi[0] + 0.5 * 0.02, abs=0.01)


def test_end_drawn_just_outside_still_anchors_off_the_rim(two):
    _, _, s = two
    # Ends sit 0.02 outside each block: inside the reach, and the depth is read inside the part.
    path = anchored_path(line([0.0, 0.08], [0.0, -0.08]), 0.01, False, [("a", "front"), ("b", "back")], s, 0.0)
    assert path is not None
    assert path[0, 2] > 0.1 and path[-1, 2] < -0.1


def test_one_anchor_other_end_at_fallback(two):
    _, _, s = two
    path = anchored_path(line([0.0, 0.25], [0.8, 0.9]), 0.02, False, [("a", "front")], s, -0.3)
    assert path[0, 2] > 0.1
    assert path[-1, 2] == pytest.approx(-0.3)
    # Surfacing the stretch over the part may lift it a little before the cord falls away.
    assert (np.diff(path[:, 2]) <= 5e-3).all()


def test_cord_in_two_strokes_meets_at_fallback(two):
    _, _, s = two
    anchors = [("a", "front"), ("b", "back")]
    upper = anchored_path(line([0.0, 0.25], [0.0, 0.0]), 0.02, False, anchors, s, 0.0)
    lower = anchored_path(line([0.0, 0.0], [0.0, -0.25]), 0.02, False, anchors, s, 0.0)
    assert upper[0, 2] > 0.1 and upper[-1, 2] == pytest.approx(0.0)
    assert lower[0, 2] == pytest.approx(0.0) and lower[-1, 2] < -0.1


def test_closed_and_unreachable_give_none(two):
    _, _, s = two
    ring = np.column_stack([np.cos(np.linspace(0, 6, 30)), np.sin(np.linspace(0, 6, 30))]) * 0.1 + [0, 0.3]
    assert anchored_path(ring, 0.01, True, [("a", "front")], s, 0.0) is None
    assert anchored_path(line([0.8, 0.8], [0.9, 0.9]), 0.01, False, [("a", "front")], s, 0.0) is None


@pytest.mark.parametrize("pts,radius,anchors,fz", [
    (np.zeros((0, 2)), 0.01, [("a", "front")], 0.0),
    (np.array([[0.0, 0.3]]), 0.01, [("a", "front")], 0.0),
    (np.array([[0.0, 0.3], [np.nan, 0.0]]), 0.01, [("a", "front")], 0.0),
    (line([0.0, 0.25], [0.0, -0.25]), 0.01, [("zzz", "front"), ("a", "sideways")], 0.0),
    (line([0.0, 0.25], [0.0, -0.25]), 0.01, [], 0.0),
    (line([0.0, 0.25], [0.0, -0.25]), 0.01, None, 0.0),
    (line([0.0, 0.25], [0.0, -0.25]), 0.01, ["a", 3, ("a",), (None, "front")], 0.0),
    ("junk", 0.01, [("a", "front")], 0.0),
    (np.ones((5, 3)), 0.01, [("a", "front")], 0.0),
])
def test_junk_gives_none(two, pts, radius, anchors, fz):
    _, _, s = two
    assert anchored_path(pts, radius, False, anchors, s, fz) is None


def test_junk_numbers_still_give_a_sane_path(two):
    _, _, s = two
    pts = line([0.0, 0.25], [0.0, -0.25])
    for radius, fz in [(np.nan, 0.0), (-1.0, np.inf), (0.0, np.nan)]:
        path = anchored_path(pts, radius, False, [("a", "front")], s, fz)
        assert path is not None and np.isfinite(path).all()


def test_two_point_stroke(two):
    _, _, s = two
    path = anchored_path(np.array([[0.0, 0.25], [0.0, -0.25]]), 0.02, False, [("a", "front"), ("b", "back")], s, 0.0)
    assert path.shape == (2, 3) and path[0, 2] > path[1, 2]


def test_bad_solids_are_skipped():
    good = make_solid("a", box(0, 0, 1, 1))
    broken = Solid("b", good.flat, good.front[:3], good.back)
    nan = Solid("c", good.flat, np.full_like(good.front, np.nan), good.back)
    s = Surfaces([good, broken, nan, None, Solid(None, good.flat, good.front, good.back)])
    assert s.names() == {"a"}
    assert Surfaces([]).names() == set()
    assert anchored_path(line([0.5, 0.5], [2, 2]), 0.01, False, [("a", "front")], Surfaces([]), 0.0) is None


def fixture_solids():
    b = InflationBuilder()
    parts, s, norm_geom, norm_pts = b._setup(FIXTURE.read_text())
    pieces = b._mesh_pieces(b._pieces(parts, norm_geom), 1.0)
    # Sample placement for the test only: femur in front of the tibia by a little.
    base = {"femur": 0.03, "tibia": -0.03}
    solids = []
    for pc in pieces:
        if pc.part.name not in base:
            continue
        blob = inflate.solid(pc.flat, pc.prof, base[pc.part.name], back_ratio=1.0)
        n = len(pc.flat.xy)
        back = blob.front.copy()
        back[np.flatnonzero(~pc.flat.boundary)] = blob.vertices[n:, 2]
        solids.append(Solid(pc.part.name, pc.flat, blob.front, back))
    strokes = {p.name: b._stroke_paths(p, s, norm_pts) for p in parts}
    return solids, strokes


def test_real_knee_cruciate():
    solids, strokes = fixture_solids()
    s = Surfaces(solids)
    assert s.names() == {"femur", "tibia"}
    (st, r, pts), = strokes["anterior_cruciate_ligament"]
    path = anchored_path(pts, r, st.closed, [("femur", "back"), ("tibia", "front")], s, 0.0)
    assert path is not None and np.isfinite(path).all()
    # The stroke starts in the tibia (anchored front) and ends in the femur (anchored back).
    assert s.span("tibia", path[:1, :2])[1][0] > 0 and np.isfinite(s.span("femur", path[-1:, :2])[0][0])
    assert path[0, 2] > path[-1, 2]
    assert path[0, 2] > 0.0 > path[-1, 2]
    assert tubes.tube(path, r, False) is not None
