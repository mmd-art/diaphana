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

`GET /api/visits/:id/events` returns the list in time order for the doctor.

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

#### Anchored cords and measured rows (D-018)

Every field below is optional. A layout without them builds exactly as before.

```json
Layout adds          { "depth_span": 0.31, "side_names": { "lateral_meniscus": "meniscus" }, "focus": ["anterior_cruciate_ligament"] }
Layout.parts[] adds  { "tissue": "bone | cartilage | ligament | tendon | muscle | skin | fat | artery | vein | nerve | membrane | fluid | organ | other",
                       "anchors": [ { "to": "femur", "at": "front | centre | back" } ],
                       "profile": { "y": [-0.6, -0.5], "mid": [0.02, 0.03], "half": [0.11, 0.12] } }
```

- `focus` names the one to three parts the user's question is about, as Gemini reads the question against the picture. The 2D picture rings them and the 3D view highlights them, labelled "Asked about". It marks what was asked about; it never claims the drawing shows damage.
- `tissue` is Gemini's estimate of what the part is made of. The viewer uses it only to pick the part's colour, so that skin, bone, cartilage, ligament and muscle each read as themselves; parts without it keep the drawing's colour.
- `anchors` is for cords: each entry names a part from `attached_to` and says where on it, front to back as the viewer of this picture sees it, the cord is fixed. It is Gemini's estimate (`estimated: true` covers it). The builder runs the cord from one anchor to the other in 3D; a cord with no usable anchor is laid on the surface as before.
- `side_names` maps a front-view `Part.name` to the name the side view gives the same structure, where the two differ. It comes from Gemini, which is now shown both pictures as images, and is only used to pair parts for measuring.
- `profile` is measured from the side view, never estimated: for rows `y` of the front picture (ascending, front-view units), `mid` is the centre of the part front to back and `half` is half its depth, both in the same units as `x` and `y` (larger side of the drawing = 2.0), positive `mid` towards the viewer.
- `profile` and `depth_span` are only given when at least three parts named in both views agree on one registration, and never when the "side" picture shows its parts where the front picture does (F13 sometimes draws the front again). Otherwise the side view gives one `z` and `depth` per part as before, or nothing.
- `depth_span` is half the subject's measured front-to-back extent in those units. When present, `z` = ±1 means ±`depth_span`, so measured and estimated parts share one scale.

```python
# app/layout.py
async def make_layout(parts, *, topic, request, svg, side_parts=None, side_svg=None, client=None, model=None) -> dict | None: ...
# app/svg2mesh/sideview.py
def measure_side_view(front_svg: str, side_svg: str, anterior: str, names: dict[str, str] | None = None) -> dict | None: ...
# app/svg2mesh/raster.py
def svg_png(svg: str, size: int = 768) -> bytes | None: ...   # the picture Gemini is shown
# app/svg2mesh/anchor.py
def anchored_path(points2d, radius, closed, anchors: list[tuple[str, str]], surfaces: Surfaces, fallback_z: float) -> np.ndarray | None: ...
# app/svg2mesh/rowprofile.py
def read(raw) -> RowProfile | None: ...
def solid(flat: inflate.Flat, prof: inflate.Profile, rows: RowProfile, thickness: float = 1.0) -> inflate.Blob: ...
```

```python
# app/svg2mesh/builder.py
class InflationBuilder:
    def describe(self, svg: str) -> list[dict]: ...   # [{name, label, color, kind, bbox: [minx, miny, maxx, maxy], area}] in normalized 2D
    def build(self, svg: str, thickness: float = 1.0, layout: dict | None = None) -> tuple[bytes, list[dict]]: ...
# app/layout.py
async def make_layout(parts: list[dict], *, topic: str, request: str, svg: str,
                      side_parts: list[dict] | None = None, side_svg: str | None = None,
                      client=None, model=None) -> dict | None: ...
def merge_layouts(base: dict | None, measured: dict | None) -> dict | None: ...
# app/judge.py
async def judge_picture(*, request: str, kind: str, structures: list[str], parts: list[dict], svg: str,
                        client=None, model=None) -> dict | None: ...   # a Verdict
# app/svg2mesh/sideview.py
def measure_side_view(front_svg: str, side_svg: str, anterior: str,
                      names: dict[str, str] | None = None) -> dict | None: ...   # a partial Layout
```

