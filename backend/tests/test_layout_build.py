"""The builder's optional layout (D-016). Every layout here is synthetic test data: the z, depth
and form values are arbitrary numbers chosen to exercise the code, not claims about anatomy."""
import io
import json
import math
import struct
import time
from pathlib import Path

import pytest
import trimesh

from app.svg2mesh.builder import InflationBuilder

FIX = Path(__file__).parent / "fixtures"
SVGS = ["knee.svg", "heart_cut.svg", "f13_heart_drawing.svg", "f13_heart_diagram.svg",
        "f13_knee_drawing.svg", "f13_knee_diagram.svg"]
KNEE = "f13_knee_diagram.svg"


def _svg(name: str) -> str:
    return (FIX / name).read_text()


def _layout(rows) -> dict:
    return {"source": "test", "estimated": True, "side_anterior": None, "parts": rows}


def _sweep(svg: str) -> dict:
    """A layout that spreads every described part over the whole z range."""
    parts = InflationBuilder().describe(svg)
    n = max(len(parts) - 1, 1)
    return _layout([{"name": p["name"], "z": -1 + 2 * i / n, "depth": 1.0,
                     "form": "cord" if p["kind"] == "tube" else "solid", "attached_to": [], "source": "test"}
                    for i, p in enumerate(parts)])


def _by_name(manifest):
    return {m["name"]: m for m in manifest}


def _node_names(glb: bytes) -> list[str]:
    n = struct.unpack("<I", glb[12:16])[0]
    return [nd["name"] for nd in json.loads(glb[20:20 + n])["nodes"]]


@pytest.mark.parametrize("name", SVGS)
def test_describe_names_match_build(name):
    svg = _svg(name)
    t = time.perf_counter()
    described = InflationBuilder().describe(svg)
    assert time.perf_counter() - t < 2.0
    _, manifest = InflationBuilder().build(svg)
    assert [d["name"] for d in described] == [m["name"] for m in manifest]
    for d, m in zip(described, manifest):
        assert d["kind"] == m["kind"] and d["label"] == m["label"]
        minx, miny, maxx, maxy = d["bbox"]
        assert minx <= maxx and miny <= maxy and d["area"] > 0
        assert all(-1.2 <= v <= 1.2 for v in d["bbox"])


@pytest.mark.parametrize("name", SVGS)
def test_no_layout_is_the_plain_build(name):
    svg = _svg(name)
    glb, manifest = InflationBuilder().build(svg)
    for empty in (None, {}, {"parts": []}, {"parts": [{"name": "no_such_part", "z": 1.0}]}, "garbage", 42):
        g, m = InflationBuilder().build(svg, layout=empty)
        assert g == glb and m == manifest


def test_z_orders_parts_front_to_back():
    svg = _svg(KNEE)
    for front, back in (("femur", "tibia"), ("tibia", "femur")):
        _, m = InflationBuilder().build(svg, layout=_layout([{"name": front, "z": 1.0}, {"name": back, "z": -1.0}]))
        parts = _by_name(m)
        assert parts[front]["centroid"][2] > parts[back]["centroid"][2]


def test_layout_gives_real_depth():
    svg = _svg(KNEE)
    _, flat = InflationBuilder().build(svg)
    _, deep = InflationBuilder().build(svg, layout=_layout([{"name": "femur", "z": 1.0}, {"name": "tibia", "z": -1.0}]))
    gap = lambda m: _by_name(m)["femur"]["centroid"][2] - _by_name(m)["tibia"]["centroid"][2]
    assert gap(deep) > gap(flat) + 0.05


def test_depth_scales_z_extent():
    svg = _svg(KNEE)

    def extent(depth):
        _, m = InflationBuilder().build(svg, layout=_layout([{"name": "tibia", "z": 0.0, "depth": depth}]))
        lo, hi = _by_name(m)["tibia"]["bbox"]
        return hi[2] - lo[2]

    thin, normal, thick = extent(0.5), extent(1.0), extent(2.0)
    assert thin < normal < thick
    assert thick / thin == pytest.approx(4.0, rel=0.1)


def test_sheet_is_thinner_than_solid():
    svg = _svg(KNEE)

    def extent(form):
        _, m = InflationBuilder().build(svg, layout=_layout([{"name": "femur", "z": 0.0, "form": form}]))
        lo, hi = _by_name(m)["femur"]["bbox"]
        return hi[2] - lo[2]

    assert extent("sheet") < 0.5 * extent("solid")


