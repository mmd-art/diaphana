"""The picture Gemini is shown (D-018): drawn from what the parser kept, never from the raw SVG."""
import io
import time
from pathlib import Path

import pytest
from PIL import Image

from app.svg2mesh.builder import InflationBuilder
from app.svg2mesh.raster import svg_png

FIX = Path(__file__).parent / "fixtures"
F13 = sorted(FIX.glob("f13_*.svg"))

TOY = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">'
       '<rect data-part="block" x="10" y="10" width="80" height="80" fill="#cc0000"/>'
       '<path data-part="strand" d="M100 50 L190 50" stroke="#ffcc00" stroke-width="6" fill="none"/></svg>')


def png(data):
    assert data is not None and data.startswith(b"\x89PNG")
    return Image.open(io.BytesIO(data)).convert("RGB")


def test_draws_fills_in_the_svg_frame():
    img = png(svg_png(TOY, size=400))
    w, h = img.size
    # Drawing is 2:1, so the longer side is 400 px plus a name column on each side
    assert h == 200 and w >= 400
    margin = (w - 400) / 2
    # A point inside the red block near its top-left corner, in the SVG's own y-down frame
    r, g, b = img.getpixel((round(margin + 15 * 2), round(15 * 2)))
    assert r > 180 and g < 80 and b < 80
    # Outside every part: white
    assert img.getpixel((round(margin + 150 * 2), round(90 * 2))) == (255, 255, 255)


@pytest.mark.parametrize("bad", ["", "not xml", "<svg", "<html/>", None, 5,
                                 '<svg xmlns="http://www.w3.org/2000/svg"/>',
                                 '<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg>&a;</svg>'])
def test_never_raises(bad):
    assert svg_png(bad) is None


def test_external_references_are_not_fetched(monkeypatch):
    import socket

    def boom(*a, **k):
        raise AssertionError("the renderer must never open a connection")
    monkeypatch.setattr(socket, "create_connection", boom)
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10">'
           '<image xlink:href="http://example.invalid/x.png" width="10" height="10"/>'
           '<rect data-part="a" x="1" y="1" width="8" height="8" fill="#123456"/></svg>')
    assert svg_png(svg) is not None


def test_size_bounds():
    assert svg_png(TOY, size=10) is None
    assert svg_png(TOY, size=10_000) is None


@pytest.mark.parametrize("path", F13, ids=lambda p: p.name)
def test_f13_fixtures_render_fast(path):
    svg = path.read_text()
    svg_png(svg)  # first call pays for imports and font loading
    t = time.perf_counter()
    data = svg_png(svg)
    assert time.perf_counter() - t < 0.5
    img = png(data)
    assert img.size[1] > 0 and img.getcolors(1 << 20) and len(img.getcolors(1 << 20)) > 10


def test_names_printed_are_the_part_names(monkeypatch):
    # The text drawn must be exactly the names describe() gives, so Gemini can answer with them
    import matplotlib.axes
    drawn = []
    real = matplotlib.axes.Axes.text

    def spy(self, x, y, s, *a, **k):
        drawn.append(s)
        return real(self, x, y, s, *a, **k)
    monkeypatch.setattr(matplotlib.axes.Axes, "text", spy)
    svg = (FIX / "f13_knee_front_view.svg").read_text()
    assert svg_png(svg) is not None
    assert sorted(drawn) == sorted(p["name"] for p in InflationBuilder().describe(svg))
