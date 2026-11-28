"""JobStore with fake drawer/builder: offline, no paid calls."""
import asyncio
import json
import time
from dataclasses import dataclass

import pytest

from app.jobs import JobStore, normalise_plan

SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0L10 0L10 10Z"/></svg>'


@dataclass
class FakeResult:
    svg: str
    photo_png: bytes | None = None
    latency_s: float = 0.01
    cached: bool = False
    mock: bool = True
    request: str = ""


class FakeDrawer:
    def __init__(self, delay=0.0, fail=None, photo=False, rephrased=None):
        self.delay, self.fail, self.photo, self.rephrased = delay, fail, photo, rephrased
        self.calls = []

    async def draw(self, request, *, labels=False, language="en", photo=False):
        self.calls.append((request, labels, language, photo))
        await asyncio.sleep(self.delay)
        if self.fail:
            raise self.fail
        return FakeResult(svg=SVG, photo_png=b"\x89PNG" if self.photo else None,
                          request=self.rephrased or request, cached=True)


class FakeBuilder:
    def __init__(self, fail=False):
        self.fail, self.calls = fail, []

    def build(self, svg, thickness=1.0):
        self.calls.append(thickness)
        if self.fail:
            raise RuntimeError("no closed shapes\n  in svg")
        return b"glTF-fake", [{"id": "femur", "name": "femur", "label": "Femur", "color": "#d3d1c7",
                               "kind": "region", "centroid": [0, 0, 0], "bbox": [[0, 0, 0], [1, 1, 1]]}]


class F13ErrorLike(Exception):
    def __init__(self):
        super().__init__("The picture took too long.")
        self.status, self.code = 504, "timeout"


def pic(pid="p1", make_3d=True, kind="diagram", **kw):
    return {"id": pid, "kind": kind, "request": f"draw {pid}", "labels": True, "language": "en",
            "photo": False, "make_3d": make_3d, "structures": ["femur"], "purpose": "", **kw}


def plan(*pictures):
    return {"topic": "knee", "mock": True, "pictures": list(pictures) or [pic()]}


def run(coro):
    return asyncio.run(coro)


def test_lifecycle_done_with_files(tmp_path):
    async def go():
        store = JobStore(FakeDrawer(photo=True, rephrased="a simpler knee"), FakeBuilder(), tmp_path)
        return await store.run_job(plan())
    job = run(go())
    assert job["status"] == "done" and len(job["job_id"]) == 12
    p = job["pictures"][0]
    jid = job["job_id"]
    assert p["status"] == "done" and p["error"] is None
    assert p["svg_id"] == f"{jid}/p1"
    assert p["svg_url"] == f"/out/{jid}/p1.svg"
    assert p["photo_url"] == f"/out/{jid}/p1.png"
    assert p["glb_url"] == f"/out/{jid}/p1.glb"
    assert p["manifest"][0]["name"] == "femur"
    assert p["mock"] is True and p["cached"] is True
    assert p["request"] == "a simpler knee"
    assert p["started_at"] > 0
    assert all(p["timings"][k] is not None for k in ("draw_s", "build_s", "total_s"))
    d = tmp_path / jid
    for name in ("plan.json", "p1.svg", "p1.png", "p1.glb", "p1.manifest.json"):
        assert (d / name).is_file(), name
    assert json.loads((d / "plan.json").read_text())["topic"] == "knee"


def test_builder_failure_keeps_svg(tmp_path):
    async def go():
        return await JobStore(FakeDrawer(), FakeBuilder(fail=True), tmp_path).run_job(plan())
    p = run(go())["pictures"][0]
    assert p["status"] == "done" and p["glb_url"] is None and p["svg_url"]
    assert p["error"].startswith("3D build failed: no closed shapes in svg")
    assert "\n" not in p["error"]


def test_drawer_failure_is_error(tmp_path):
    async def go():
        return await JobStore(FakeDrawer(fail=F13ErrorLike()), FakeBuilder(), tmp_path).run_job(plan())
    job = run(go())
    p = job["pictures"][0]
    assert job["status"] == "done" and p["status"] == "error"
    assert "timeout" in p["error"] and "504" in p["error"] and "Traceback" not in p["error"]
    assert p["svg_url"] is None


