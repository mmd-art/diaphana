# Contracts

<!--
Status: current - changes with the API
Checked against: cef12ea
-->

What each step receives and returns. These are proposals so that four people can build in parallel; change them here first when something needs to change.

All bodies are JSON. `level` is one of `kid`, `adult`, `senior`.

## Explain a diagnosis (Gemini)

`POST /api/explain`

```json
{ "diagnosis": "Atrial fibrillation", "level": "senior" }
```

Returns the affected structures, the three explanation levels and a brief for the diagram.

```json
{
  "structures": [{ "name": "Left atrium" }, { "name": "Right atrium" }],
  "levels": {
    "kid":    { "head": "", "body": "", "next": "", "why": "" },
    "adult":  { "head": "", "body": "", "next": "", "why": "" },
    "senior": { "head": "", "body": "", "next": "", "why": "" }
  },
  "diagramBrief": "Labelled front view of the human heart, four chambers, valves and great vessels"
}
```

## Draw a diagram (F13)

`POST /api/diagram`

```json
{ "brief": "", "level": "senior", "kind": "main", "focus": null }
```

`kind` is `main`, `why` or `part`. `focus` names a part when the patient tapped one.

```json
{ "svg": "<svg>...</svg>", "parts": [{ "id": "left-atrium", "label": "Upper left chamber" }] }
```

Each part must be its own shape with a stable `id`, so it can be tapped and marked.

## Find a structure in the 3D body

In the browser, from the anatomy viewer:

```ts
findStructure(name: string): string[]   // mesh ids, empty when nothing matches
highlight(meshIds: string[]): void      // isolate and colour red
```

## Visits

`POST /api/visits` creates a visit when the doctor presses send.

```json
{ "patientName": "", "phone": "", "diagnosis": "", "level": "senior", "marked": ["left-atrium"], "explain": {}, "diagramSvg": "" }
```

```json
{ "visitId": "", "link": "" }
```

## Phone code (Vonage)

`POST /api/verify/start` with `{ "visitId": "" }` sends the code and returns `{ "sent": true }`.

`POST /api/verify/check` with `{ "visitId": "", "code": "123456" }` returns `{ "ok": true, "visit": {} }` or `{ "ok": false }`.

The visit is never returned before the code is checked.

## What the patient explored (ClickHouse)

`POST /api/events` with `{ "visitId": "", "type": "tap", "detail": "left-atrium" }`.

`type` is one of `open`, `tap`, `why`, `simpler`, `next`, `listen`, `back`.

`POST /api/events` answers `202 { "ok": true }` at once and writes in the background, so a sleeping ClickHouse never holds up the patient.

Only a visit whose phone code has passed can take events; any other `visitId` gets `403 { "error": { "code": "locked" } }` and nothing is written.

`GET /api/events?visitId=` returns `[{ "type": "", "detail": "", "at": "2026-11-28T16:06:34.710Z" }]` in time order for the doctor. (The server matches exact paths only, so the visit id goes in the query, not the path.)

The phone number and the patient's name are not stored in ClickHouse.

## Trusted sources (Tavily)

`GET /api/sources?diagnosis=` returns `[{ "title": "", "url": "" }]`, limited to an agreed list of medical sites.

## Read aloud (Gradium)

`POST /api/speak` with `{ "text": "", "level": "senior" }` returns audio.

## Transcript to diagram prompt (LLM, D-010)

`POST /api/live/prompt`

```json
{ "visitId": "", "transcript": "…the front cruciate ligament in your left knee is partly torn…", "level": "adult", "language": "en" }
```