def test_positioned_part_is_symmetric_about_its_plane():
    _, m = InflationBuilder().build(_svg(KNEE), layout=_layout([{"name": "tibia", "z": 0.0}]))
    lo, hi = _by_name(m)["tibia"]["bbox"]
    centre = _by_name(m)["tibia"]["centroid"][2]
    assert (hi[2] - centre) == pytest.approx(centre - lo[2], abs=0.02)


GARBAGE = [
    _layout([{"name": "femur", "z": float("nan"), "depth": float("inf")}]),
    _layout([{"name": "femur", "z": "front", "depth": "big", "form": 3}]),
    _layout([{"name": "femur", "z": 1e9, "depth": -5, "form": "blob"}, {"name": "tibia", "z": -1e9, "depth": 1e9}]),
    _layout([None, 1, "x", [], {"z": 1.0}, {"name": None, "z": 0.0}, {"name": ["femur"], "z": 0.0}]),
    _layout([{"name": "femur", "z": True}, {"name": "femur", "z": 0.5}, {"name": "femur", "z": -0.5}]),
    _layout([{"name": f"p{i}", "z": (i % 21) / 10 - 1, "depth": 1.0} for i in range(500)]),
    _layout([{"name": "femur", "z": 0.0, "attached_to": "tibia"}, {"name": "tibia", "z": 0.0, "attached_to": [None]}]),
    {"parts": None}, {"parts": "femur"}, {"parts": {"name": "femur"}}, [], None,
]


@pytest.mark.parametrize("layout", GARBAGE)
def test_garbage_layout_never_raises(layout):
    svg = _svg(KNEE)
    glb, manifest = InflationBuilder().build(svg, layout=layout)
    plain = [m["name"] for m in InflationBuilder().build(svg)[1]]
    assert [m["name"] for m in manifest] == plain
    for m in manifest:
        assert all(math.isfinite(v) for v in m["centroid"])


@pytest.fixture(scope="module", params=SVGS)
def swept(request):
    svg = _svg(request.param)
    t = time.perf_counter()
    glb, manifest = InflationBuilder().build(svg, layout=_sweep(svg))
    return request.param, glb, manifest, time.perf_counter() - t


def test_layout_glb_loads_with_same_nodes(swept):
    name, glb, manifest, seconds = swept
    assert seconds < 3.0
    plain_glb, plain = InflationBuilder().build(_svg(name))
    names = [m["name"] for m in plain]
    assert [m["name"] for m in manifest] == names
    assert _node_names(glb) == names
    assert len(glb) < 1.1 * len(plain_glb)
    scene = trimesh.load(io.BytesIO(glb), file_type="glb")
    assert set(names) <= set(scene.graph.nodes)


def test_layout_single_region_parts_are_watertight(swept):
    _, glb, manifest, _ = swept
    scene = trimesh.load(io.BytesIO(glb), file_type="glb", process=False)
    checked = 0
    for m in manifest:
        if m["kind"] != "region":
            continue
        mesh = scene.geometry[m["name"]].copy()
        mesh.merge_vertices()
        if len(mesh.split(only_watertight=False)) == 1:
            assert mesh.is_watertight, m["name"]
            checked += 1
    assert checked > 0


# -- anchored cords (D-018) -----------------------------------------------------------

F13_KNEE = "f13_knee_front_view.svg"
CORD = "anterior_cruciate_ligament"


def _cord_layout(anchors) -> dict:
    # Sample anchors: test input, not anatomy the app knows.
    return _layout([{"name": "femur", "z": 0.0}, {"name": "tibia", "z": 0.0},
                    {"name": CORD, "z": 0.0, "form": "cord", "anchors": anchors}])


def test_anchored_cord_runs_from_back_to_front():
    svg = _svg(F13_KNEE)
    _, draped = InflationBuilder().build(svg, layout=_cord_layout([]))
    _, fixed = InflationBuilder().build(svg, layout=_cord_layout(
        [{"to": "femur", "at": "back"}, {"to": "tibia", "at": "front"}]))
    lo = lambda m: _by_name(m)[CORD]["bbox"][0][2]
    femur = _by_name(fixed)["femur"]
    # Draped, the cord never leaves the front skin; anchored, one end reaches behind the bone's middle.
    assert lo(draped) > femur["centroid"][2]
    assert lo(fixed) < femur["centroid"][2] - 0.02
    assert _by_name(fixed)[CORD]["bbox"][1][2] > femur["centroid"][2]