def test_unexpected_drawer_exception_message_is_generic(tmp_path):
    async def go():
        drawer = FakeDrawer(fail=KeyError("secret-ish internals"))
        return await JobStore(drawer, FakeBuilder(), tmp_path).run_job(plan())
    p = run(go())["pictures"][0]
    assert p["status"] == "error" and "secret-ish" not in p["error"]


def test_chart_never_calls_builder(tmp_path):
    builder = FakeBuilder()

    async def go():
        return await JobStore(FakeDrawer(), builder, tmp_path).run_job(plan(pic(kind="chart", make_3d=False)))
    p = run(go())["pictures"][0]
    assert p["status"] == "done" and p["glb_url"] is None and p["timings"]["build_s"] is None
    assert builder.calls == []


def test_pictures_run_concurrently(tmp_path):
    async def go():
        store = JobStore(FakeDrawer(delay=0.4), FakeBuilder(), tmp_path)
        t0 = time.perf_counter()
        job = await store.run_job(plan(pic("p1", make_3d=False), pic("p2", make_3d=False)))
        return job, time.perf_counter() - t0
    job, elapsed = run(go())
    assert [p["status"] for p in job["pictures"]] == ["done", "done"]
    assert elapsed < 0.7, elapsed


def test_status_running_while_drawing(tmp_path):
    async def go():
        store = JobStore(FakeDrawer(delay=0.3), FakeBuilder(), tmp_path)
        jid = store.create_job(plan())
        await asyncio.sleep(0.05)
        mid = store.get(jid)
        await store.wait(jid)
        return mid, store.get(jid)
    mid, end = run(go())
    assert mid["status"] == "running" and mid["pictures"][0]["status"] == "drawing"
    assert mid["pictures"][0]["started_at"] > 0
    assert end["status"] == "done"


@pytest.mark.parametrize("bad", ["../x", "A1", "p/1", "", "x" * 65, "p 1"])
def test_bad_picture_ids_rejected(bad):
    with pytest.raises(ValueError):
        normalise_plan(plan(pic(bad)))


def test_duplicate_ids_rejected():
    with pytest.raises(ValueError):
        normalise_plan(plan(pic("p1"), pic("p1")))


def test_job_cap_drops_oldest(tmp_path):
    async def go():
        store = JobStore(FakeDrawer(), FakeBuilder(), tmp_path, max_jobs=3)
        ids = [(await store.run_job(plan()))["job_id"] for _ in range(5)]
        return store, ids
    store, ids = run(go())
    assert store.get(ids[0]) is None and store.get(ids[1]) is None
    assert all(store.get(i) for i in ids[2:])


def test_rebuild_from_disk_after_restart(tmp_path):
    async def go():
        job = await JobStore(FakeDrawer(), FakeBuilder(), tmp_path).run_job(plan())
        fresh_builder = FakeBuilder()
        fresh = JobStore(FakeDrawer(), fresh_builder, tmp_path)  # no in-memory job
        url, manifest = await fresh.rebuild_model(f"{job['job_id']}/p1", 2.0)
        return job, url, manifest, fresh_builder
    job, url, manifest, b = run(go())
    jid = job["job_id"]
    assert url == f"/out/{jid}/p1.t200.glb" and url != job["pictures"][0]["glb_url"]
    assert (tmp_path / jid / "p1.t200.glb").is_file()
    assert (tmp_path / jid / "p1.t200.manifest.json").is_file()
    assert manifest[0]["name"] == "femur" and b.calls == [2.0]


def test_rebuild_rejects_symlink_escape(tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "p1.svg").write_text(SVG)
    out = tmp_path / "out"
    out.mkdir()
    (out / "aaaaaaaaaaaa").symlink_to(outside, target_is_directory=True)

    async def go():
        await JobStore(FakeDrawer(), FakeBuilder(), out).rebuild_model("aaaaaaaaaaaa/p1", 1.0)
    with pytest.raises(ValueError):
        run(go())


