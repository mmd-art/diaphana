"""In-memory job queue: one asyncio task per picture, F13 draws, svg2mesh inflates (D-014).

The drawer, builder and planner are injected so the API, the demo CLI and the tests share
this one runner while swapping the real vendor clients for fakes. The Gemini check and the
front-to-back layout are injected the same way and are all best effort: only an F13 failure
ends a picture in `error` (D-016).
"""
from __future__ import annotations

import asyncio
import copy
import importlib
import json
import logging
import math
import os
import re
import time
import uuid
from collections import OrderedDict
from pathlib import Path
from typing import Any, Awaitable, Callable, Protocol

log = logging.getLogger(__name__)

# Both ids end up in file paths, so they are re-checked here even when the HTTP layer did it.
PICTURE_ID_RE = re.compile(r"^[a-z0-9_-]{1,64}$")
JOB_ID_RE = re.compile(r"^[0-9a-f]{12}$")
SVG_ID_RE = re.compile(r"^([0-9a-f]{12})/([a-z0-9_-]{1,64})$")

THICKNESS_MIN, THICKNESS_MAX = 0.2, 3.0
DEFAULT_THICKNESS = 1.0
VIEWS = ("front", "side")
# A side view that never arrives must not hold its front picture's 3D model hostage (D-016).
SIDE_TIMEOUT_S = 60.0
# /api/model reads layout files back from disk; anything this big was not written by us (D-016).
MAX_LAYOUT_BYTES = 256 * 1024


class Drawer(Protocol):
    async def draw(self, request: str, *, labels: bool = False, language: str = "en",
                   photo: bool = False) -> Any: ...


class Builder(Protocol):
    def build(self, svg: str, thickness: float = 1.0) -> tuple[bytes, list[dict]]: ...


Planner = Callable[[str, str], Awaitable[Any]]
Rephrase = Callable[[str, str], Awaitable[str]]
Judge = Callable[..., Awaitable[Any]]
Layouter = Callable[..., Awaitable[Any]]
SideMeasurer = Callable[..., Any]
Merge = Callable[[Any, Any], Any]


class BuildError(Exception):
    """A 3D build failed; the message is safe to show to a client."""


def _as_dict(obj: Any) -> dict:
    if isinstance(obj, dict):
        return obj
    if hasattr(obj, "model_dump"):
        return obj.model_dump()
    if hasattr(obj, "__dict__"):
        return dict(vars(obj))
    raise ValueError("plan must be an object")


def _short(exc: BaseException, limit: int = 160) -> str:
    # Messages reach the browser: one line, bounded, never a traceback.
    text = " ".join(str(exc).split()) or type(exc).__name__
    return text[:limit]


def _draw_error_message(exc: BaseException) -> str:
    code, status = getattr(exc, "code", None), getattr(exc, "status", None)
    if code is not None or status is not None:
        bits = ", ".join(b for b in (str(code) if code else "", f"HTTP {status}" if status else "") if b)
        return f"Drawing failed ({bits}): {_short(exc)}"
    return f"Drawing failed: unexpected {type(exc).__name__}"