```json
{
  "f13Prompt": "Labelled side view of a left knee: femur, tibia, patella, ACL (id acl), PCL (id pcl), medial meniscus (id meniscus-medial). Clean medical illustration.",
  "marks": [{ "partId": "acl", "kind": "damaged", "note": "partial tear" }],
  "facts": [{ "head": "", "body": "" }],
  "atlasNames": { "acl": "Anterior cruciate ligament" }
}

### The MRI report as a second way in (D-017)

Same route, same response. One extra request field says where the text came from; the report text goes in `transcript`.

```json
{ "visitId": "", "source": "report", "transcript": "MRI left knee: partial tear of the anterior cruciate ligament…", "level": "adult", "language": "en" }
```

`source` is `transcript` (default, the doctor's words) or `report` (text the patient pasted from their MRI report). Pasted text only for the demo; a photographed report (image field + text recognition) is not in scope.

## Translate a transcript sentence (LLM)

`POST /api/live/translate`

```json
{ "visitId": "", "text": "Das vordere Kreuzband ist teilweise gerissen.", "from": "de", "to": "tr" }
```

```json
{ "text": "Ön çapraz bağ kısmen yırtılmış.", "machine": true }
```

One finished sentence at a time, so the transcript can stream. Medical terms keep their meaning; nothing is added or left out. `machine: true` marks it as a machine translation.

## Summarise a visit for the patient (LLM)

`POST /api/live/summary`

```json
{ "visitId": "", "level": "adult", "language": "en" }
```

```json
{
  "have":  [""],
  "next":  [""],
  "watch": [""],
  "sections": [{ "from": 0, "to": 42, "title": "What the ACL is", "said": "", "partIds": ["anterior-cruciate-ligament"] }]
}
```

- Built only from that visit's transcript (or report) and the doctor's marks; no sentence that the doctor did not say or imply. `from` / `to` are seconds into the visit.
- `have` / `next` / `watch` are short plain sentences for the three summary blocks; empty lists are fine.
- 404 `{ "error": { "code": "no_visit" } }` when no `/api/live/prompt` call exists for that visit, like `/api/live/answer`.

## Answer a patient's question (LLM)

`POST /api/live/answer`

```json
{ "visitId": "", "question": "Will it heal by itself?", "partId": "anterior-cruciate-ligament", "level": "adult", "language": "en" }
```

`partId` is the part the camera is on when the patient asks, or `null`.

```json
{
  "head": "",
  "body": "",
  "partId": "anterior-cruciate-ligament",
  "askDoctor": false,
  "sources": [{ "title": "", "url": "" }]
}
```

- The answer is grounded in this visit only: its transcript or report and the doctor's marks. It never contradicts the doctor and is labelled as not medical advice.
- `partId` tells the frontend where to fly the camera; it is a `data-part` name of the visit's F13 drawing.
- `askDoctor: true` when the visit cannot settle it; the frontend then shows "Ask your doctor at the next visit" and logs it as still unclear.
- `sources` may be empty until Tavily has an owner (LANES.md section 6).

## Pictures and 3D pipeline (D-014)

The Python service in `backend/`. Text in, a plan of pictures out, each picture drawn by F13 Espresso and, for anatomy, inflated into a 3D model. Vendor shapes: docs/F13_ESPRESSO_API.md.

### HTTP

| Route | Body | Returns |
|---|---|---|
| `GET /api/health` | | `{ "ok": true, "mock_f13": bool, "mock_planner": bool }` |
| `POST /api/plan` | `{ "text": "1..500 chars", "language": "en" }` | a Plan |
| `POST /api/jobs` | `{ "plan": Plan }` | `{ "job_id": "" }` |
| `GET /api/jobs/{job_id}` | | a Job |
| `POST /api/model` | `{ "svg_id": "", "thickness": 0.2..3.0 }` | `{ "glb_url": "", "manifest": [Part] }` |
| `GET /out/...` | | static files written by jobs |

To redraw one picture, post a new job whose plan holds only that picture.

```json
Plan    { "topic": "", "mock": false, "pictures": [Picture] }
Picture { "id": "p1", "kind": "diagram | drawing | chart | map", "request": "<= 400 chars",
          "labels": true, "language": "en", "photo": false, "make_3d": true,
          "structures": ["anterior cruciate ligament"], "purpose": "" }
Job     { "job_id": "", "status": "running | done", "pictures": [PictureStatus] }
PictureStatus {
  "id": "p1", "kind": "", "request": "", "purpose": "", "make_3d": true,
  "status": "queued | drawing | building_3d | done | error",
  "svg_id": "<job_id>/<picture_id>", "svg_url": "/out/…svg", "photo_url": null,
  "glb_url": null, "manifest": null, "error": null, "mock": false, "cached": false,
  "started_at": 0.0, "timings": { "draw_s": null, "build_s": null, "total_s": null } }