def test_rebuild_unknown_and_bad_thickness(tmp_path):
    store_args = (FakeDrawer(), FakeBuilder(), tmp_path)
    with pytest.raises(LookupError):
        run(JobStore(*store_args).rebuild_model("0123456789ab/p1", 1.0))
    for t in (0.1, 3.5, float("nan")):
        with pytest.raises(ValueError):
            run(JobStore(*store_args).rebuild_model("0123456789ab/p1", t))


# -- checked pictures and estimated depth (D-016) ---------------------------------------
SIDE_SVG = SVG.replace("M0 0L10 0L10 10Z", "M0 0L5 0L5 10Z")
PARTS = [{"name": "femur", "label": "Femur", "color": "#d3d1c7", "kind": "region",
          "bbox": [0, 0, 1, 1], "area": 0.5}]


def layout_of(source="gemini", anterior=None, z=0.0):
    return {"source": source, "estimated": True, "side_anterior": anterior,
            "parts": [{"name": "femur", "z": z, "depth": 1.0, "form": "solid",
                       "attached_to": [], "source": source}]}


VERDICT = {"ok": True, "usable": True, "present": ["femur"], "missing": [], "note": "", "mock": False}


class LayoutBuilder(FakeBuilder):
    """Records the layout each build got; fail_with_layout breaks only layout builds."""

    def __init__(self, fail=False, fail_with_layout=False, describe_fail=False):
        super().__init__(fail)
        self.fail_with_layout, self.describe_fail = fail_with_layout, describe_fail
        self.layouts, self.described = [], []

    def describe(self, svg):
        self.described.append(svg)
        if self.describe_fail:
            raise RuntimeError("cannot describe")
        return [dict(p) for p in PARTS]

    def build(self, svg, thickness=1.0, layout=None):
        self.layouts.append(layout)
        if layout is not None and self.fail_with_layout:
            raise RuntimeError("bad layout")
        return super().build(svg, thickness)


class Checks:
    """Fake judge / layouter / side measurer / merge with call logs and optional delays."""

    def __init__(self, verdict=VERDICT, layout=None, delay=0.0, judge_exc=None, layout_exc=None,
                 measured=None, measure_exc=None):
        self.verdict, self.layout_value = verdict, layout if layout is not None else layout_of()
        self.delay, self.judge_exc, self.layout_exc = delay, judge_exc, layout_exc
        self.measured, self.measure_exc = measured, measure_exc
        self.judged, self.laid, self.measures, self.merges = [], [], [], []
        self.verdicts = None  # optional list consumed one per judge call

    async def judge(self, *, request, kind, structures, parts, svg):
        self.judged.append({"request": request, "kind": kind, "parts": parts, "t": time.perf_counter()})
        await asyncio.sleep(self.delay)
        if self.judge_exc:
            raise self.judge_exc
        return self.verdicts.pop(0) if self.verdicts else self.verdict

    async def layouter(self, parts, *, topic, request, svg, side_parts=None, side_svg=None):
        self.laid.append({"parts": parts, "topic": topic, "side_parts": side_parts,
                          "t": time.perf_counter()})
        await asyncio.sleep(self.delay)
        if self.layout_exc:
            raise self.layout_exc
        return self.layout_value

    def side_measurer(self, front_svg, side_svg, anterior, names=None):
        self.measures.append((front_svg, side_svg, anterior))
        if self.measure_exc:
            raise self.measure_exc
        return self.measured

    def merge(self, base, measured):
        self.merges.append((base, measured))
        return {**base, "source": "gemini+side_view",
                "parts": [dict(p, source="side_view") for p in base["parts"]]}

    def kwargs(self, **override):
        kw = {"judge": self.judge, "layouter": self.layouter, "side_measurer": self.side_measurer,
              "merge": self.merge}
        kw.update(override)
        return kw


def side(pid="p2", of="p1", **kw):
    return pic(pid, make_3d=True, view="side", side_of=of, **kw)


