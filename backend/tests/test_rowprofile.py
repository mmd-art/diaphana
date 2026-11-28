import math

import numpy as np
import pytest
import trimesh
from shapely.geometry import Point, box

from app.svg2mesh import inflate, rowprofile


def mesh(poly, tris=1500):
    flat = inflate.triangulate(poly, inflate.max_triangle_area(poly, tris))
    return flat, inflate.profile(flat, poly)


def rows(y, mid, half):
    return rowprofile.RowProfile(np.asarray(y, float), np.asarray(mid, float), np.asarray(half, float))


GOOD = {"y": [-0.5, 0.0, 0.5], "mid": [0.0, 0.01, 0.02], "half": [0.1, 0.2, 0.1]}


def test_read_accepts_a_profile_and_sorts_it():
    r = rowprofile.read({"y": [0.5, -0.5, 0.0], "mid": [3, 1, 2], "half": [0.3, 0.1, 0.2]})
    assert list(r.y) == [-0.5, 0.0, 0.5]
    assert list(r.mid) == [1, 2, 3] and list(r.half) == [0.1, 0.2, 0.3]
    assert rowprofile.read(GOOD) is not None


@pytest.mark.parametrize("raw", [
    None, [], "profile", {},
    {**GOOD, "y": [0.0]} | {"mid": [0.0], "half": [0.1]},          # fewer than two rows
    {**GOOD, "mid": [0.0, 0.01]},                                  # unequal lengths
    {**GOOD, "half": [0.1, -0.2, 0.1]},                            # negative depth
    {**GOOD, "y": [0.0, 0.0, 0.5]},                                # two depths for one row
    {**GOOD, "mid": [0.0, float("nan"), 0.0]},
    {**GOOD, "half": [0.1, float("inf"), 0.1]},
    {**GOOD, "y": [-0.5, "0", 0.5]},
    {**GOOD, "y": [-0.5, True, 0.5]},
    {**GOOD, "mid": [0.0, 1e6, 0.0]},                              # not in drawing units
    {"y": list(np.linspace(-1, 1, 600)), "mid": [0.0] * 600, "half": [0.1] * 600},   # over the cap
    {**GOOD, "y": "0,1,2"},
])
def test_read_rejects_junk(raw):
    assert rowprofile.read(raw) is None


def check_blob(blob):
    tm = trimesh.Trimesh(blob.vertices, blob.faces, process=False)
    assert tm.is_watertight
    assert tm.volume > 0                      # outward winding
    assert np.allclose(np.linalg.norm(blob.normals, axis=1), 1.0)
    assert len(blob.front) == len(blob.flat.xy)
    assert len(blob.face_xy) == len(blob.faces)
    return tm


def test_constant_profile_on_a_disc_is_an_ellipsoid():
    R, half = 0.4, 0.15
    flat, prof = mesh(Point(0, 0).buffer(R, 64))
    blob = rowprofile.solid(flat, prof, rows([-1, 1], [0.05, 0.05], [half, half]))
    tm = check_blob(blob)
    v = blob.vertices
    assert v[:, 2].max() == pytest.approx(0.05 + half, rel=0.02)
    assert v[:, 2].min() == pytest.approx(0.05 - half, rel=0.05)
    assert np.abs(v[:, :2]).max() == pytest.approx(R, rel=0.01)
    # every row reaches the measured depth, so the solid is fuller than an ellipsoid of these semi-axes
    # (4/3 pi R R half) but well short of the cylinder (pi R^2 2 half)
    ell = 4 / 3 * math.pi * R * R * half
    assert ell * 0.95 < tm.volume < math.pi * R * R * 2 * half
    # the outline sits on the mid plane, where front and back meet
    assert np.allclose(blob.vertices[: len(flat.xy)][flat.boundary, 2], 0.05)
    # front normals face the viewer in the middle, the rim's lie in the plane
    centre = np.argmin(np.linalg.norm(flat.xy, axis=1))
    assert blob.normals[centre, 2] > 0.95
    assert np.abs(blob.normals[: len(flat.xy)][flat.boundary, 2]).max() < 1e-9


def test_each_row_reaches_its_half_depth():
    # a rectangle, depth growing with y: the ridge of every row is at mid + half(y)
    flat, prof = mesh(box(-0.3, -0.6, 0.3, 0.6), 3000)
    r = rows([-0.6, 0.6], [0.0, 0.0], [0.05, 0.25])
    blob = rowprofile.solid(flat, prof, r)
    check_blob(blob)
    for y in (-0.3, 0.0, 0.3):
        near = np.abs(flat.xy[:, 1] - y) < 0.03
        want = np.interp(y, r.y, r.half)
        assert blob.front[near].max() == pytest.approx(want, rel=0.12)


def test_tilted_mid_tilts_the_solid():
    flat, prof = mesh(box(-0.2, -0.5, 0.2, 0.5))
    blob = rowprofile.solid(flat, prof, rows([-0.5, 0.5], [-0.2, 0.2], [0.1, 0.1]))
    check_blob(blob)
    v = blob.vertices
    top, bottom = v[v[:, 1] > 0.4], v[v[:, 1] < -0.4]
    assert top[:, 2].mean() == pytest.approx(0.2 * 0.9, abs=0.05)
    assert bottom[:, 2].mean() == pytest.approx(-0.2 * 0.9, abs=0.05)
    # a front normal halfway up leans down: the surface faces forward and towards -y as it rises in z
    mid_row = (np.abs(flat.xy[:, 1]) < 0.05) & (np.abs(flat.xy[:, 0]) < 0.02)
    assert (blob.normals[: len(flat.xy)][mid_row, 1] < -0.1).all()


def test_rows_outside_the_measured_range_hold_the_end_values():
    flat, prof = mesh(box(-0.2, -0.5, 0.2, 0.5))
    blob = rowprofile.solid(flat, prof, rows([-0.1, 0.1], [0.0, 0.3], [0.1, 0.1]))
    check_blob(blob)
    outline = blob.vertices[: len(flat.xy)][flat.boundary]
    assert np.allclose(outline[outline[:, 1] > 0.2, 2], 0.3)
    assert np.allclose(outline[outline[:, 1] < -0.2, 2], 0.0)


def test_zero_depth_rows_stay_closed():
    flat, prof = mesh(Point(0, 0).buffer(0.3, 48))
    blob = rowprofile.solid(flat, prof, rows([-0.3, 0.0, 0.3], [0.0, 0.0, 0.0], [0.0, 0.2, 0.0]))
    assert np.allclose(np.linalg.norm(blob.normals, axis=1), 1.0)
    assert trimesh.Trimesh(blob.vertices, blob.faces, process=False).is_watertight


def test_thickness_scales_the_depth_not_the_centre():
    flat, prof = mesh(Point(0, 0).buffer(0.3, 48))
    r = rows([-1, 1], [0.1, 0.1], [0.1, 0.1])
    a = rowprofile.solid(flat, prof, r, 1.0)
    b = rowprofile.solid(flat, prof, r, 2.0)
    assert (b.front - 0.1) == pytest.approx(2 * (a.front - 0.1), abs=1e-12)