def _write_atomic(path: Path, data: bytes) -> None:
    # Readers poll /out while we write; a half-written GLB would break the viewer.
    tmp = path.with_name(f".{path.name}.{uuid.uuid4().hex[:8]}.tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def _json_dict(obj: Any) -> dict | None:
    # Verdicts and layouts are model output: only a plain JSON object is kept, and it is a copy
    # so nothing upstream can change what the status shows later.
    if not isinstance(obj, dict):
        return None
    try:
        return json.loads(json.dumps(obj, allow_nan=False))
    except (TypeError, ValueError):
        return None


def _read_layout(path: Path) -> dict | None:
    # Disk is untrusted on the way back in: size-capped, and garbage means "no layout" (D-016).
    try:
        if not path.is_file() or path.stat().st_size > MAX_LAYOUT_BYTES:
            return None
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or not isinstance(data.get("parts"), list):
        return None
    return data


def real_checkers() -> dict[str, Any]:
    """The D-016 seams for JobStore(**...), imported lazily: a module that has not landed is
    skipped, so the API and the demo still start and fall back to the plain stacking rules."""
    seams = (("judge", "judge", "judge_picture"), ("layouter", "layout", "make_layout"),
             ("merge", "layout", "merge_layouts"),
             ("side_measurer", "svg2mesh.sideview", "measure_side_view"),
             ("rephrase", "planner", "rephrase"))
    found: dict[str, Any] = {}
    for key, mod, attr in seams:
        try:
            found[key] = getattr(importlib.import_module(f"{__package__}.{mod}"), attr)
        except (ImportError, AttributeError) as exc:
            log.warning("check seam %s.%s unavailable: %s", mod, attr, type(exc).__name__)
    return found


def check_thickness(thickness: float) -> float:
    t = float(thickness)
    if not math.isfinite(t) or not THICKNESS_MIN <= t <= THICKNESS_MAX:
        raise ValueError(f"thickness must be between {THICKNESS_MIN} and {THICKNESS_MAX}")
    return t


def normalise_plan(plan: Any) -> dict:
    p = copy.deepcopy(_as_dict(plan))
    pictures = p.get("pictures")
    if not isinstance(pictures, list) or not pictures:
        raise ValueError("plan has no pictures")
    out, seen = [], set()
    for raw in pictures:
        pic = _as_dict(raw)
        pid = pic.get("id")
        if not isinstance(pid, str) or not PICTURE_ID_RE.fullmatch(pid):
            raise ValueError("picture id must match ^[a-z0-9_-]{1,64}$")
        if pid in seen:
            raise ValueError(f"duplicate picture id {pid!r}")
        seen.add(pid)
        request = pic.get("request")
        if not isinstance(request, str) or not request.strip():
            raise ValueError(f"picture {pid!r} has no request")
        view = pic.get("view") or "front"
        if view not in VIEWS:
            raise ValueError(f"picture {pid!r} view must be front or side")
        side_of = pic.get("side_of")
        side_of = side_of if isinstance(side_of, str) and side_of else None
        out.append({
            "id": pid,
            "kind": str(pic.get("kind", "diagram")),
            "request": request,
            "labels": bool(pic.get("labels", True)),
            "language": str(pic.get("language", "en")),
            "photo": bool(pic.get("photo", False)),
            "make_3d": bool(pic.get("make_3d", False)),
            "structures": list(pic.get("structures") or []),
            "purpose": str(pic.get("purpose", "")),
            # The contract calls a picture with side_of a side view, so it is never built (D-016).
            "view": "side" if side_of else view,
            "side_of": side_of,
        })
    # A wrong side_of is dropped, not rejected: the picture is still worth drawing (D-016).
    fronts = {q["id"] for q in out if q["view"] == "front"}
    for q in out:
        if q["side_of"] is not None and (q["side_of"] not in fronts or q["side_of"] == q["id"]):
            q["side_of"] = None
    p["pictures"] = out
    p.setdefault("topic", "")
    p.setdefault("mock", False)
    return p


class JobStore:
    def __init__(self, drawer: Drawer, builder: Builder, out_dir: str | os.PathLike, *,
                 planner: Planner | None = None, url_prefix: str = "/out", max_jobs: int = 200,
                 max_draws: int = 8, max_builds: int = 2, thickness: float = DEFAULT_THICKNESS,
                 judge: Judge | None = None, layouter: Layouter | None = None,
                 side_measurer: SideMeasurer | None = None, merge: Merge | None = None,
                 rephrase: Rephrase | None = None, side_timeout: float = SIDE_TIMEOUT_S):
        self.drawer, self.builder, self.planner = drawer, builder, planner
        self.judge, self.layouter, self.side_measurer, self.merge = judge, layouter, side_measurer, merge
        self.rephrase, self.side_timeout = rephrase, side_timeout
        self.out_dir = Path(out_dir).resolve()
        self.out_dir.mkdir(parents=True, exist_ok=True)
        self.url_prefix = url_prefix.rstrip("/")
        self.max_jobs = max_jobs
        self.thickness = check_thickness(thickness)
        self._jobs: OrderedDict[str, dict] = OrderedDict()
        self._tasks: dict[str, list[asyncio.Task]] = {}
        # job_id -> front id -> (side id, future of the side view's final SVG or None). Outside
        # the job dict because get() deep-copies that and futures do not copy.
        self._sides: dict[str, dict[str, tuple[str, asyncio.Future]]] = {}
        # The F13 client rate-limits itself; these caps only stop one huge burst from
        # holding hundreds of sockets or pinning every CPU core with mesh builds.
        self._draw_sem = asyncio.Semaphore(max_draws)
        self._build_sem = asyncio.Semaphore(max_builds)

    # -- planning ---------------------------------------------------------------------
    async def plan(self, text: str, language: str = "en") -> Any:
        if self.planner is None:
            raise RuntimeError("no planner configured")
        return await self.planner(text, language)

    # -- jobs -------------------------------------------------------------------------
    def create_job(self, plan: Any) -> str:
        """Must be called from inside the running event loop."""
        p = normalise_plan(plan)
        job_id = uuid.uuid4().hex[:12]
        job_dir = self.out_dir / job_id
        job_dir.mkdir(parents=True, exist_ok=False)
        _write_atomic(job_dir / "plan.json", json.dumps(p, indent=2, ensure_ascii=False).encode())
        job = {"job_id": job_id, "status": "running",
               "pictures": [self._initial_status(job_id, pic) for pic in p["pictures"]]}
        self._jobs[job_id] = job
        loop = asyncio.get_running_loop()
        sides: dict[str, tuple[str, asyncio.Future]] = {}
        for pic in p["pictures"]:
            # One measured side view per front picture; a second one is only drawn.
            if pic["side_of"] is not None and pic["side_of"] not in sides:
                sides[pic["side_of"]] = (pic["id"], loop.create_future())
        self._sides[job_id] = sides
        self._evict()
        topic = str(p.get("topic") or "")
        self._tasks[job_id] = [
            asyncio.create_task(self._run_picture(job, i, pic, topic),
                                name=f"pic-{job_id}-{pic['id']}")
            for i, pic in enumerate(p["pictures"])
        ]
        return job_id

    async def run_job(self, plan: Any) -> dict:
        """Create a job and wait for it: the demo CLI path."""
        job_id = self.create_job(plan)
        await asyncio.gather(*self._tasks.get(job_id, []), return_exceptions=True)
        return self.get(job_id)

    async def wait(self, job_id: str) -> None:
        await asyncio.gather(*self._tasks.get(job_id, []), return_exceptions=True)

    def get(self, job_id: str) -> dict | None:
        job = self._jobs.get(job_id)
        return copy.deepcopy(job) if job is not None else None

    async def aclose(self) -> None:
        tasks = [t for ts in self._tasks.values() for t in ts if not t.done()]
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    def _evict(self) -> None:
        while len(self._jobs) > self.max_jobs:
            # Finished jobs go first; a running one is only dropped when all kept jobs run.
            victim = next((jid for jid, j in self._jobs.items() if j["status"] != "running"),
                          next(iter(self._jobs)))
            self._jobs.pop(victim)
            self._sides.pop(victim, None)
            for t in self._tasks.pop(victim, []):
                t.cancel()

    def _initial_status(self, job_id: str, pic: dict) -> dict:
        return {
            "id": pic["id"], "kind": pic["kind"], "request": pic["request"],
            "purpose": pic["purpose"], "make_3d": pic["make_3d"], "status": "queued",
            "svg_id": f"{job_id}/{pic['id']}", "svg_url": None, "photo_url": None,
            "glb_url": None, "manifest": None, "error": None, "mock": False, "cached": False,
            "check": None, "layout": None, "started_at": 0.0,
            "timings": {"draw_s": None, "check_s": None, "build_s": None, "total_s": None},
        }

    def _url(self, job_id: str, name: str) -> str:
        return f"{self.url_prefix}/{job_id}/{name}"

    def _save_drawing(self, job_id: str, pid: str, st: dict, result: Any) -> str:
        job_dir = self.out_dir / job_id
        st["mock"] = bool(getattr(result, "mock", False))
        st["cached"] = bool(getattr(result, "cached", False))
        drawn = getattr(result, "request", None)
        if isinstance(drawn, str) and drawn:
            st["request"] = drawn
        svg = result.svg
        _write_atomic(job_dir / f"{pid}.svg", svg.encode("utf-8"))
        st["svg_url"] = self._url(job_id, f"{pid}.svg")
        photo = getattr(result, "photo_png", None)
        if photo:
            _write_atomic(job_dir / f"{pid}.png", photo)
            st["photo_url"] = self._url(job_id, f"{pid}.png")
        return svg

    async def _run_picture(self, job: dict, index: int, pic: dict, topic: str = "") -> None:
        job_id, pid = job["job_id"], pic["id"]
        st = job["pictures"][index]
        final_svg: str | None = None
        try:
            async with self._draw_sem:
                st["status"] = "drawing"
                st["started_at"] = time.time()
                t0 = time.perf_counter()
                try:
                    result = await self.drawer.draw(pic["request"], labels=pic["labels"],
                                                    language=pic["language"], photo=pic["photo"])
                except asyncio.CancelledError:
                    raise
                except Exception as exc:  # noqa: BLE001 - every vendor failure ends the picture
                    log.warning("draw failed for %s/%s: %s", job_id, pid, type(exc).__name__)
                    st["timings"]["draw_s"] = round(time.perf_counter() - t0, 3)
                    st["timings"]["total_s"] = st["timings"]["draw_s"]
                    st["error"] = _draw_error_message(exc)
                    st["status"] = "error"
                    return
                st["timings"]["draw_s"] = round(time.perf_counter() - t0, 3)
            svg = self._save_drawing(job_id, pid, st, result)

            # A side view is only there to be measured; it never becomes a model itself (D-016).
            build3d = pic["make_3d"] and pic["view"] != "side"
            layout = None
            if self.judge is not None or (build3d and self.layouter is not None):
                st["status"] = "checking"
                tc = time.perf_counter()
                try:
                    svg, layout = await self._check_phase(job_id, pic, st, svg, build3d, topic)
                except asyncio.CancelledError:
                    raise
                except Exception as exc:  # noqa: BLE001 - the check is advice, never a failure
                    log.warning("check failed for %s/%s: %s", job_id, pid, _short(exc))
                st["timings"]["check_s"] = round(time.perf_counter() - tc, 3)
            final_svg = svg
            self._publish_side(job_id, pid, svg)

            if build3d:
                st["status"] = "building_3d"
                t1 = time.perf_counter()
                job_dir = self.out_dir / job_id
                try:
                    try:
                        glb, manifest = await self._build(svg, self.thickness, layout)
                    except asyncio.CancelledError:
                        raise
                    except Exception as exc:  # noqa: BLE001
                        if layout is None:
                            raise
                        # A bad layout must not cost the model: the plain rules still work (D-016).
                        log.warning("3D build with layout failed for %s/%s, retrying plain: %s",
                                    job_id, pid, _short(exc))
                        layout = None
                        glb, manifest = await self._build(svg, self.thickness)
                    _write_atomic(job_dir / f"{pid}.glb", glb)
                    _write_atomic(job_dir / f"{pid}.manifest.json",
                                  json.dumps(manifest, indent=2).encode())
                    if layout is not None:
                        _write_atomic(job_dir / f"{pid}.layout.json",
                                      json.dumps(layout, indent=2).encode())
                    st["glb_url"] = self._url(job_id, f"{pid}.glb")
                    st["manifest"] = manifest
                    st["layout"] = layout
                except asyncio.CancelledError:
                    raise
                except Exception as exc:  # noqa: BLE001 - a bad mesh must not lose the drawing
                    log.warning("3D build failed for %s/%s: %s", job_id, pid, _short(exc))
                    st["error"] = f"3D build failed: {_short(exc)}"
                st["timings"]["build_s"] = round(time.perf_counter() - t1, 3)
            st["timings"]["total_s"] = round(time.perf_counter() - t0, 3)
            st["status"] = "done"
        except asyncio.CancelledError:
            st["status"], st["error"] = "error", "cancelled"
            raise
        except Exception as exc:  # noqa: BLE001 - e.g. disk full; still a readable end state
            log.exception("picture %s/%s failed", job_id, pid)
            st["status"], st["error"] = "error", f"Picture failed: {type(exc).__name__}"
        finally:
            # Always resolve, so a front picture waiting on this side view never hangs on it.
            self._publish_side(job_id, pid, final_svg)
            if all(p["status"] in ("done", "error") for p in job["pictures"]):
                job["status"] = "done"
                self._sides.pop(job_id, None)

    # -- check and layout (D-016) -----------------------------------------------------
    def _publish_side(self, job_id: str, pid: str, svg: str | None) -> None:
        for side_id, fut in self._sides.get(job_id, {}).values():
            if side_id == pid and not fut.done():
                fut.set_result(svg)

    async def _side_svg(self, job_id: str, front_id: str) -> str | None:
        entry = self._sides.get(job_id, {}).get(front_id)
        if entry is None:
            return None
        try:
            # shield: a timeout here must not cancel the future the side picture resolves.
            return await asyncio.wait_for(asyncio.shield(entry[1]), self.side_timeout)
        except asyncio.TimeoutError:
            log.warning("side view %s/%s not ready after %ss, layout without it",
                        job_id, entry[0], self.side_timeout)
            return None

    async def _check_phase(self, job_id: str, pic: dict, st: dict, svg: str, build3d: bool,
                           topic: str) -> tuple[str, dict | None]:
        verdict, layout = await self._check_once(job_id, pic, st, svg, build3d, topic)
        redrawn = False

        def unusable(v: dict | None) -> bool:
            # A mock verdict is a local name comparison, too weak to pay for a redraw (D-016).
            return v is not None and v.get("usable") is False and not v.get("mock")

        # Only an unusable picture is redrawn, once; missing structures are shown, not chased.
        if unusable(verdict) and self.rephrase is not None:
            new_svg = await self._redraw(job_id, pic, st, verdict)
            if new_svg is not None:
                redrawn, svg = True, new_svg
                verdict, layout = await self._check_once(job_id, pic, st, svg, build3d, topic)
        st["check"] = verdict
        if unusable(verdict):
            note = " ".join(str(verdict.get("note") or "").split())[:120]
            msg = f"Picture check: still unusable after one redraw{': ' + note if note else ''}" \
                if redrawn else f"Picture check: unusable{': ' + note if note else ''}"
            st["error"] = f"{st['error']}; {msg}" if st["error"] else msg
        return svg, layout

    async def _redraw(self, job_id: str, pic: dict, st: dict, verdict: dict) -> str | None:
        pid = pic["id"]
        try:
            note = str(verdict.get("note") or "the picture does not show the subject")
            request = (await self.rephrase(st["request"], note) or "").strip()[:400]
            if not request:
                return None
            async with self._draw_sem:
                result = await self.drawer.draw(request, labels=pic["labels"],
                                                language=pic["language"], photo=pic["photo"])
            return self._save_drawing(job_id, pid, st, result)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 - the first drawing is kept
            log.warning("redraw failed for %s/%s: %s", job_id, pid, type(exc).__name__)
            return None

    async def _check_once(self, job_id: str, pic: dict, st: dict, svg: str, build3d: bool,
                          topic: str) -> tuple[dict | None, dict | None]:
        # Charts, maps and flat pictures get no parts: the judge decides those locally.
        parts = await self._describe(job_id, pic["id"], svg) \
            if build3d or pic["view"] == "side" else []

        async def judged() -> dict | None:
            if self.judge is None:
                return None
            try:
                return _json_dict(await self.judge(
                    request=st["request"], kind=pic["kind"], structures=list(pic["structures"]),
                    parts=parts or [], svg=svg))
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001
                log.warning("judge failed for %s/%s: %s", job_id, pic["id"], _short(exc))
                return None

        async def laid_out() -> dict | None:
            if not build3d or self.layouter is None or not parts:
                return None
            return await self._layout(job_id, pic, st, svg, parts, topic)

        verdict, layout = await asyncio.gather(judged(), laid_out())
        return verdict, layout

    async def _describe(self, job_id: str, pid: str, svg: str) -> list[dict] | None:
        describe = getattr(self.builder, "describe", None)
        if describe is None:
            return None
        try:
            parts = await asyncio.to_thread(describe, svg)
        except Exception as exc:  # noqa: BLE001
            log.warning("describe failed for %s/%s: %s", job_id, pid, _short(exc))
            return None
        return list(parts) if isinstance(parts, list) and parts else None

    async def _layout(self, job_id: str, pic: dict, st: dict, svg: str, parts: list[dict],
                      topic: str) -> dict | None:
        pid = pic["id"]
        side_svg = await self._side_svg(job_id, pid)
        side_parts = await self._describe(job_id, pid, side_svg) if side_svg else None
        try:
            # The side picture itself goes along so Gemini can pair names across the views (D-018).
            layout = _json_dict(await self.layouter(parts, topic=topic, request=st["request"],
                                                    svg=svg, side_parts=side_parts, side_svg=side_svg))
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            log.warning("layout failed for %s/%s: %s", job_id, pid, _short(exc))
            return None
        if layout is None:
            log.warning("no layout for %s/%s", job_id, pid)
            return None
        anterior = layout.get("side_anterior")
        if side_svg and anterior in ("left", "right") and self.side_measurer and self.merge:
            try:
                names = layout.get("side_names") if isinstance(layout.get("side_names"), dict) else None
                measured = await asyncio.to_thread(self.side_measurer, svg, side_svg, anterior, names)
                merged = _json_dict(self.merge(layout, measured)) if measured else None
                if merged is not None:
                    layout = merged
            except Exception as exc:  # noqa: BLE001 - the estimate alone is still a layout
                log.warning("side measure failed for %s/%s: %s", job_id, pid, _short(exc))
        return layout

    async def _build(self, svg: str, thickness: float,
                     layout: dict | None = None) -> tuple[bytes, list[dict]]:
        async with self._build_sem:
            # CPU-bound for seconds: off the loop so polling stays responsive. The layout is
            # only passed when there is one, so a builder without that argument still works.
            args = (svg, thickness) if layout is None else (svg, thickness, layout)
            glb, manifest = await asyncio.to_thread(self.builder.build, *args)
        return bytes(glb), list(manifest)

    # -- rebuild ----------------------------------------------------------------------
    def _svg_path(self, svg_id: Any) -> tuple[str, str, Path]:
        if not isinstance(svg_id, str) or not SVG_ID_RE.fullmatch(svg_id):
            raise ValueError("svg_id must look like <12 hex chars>/<picture id>")
        job_id, pid = svg_id.split("/")
        path = (self.out_dir / job_id / f"{pid}.svg").resolve()
        # Regex already forbids '..' and '/', this guards against symlinks planted in out/.
        if not path.is_relative_to(self.out_dir) or path.parent.parent != self.out_dir:
            raise ValueError("svg_id resolves outside the output directory")
        return job_id, pid, path

    async def rebuild_model(self, svg_id: str, thickness: float,
                            use_layout: bool = True) -> tuple[str, list[dict]]:
        """Re-inflate a stored SVG at a new thickness; reads disk so it survives restarts."""
        t = check_thickness(thickness)
        job_id, pid, path = self._svg_path(svg_id)
        if not path.is_file():
            raise LookupError(f"unknown svg_id {svg_id}")
        svg = await asyncio.to_thread(path.read_text, encoding="utf-8")
        layout = await asyncio.to_thread(_read_layout, path.parent / f"{pid}.layout.json") \
            if use_layout else None
        try:
            try:
                glb, manifest = await self._build(svg, t, layout)
            except Exception:  # noqa: BLE001
                if layout is None:
                    raise
                log.warning("rebuild with layout failed for %s, retrying plain", svg_id)
                glb, manifest = await self._build(svg, t)
        except Exception as exc:  # noqa: BLE001
            raise BuildError(f"3D build failed: {_short(exc)}") from exc
        # The thickness and the mode are in the name, so the URL changes and the browser never
        # shows a stale GLB when toggling layout on and off (D-016).
        stem = f"{pid}.t{int(round(t * 100))}" + ("" if use_layout else ".flat")
        _write_atomic(path.parent / f"{stem}.glb", glb)
        _write_atomic(path.parent / f"{stem}.manifest.json", json.dumps(manifest, indent=2).encode())
        return self._url(job_id, f"{stem}.glb"), manifest