def test_new_flow_done_with_check_layout_and_file(tmp_path):
    checks, builder = Checks(delay=0.05), LayoutBuilder()  # long enough to see "checking"

    async def go():
        store = JobStore(FakeDrawer(), builder, tmp_path, **checks.kwargs())
        jid = store.create_job(plan())
        seen = set()
        while store.get(jid)["status"] != "done":
            seen.add(store.get(jid)["pictures"][0]["status"])
            await asyncio.sleep(0.001)
        return store.get(jid), seen
    job, seen = run(go())
    p = job["pictures"][0]
    assert p["status"] == "done" and p["error"] is None and p["glb_url"]
    assert p["check"] == VERDICT and p["layout"] == layout_of()
    assert p["timings"]["check_s"] is not None
    assert builder.layouts == [layout_of()]
    assert checks.laid[0]["topic"] == "knee" and checks.laid[0]["parts"] == PARTS
    assert checks.laid[0]["side_parts"] is None and checks.judged[0]["parts"] == PARTS
    on_disk = json.loads((tmp_path / job["job_id"] / "p1.layout.json").read_text())
    assert on_disk == layout_of()
    assert "checking" in seen


def test_judge_and_layouter_run_concurrently(tmp_path):
    checks = Checks(delay=0.3)

    async def go():
        store = JobStore(FakeDrawer(), LayoutBuilder(), tmp_path, **checks.kwargs())
        return await store.run_job(plan())
    p = run(go())["pictures"][0]
    assert p["status"] == "done" and p["check"] and p["layout"]
    assert abs(checks.judged[0]["t"] - checks.laid[0]["t"]) < 0.1
    assert p["timings"]["check_s"] < 0.5, p["timings"]


@pytest.mark.parametrize("case", ["judge_exc", "judge_none", "layout_exc", "layout_none",
                                  "layout_garbage", "describe_fail"])
def test_check_failures_still_build(tmp_path, case):
    checks = Checks(judge_exc=RuntimeError("x") if case == "judge_exc" else None,
                    layout_exc=RuntimeError("x") if case == "layout_exc" else None)
    if case == "judge_none":
        checks.verdict = None
    if case == "layout_none":
        checks.layout_value = None
    if case == "layout_garbage":
        checks.layout_value = ["not", "a", "dict"]
    builder = LayoutBuilder(describe_fail=case == "describe_fail")

    async def go():
        return await JobStore(FakeDrawer(), builder, tmp_path, **checks.kwargs()).run_job(plan())
    p = run(go())["pictures"][0]
    assert p["status"] == "done" and p["glb_url"] and p["error"] is None
    if case.startswith("judge"):
        assert p["check"] is None and p["layout"] == layout_of()
    else:
        assert p["layout"] is None and builder.layouts == [None]
        assert p["check"] == VERDICT


def test_build_failing_with_layout_retries_plain(tmp_path):
    builder = LayoutBuilder(fail_with_layout=True)

    async def go():
        return await JobStore(FakeDrawer(), builder, tmp_path, **Checks().kwargs()).run_job(plan())
    job = run(go())
    p = job["pictures"][0]
    assert p["status"] == "done" and p["glb_url"] and p["error"] is None and p["layout"] is None
    assert builder.layouts == [layout_of(), None]
    assert not (tmp_path / job["job_id"] / "p1.layout.json").exists()


def test_side_view_measured_and_merged(tmp_path):
    checks = Checks(layout=layout_of(anterior="left"), measured={"parts": [{"name": "femur"}]})
    builder = LayoutBuilder()

    class SideDrawer(FakeDrawer):
        async def draw(self, request, **kw):
            r = await super().draw(request, **kw)
            if request == "draw p2":
                await asyncio.sleep(0.2)  # the front must wait for this, not skip it
                r.svg = SIDE_SVG
            return r

    async def go():
        store = JobStore(SideDrawer(), builder, tmp_path, **checks.kwargs())
        return await store.run_job(plan(pic("p1"), side()))
    job = run(go())
    front, sidep = job["pictures"]
    assert front["status"] == sidep["status"] == "done"
    assert checks.laid[0]["side_parts"] == PARTS
    assert checks.measures == [(SVG, SIDE_SVG, "left")]
    assert front["layout"]["source"] == "gemini+side_view"
    assert builder.layouts == [front["layout"]]  # one build only: the side view is never built
    assert sidep["glb_url"] is None and sidep["manifest"] is None and sidep["svg_url"]
    assert sidep["check"] == VERDICT