Part    { "id": "femur", "name": "femur", "label": "Femur", "color": "#d3d1c7",
          "kind": "region | tube", "centroid": [0, 0, 0], "bbox": [[0, 0, 0], [0, 0, 0]] }
```

`Part.name` is the name of exactly one node in the GLB. Coordinates are the GLB's: drawing centred, y up, +z towards the viewer, larger viewBox side = 2.0. `mock: true` marks sample data made without the vendor.

### Python seams

```python
# app/svg2mesh/builder.py
class ModelBuilder(Protocol):
    def build(self, svg: str, thickness: float = 1.0) -> tuple[bytes, list[dict]]: ...  # (glb, [Part])
# app/f13.py
@dataclass
class F13Result: svg: str; photo_png: bytes | None; latency_s: float; cached: bool; mock: bool; request: str
class F13Error(Exception): status: int; code: str
class F13Client:
    def __init__(self, api_key: str | None = None, *, cache_dir=None, log_path=None, rephrase=None): ...
    async def draw(self, request: str, *, labels=False, language="en", photo=False) -> F13Result: ...
    async def aclose(self) -> None: ...
# app/planner.py
async def make_plan(text: str, language: str = "en") -> Plan: ...
async def rephrase(request: str, error: str) -> str: ...
# app/config.py
settings  # espresso_api_key, gemini_api_key, gemini_model, out_dir, cache_dir, f13_log_path, cors_origins
```

### Checked pictures and estimated depth (D-016)

After F13 draws a picture, Gemini checks it and, for 3D, says how the named parts sit front to back. The builder does the geometry; Gemini only supplies the layout. Depth from Gemini is an estimate and is always marked `estimated: true`.

```json
Picture adds       { "view": "front | side", "side_of": null }
PictureStatus adds { "status": "… | checking | …", "check": Verdict | null, "layout": Layout | null }
Verdict { "ok": true, "usable": true, "present": ["femur"], "missing": ["patella"], "note": "", "mock": false }
Layout  { "source": "gemini | side_view | gemini+side_view", "estimated": true, "side_anterior": "left | right | null",
          "parts": [ { "name": "femur", "z": 0.0, "depth": 1.0, "form": "solid | sheet | cord",
                       "attached_to": ["tibia"], "source": "gemini | side_view" } ] }
```

- `status` order: `queued → drawing → checking → building_3d → done | error`.
- `Layout.parts[].name` is a `Part.name`. `z` is the part's centre from back (−1) to front (+1). `depth` multiplies the part's default thickness, 0.2 to 2.5.
- A picture with `side_of: "p1"` is the side view of `p1`: it is drawn and shown, never built in 3D itself, and where both views name the same part its measured depth replaces Gemini's (`source: "side_view"`).
- `POST /api/model` adds `"use_layout": true`. `false` rebuilds with the plain stacking rules, for comparison.
- Without a Gemini key there is no layout (`null`, the plain rules apply), and the check only compares names locally and is marked `mock: true`.

```python
# app/svg2mesh/builder.py
class InflationBuilder:
    def describe(self, svg: str) -> list[dict]: ...   # [{name, label, color, kind, bbox: [minx, miny, maxx, maxy], area}] in normalized 2D
    def build(self, svg: str, thickness: float = 1.0, layout: dict | None = None) -> tuple[bytes, list[dict]]: ...
# app/layout.py
async def make_layout(parts: list[dict], *, topic: str, request: str, svg: str,
                      side_parts: list[dict] | None = None, client=None, model=None) -> dict | None: ...
def merge_layouts(base: dict | None, measured: dict | None) -> dict | None: ...
# app/judge.py
async def judge_picture(*, request: str, kind: str, structures: list[str], parts: list[dict], svg: str,
                        client=None, model=None) -> dict | None: ...   # a Verdict
# app/svg2mesh/sideview.py
def measure_side_view(front_svg: str, side_svg: str, anterior: str) -> dict | None: ...   # a partial Layout
```