@pytest.mark.parametrize("anchors", [
    None, "femur", [1, None, {}], [{"to": "nobody", "at": "front"}], [{"to": "femur", "at": "sideways"}],
    [{"to": CORD, "at": "front"}], [{"to": "femur", "at": "front"}] * 50,
])
def test_unusable_anchors_build_as_without(anchors):
    svg = _svg(F13_KNEE)
    plain, _ = InflationBuilder().build(svg, layout=_cord_layout([]))
    if anchors == [{"to": "femur", "at": "front"}] * 50:
        InflationBuilder().build(svg, layout=_cord_layout(anchors))   # one usable anchor: must still build
        return
    got, _ = InflationBuilder().build(svg, layout=_cord_layout(anchors))
    assert got == plain


# -- measured rows from the side view (D-018) -----------------------------------------

def _measured_layout() -> dict:
    from app.svg2mesh.sideview import measure_side_view
    layout = measure_side_view(_svg(F13_KNEE), _svg("f13_knee_side_view.svg"), "right")
    assert layout and layout.get("depth_span") and any("profile" in p for p in layout["parts"])
    return layout


def test_measured_rows_give_the_bones_their_side_view_depth():
    svg = _svg(F13_KNEE)
    layout = _measured_layout()
    plain_glb, plain = InflationBuilder().build(svg)
    glb, deep = InflationBuilder().build(svg, layout=layout)
    assert _node_names(glb) == _node_names(plain_glb)
    extent = lambda m, n: _by_name(m)[n]["bbox"][1][2] - _by_name(m)[n]["bbox"][0][2]
    for name in ("femur", "tibia"):
        rows = next(p["profile"] for p in layout["parts"] if p["name"] == name)
        # The part is as deep as its deepest measured row, give or take the smoothing, not relief-thin.
        assert extent(deep, name) == pytest.approx(2 * max(rows["half"]), rel=0.25)
        assert extent(deep, name) > 1.5 * extent(plain, name) or extent(deep, name) > 0.3
        # The front outline is still the drawing's.
        for k in (0, 1):
            assert _by_name(deep)[name]["bbox"][0][k] == pytest.approx(_by_name(plain)[name]["bbox"][0][k], abs=1e-3)
            assert _by_name(deep)[name]["bbox"][1][k] == pytest.approx(_by_name(plain)[name]["bbox"][1][k], abs=1e-3)


@pytest.mark.parametrize("profile", [
    "rows", 3, {}, {"y": [0, 1], "mid": [0], "half": [1, 1]}, {"y": [0, 1], "mid": [0, float("nan")], "half": [1, 1]},
    {"y": [0, 1], "mid": [0, 0], "half": [-1, -1]},
])
def test_unreadable_profile_builds_as_without(profile):
    svg = _svg(F13_KNEE)
    rows = [{"name": "femur", "z": 0.2}, {"name": "tibia", "z": -0.2}]
    plain, _ = InflationBuilder().build(svg, layout=_layout(rows))
    got, _ = InflationBuilder().build(svg, layout=_layout([{**rows[0], "profile": profile}, rows[1]]))
    assert got == plain


@pytest.mark.parametrize("span", ["wide", -1, 0, 0.001, 99, float("nan"), None])
def test_unusable_depth_span_is_ignored(span):
    svg = _svg(F13_KNEE)
    rows = [{"name": "femur", "z": 0.2}, {"name": "tibia", "z": -0.2}]
    plain, _ = InflationBuilder().build(svg, layout=_layout(rows))
    got, _ = InflationBuilder().build(svg, layout={**_layout(rows), "depth_span": span})
    assert got == plain


# -- pointers drawn over the picture (D-018) ------------------------------------------

def test_drawn_pointer_is_left_out_of_the_model():
    # A live F13 drawing of a torn ligament: a red arrow, filed under "skin", points at the tear.
    svg = _svg("f13_knee_torn_acl.svg")
    b = InflationBuilder()
    parts, _, norm_geom, _ = b._setup(svg)
    pointers = b._pointers(parts)
    fills = [r.fill for p in parts for r in p.regions if id(r) in pointers]
    assert fills == ["#db5236"]
    assert all(m[2] != "#db5236" for pc in b._pieces(parts, norm_geom) for m in pc.members)
    glb, manifest = b.build(svg)
    assert "skin" in _by_name(manifest) and _node_names(glb) == [m["name"] for m in manifest]


@pytest.mark.parametrize("name", ["knee.svg", "heart_cut.svg", "f13_heart_drawing.svg", "f13_heart_diagram.svg",
                                  "f13_knee_drawing.svg", "f13_knee_front_view.svg", "f13_knee_side_view.svg"])
def test_no_body_part_is_taken_for_a_pointer(name):
    parts = InflationBuilder()._setup(_svg(name))[0]
    assert not InflationBuilder._pointers(parts)