def test_side_measure_failure_keeps_estimate(tmp_path):
    checks = Checks(layout=layout_of(anterior="right"), measure_exc=RuntimeError("no match"))

    async def go():
        store = JobStore(FakeDrawer(), LayoutBuilder(), tmp_path, **checks.kwargs())
        return await store.run_job(plan(pic("p1"), side()))
    front = run(go())["pictures"][0]
    assert front["status"] == "done" and front["layout"] == layout_of(anterior="right")
    assert checks.merges == []


def test_side_view_error_does_not_block_front(tmp_path):
    checks = Checks()

    class Fails(FakeDrawer):
        async def draw(self, request, **kw):
            if request == "draw p2":
                raise F13ErrorLike()
            return await super().draw(request, **kw)

    async def go():
        store = JobStore(Fails(), LayoutBuilder(), tmp_path, side_timeout=5.0, **checks.kwargs())
        t0 = time.perf_counter()
        job = await store.run_job(plan(pic("p1"), side()))
        return job, time.perf_counter() - t0
    job, elapsed = run(go())
    front, sidep = job["pictures"]
    assert sidep["status"] == "error" and front["status"] == "done" and front["glb_url"]
    assert checks.laid[0]["side_parts"] is None and elapsed < 1.0


def test_side_view_timeout_does_not_block_front(tmp_path):
    checks = Checks()

    class Slow(FakeDrawer):
        async def draw(self, request, **kw):
            if request == "draw p2":
                await asyncio.sleep(0.6)
            return await super().draw(request, **kw)

    async def go():
        store = JobStore(Slow(), LayoutBuilder(), tmp_path, side_timeout=0.05, **checks.kwargs())
        jid = store.create_job(plan(pic("p1"), side()))
        for _ in range(100):
            if store.get(jid)["pictures"][0]["status"] == "done":
                break
            await asyncio.sleep(0.01)
        mid = store.get(jid)
        await store.wait(jid)
        return mid, store.get(jid)
    mid, end = run(go())
    assert mid["pictures"][0]["status"] == "done" and mid["pictures"][1]["status"] != "done"
    assert mid["pictures"][0]["layout"] == layout_of() and checks.laid[0]["side_parts"] is None
    assert end["pictures"][1]["status"] == "done"


def test_unusable_verdict_redraws_once(tmp_path):
    checks = Checks()
    bad = {**VERDICT, "ok": False, "usable": False, "note": "shows a hand, not a knee"}
    checks.verdicts = [bad, bad]
    rephrased = []

    async def rephrase(request, note):
        rephrased.append((request, note))
        return "anterior view of the human knee joint, labelled"

    drawer = FakeDrawer()

    async def go():
        store = JobStore(drawer, LayoutBuilder(), tmp_path, rephrase=rephrase, **checks.kwargs())
        return await store.run_job(plan())
    p = run(go())["pictures"][0]
    assert rephrased == [("draw p1", "shows a hand, not a knee")]
    assert [c[0] for c in drawer.calls] == ["draw p1", "anterior view of the human knee joint, labelled"]
    assert len(checks.judged) == 2 and p["status"] == "done" and p["check"]["usable"] is False
    assert p["request"] == "anterior view of the human knee joint, labelled"
    assert "still unusable after one redraw" in p["error"] and p["glb_url"]


def test_usable_after_redraw_has_no_error(tmp_path):
    checks = Checks()
    checks.verdicts = [{**VERDICT, "usable": False, "ok": False}, VERDICT]

    async def rephrase(request, note):
        return "better wording"

    async def go():
        store = JobStore(FakeDrawer(), LayoutBuilder(), tmp_path, rephrase=rephrase, **checks.kwargs())
        return await store.run_job(plan())
    p = run(go())["pictures"][0]
    assert p["check"] == VERDICT and p["error"] is None and p["status"] == "done"


@pytest.mark.parametrize("verdict", [
    {**VERDICT, "ok": False, "missing": ["patella"]},                # missing only: no redraw
    {**VERDICT, "ok": False, "usable": False, "mock": True},         # local mock verdict: no redraw
])
def test_no_redraw_for_missing_or_mock(tmp_path, verdict):
    calls = []

    async def rephrase(request, note):
        calls.append(request)
        return "x"

    drawer = FakeDrawer()

    async def go():
        store = JobStore(drawer, LayoutBuilder(), tmp_path, rephrase=rephrase,
                         **Checks(verdict=verdict).kwargs())
        return await store.run_job(plan())
    p = run(go())["pictures"][0]
    assert calls == [] and len(drawer.calls) == 1 and p["check"] == verdict and p["error"] is None


def test_chart_judge_only(tmp_path):
    checks, builder = Checks(), LayoutBuilder()

    async def go():
        store = JobStore(FakeDrawer(), builder, tmp_path, **checks.kwargs())
        return await store.run_job(plan(pic(kind="chart", make_3d=False)))
    p = run(go())["pictures"][0]
    assert p["status"] == "done" and p["check"] == VERDICT and p["layout"] is None
    assert checks.judged[0]["parts"] == [] and checks.laid == []
    assert builder.described == [] and builder.layouts == []
    assert p["timings"]["check_s"] is not None


def test_rebuild_with_and_without_layout(tmp_path):
    async def go():
        job = await JobStore(FakeDrawer(), LayoutBuilder(), tmp_path, **Checks().kwargs()).run_job(plan())
        b = LayoutBuilder()
        fresh = JobStore(FakeDrawer(), b, tmp_path)
        sid = f"{job['job_id']}/p1"
        with_l = await fresh.rebuild_model(sid, 1.5, use_layout=True)
        flat = await fresh.rebuild_model(sid, 1.5, use_layout=False)
        return job, with_l, flat, b
    job, (url_l, _), (url_f, _), b = run(go())
    jid = job["job_id"]
    assert url_l == f"/out/{jid}/p1.t150.glb" and url_f == f"/out/{jid}/p1.t150.flat.glb"
    assert b.layouts == [layout_of(), None]
    assert (tmp_path / jid / "p1.t150.flat.glb").is_file()


@pytest.mark.parametrize("garbage", [b"{not json", b"[1, 2]", b'{"parts": 3}', b"\xff\xfe",
                                     b'{"parts": []}' + b" " * (300 * 1024)])
def test_rebuild_tolerates_garbage_layout(tmp_path, garbage):
    async def go():
        job = await JobStore(FakeDrawer(), FakeBuilder(), tmp_path).run_job(plan())
        (tmp_path / job["job_id"] / "p1.layout.json").write_bytes(garbage)
        b = LayoutBuilder()
        url, _ = await JobStore(FakeDrawer(), b, tmp_path).rebuild_model(f"{job['job_id']}/p1", 1.0)
        return url, b
    url, b = run(go())
    assert url.endswith("p1.t100.glb") and b.layouts == [None]


def test_plan_view_and_side_of_validation():
    p = normalise_plan(plan(pic("p1"), side("p2", "p1")))
    assert [(q["view"], q["side_of"]) for q in p["pictures"]] == [("front", None), ("side", "p1")]
    for bad_of in ("nope", "p3"):  # unknown id, and itself
        q = normalise_plan(plan(pic("p1"), side("p3", bad_of)))["pictures"][1]
        assert q["side_of"] is None and q["view"] == "side"
    chained = normalise_plan(plan(pic("p1"), side("p2", "p1"), side("p3", "p2")))["pictures"]
    assert chained[1]["side_of"] == "p1" and chained[2]["side_of"] is None
    assert normalise_plan(plan(pic("p1")))["pictures"][0]["view"] == "front"
    with pytest.raises(ValueError):
        normalise_plan(plan(pic("p1", view="back")))
