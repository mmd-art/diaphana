# Body Explained

A doctor marks a diagnosis on a diagram, and the patient explores it at home at their own level.

Built at Big Berlin Hack, 28 to 29 November 2026, in the F13 track.

## The flow

1. The doctor enters the diagnosis and the patient's age group. A labelled vector diagram is generated.
2. The doctor taps the affected part to mark it red and sends a link.
3. The patient opens the link with a code sent to their phone.
4. The patient sees the diagram, explained for their age: child, adult or senior.
5. The patient taps a part, or asks "Why?" or "Simpler please", and gets a new diagram.
6. One tap returns to the doctor's original diagram.
7. The doctor sees what the patient tapped and asked, which shows what was not understood.

## Try the prototype

Serve the folder and open it in a browser. No install, no keys.

```sh
node server/server.mjs
```

Then open http://localhost:8787. The server has no dependencies to install (Node 20 or newer). With `F13_API_KEY` in `.env`, the Generate button asks F13 for a fresh drawing; without a key the app shows the F13 drawings saved in `prototype/`. Opening `prototype/index.html` directly as a file also works, but only with the flat diagram: the 3D heart needs the page to be served.

It is a clickable reference for the flow and the look. The stage has three views. **Diagram** is a real F13 drawing: every part is its own named shape, so it can be tapped and marked. **3D body** is real anatomy (see credits below). **Both** shows them side by side: marking a part in one marks it in the other, matched by part name. Drag to rotate, tap a part, use X-ray to see the valves inside the 3D body and Explode to pull the parts apart. The rest is still sample data: the texts are prewritten, any six digits pass the code step, and the voice is the browser's own. No partner service is connected yet.

## Pictures to 3D pipeline (D-014)

Type anything about the human body. Gemini plans the pictures that explain it, F13 Espresso draws each one as an SVG, and anatomy pictures are inflated into a 3D model in which every body part is its own named, clickable mesh.

```mermaid
flowchart LR
    U[User text] --> P[POST /api/plan<br/>Gemini → JSON plan]
    P --> J[POST /api/jobs<br/>one job per picture]
    J --> F[F13 Espresso<br/>SVG + optional photo]
    F --> C[(disk cache)]
    F --> M[svg2mesh<br/>parse → inflate → GLB]
    M --> V[Frontend<br/>SVG grid + 3D viewer + parts list]
```

### Setup

Needs Python 3.11 or newer, [uv](https://docs.astral.sh/uv/) and Node 22 or newer.

```sh
cp .env.example .env                      # then fill in the keys below
cd backend && uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements.txt
cd ../frontend && npm install
```

| Variable | What it is |
|---|---|
| `ESPRESSO_API_KEY` | F13 Espresso key (lasts 48 hours). `F13_API_KEY` is read as a fallback (D-015). Without it the F13 client runs in mock mode and returns the two fixture SVGs, marked as sample data |
| `GEMINI_API_KEY` | Gemini key. Without it the planner returns a one-picture sample plan, marked as sample data |
| `GEMINI_MODEL` | Required with a Gemini key. `.env.example` has the Flash model id current on 2026-11-28 |
| `PLAN_SIDE_VIEWS` | Optional. `1` also requests a side view to measure depth from. Off by default |

Keys stay on the server: the browser only talks to its own origin, and the dev server proxies `/api` and `/out` to the backend.

### Run

```sh
cd backend && .venv/bin/python -m uvicorn app.main:app --port 8000     # API on :8000
cd frontend && npm run dev                                             # app on http://localhost:5173
```

`http://localhost:5173/?glb=<url>&manifest=<url>` opens only the 3D viewer on a given model.

### Demo script and tests

```sh
backend/.venv/bin/python scripts/demo.py "explain a torn ACL"                    # plan, SVGs, GLBs and manifests in ./out/<run-id>/
backend/.venv/bin/python scripts/demo.py --only-f13 "the human heart, labelled"  # one SVG and its latency
cd backend && .venv/bin/python -m pytest -q                                      # offline, never calls a vendor
scripts/gate.sh                                                                  # everything that must be green before a commit
```

Every F13 call is appended to `logs/f13_calls.jsonl` as one flat JSON line (request, status, latency, cache and mock flags). Repeated requests are served from `.cache/f13/`.

### How the 3D is made

Body Explained turns each coloured region of an anatomy SVG into a rounded 3D part by solving a Poisson equation and taking its square root. Baran and Lehtinen describe this inflation (Notes on Inflating Curves, 2009), and Ink-and-Ray (Sýkora et al., ACM TOG 2014) and Monster Mash (Dvorožňák et al., SIGGRAPH Asia 2020) build on it. Like those systems, we solve it with a cotangent finite-element Laplacian on a constrained Delaunay triangulation, and we close each part with a mirrored back side, as Teddy (Igarashi et al., 1999) and Monster Mash do. Parts are stacked in the drawing's depth order, following the bas-relief idea of Ink-and-Ray. Sources and what was checked: `notes/INFLATION_RESEARCH.md`.

Part names come from the picture itself: F13 names each part in the SVG, and that name becomes the mesh name and the entry in the parts list.

### Checked pictures and estimated depth (D-016)

After F13 draws a picture, Gemini does two more things. It checks the picture against the plan and lists any planned structure the picture does not show. For anatomy, it also estimates how the named parts sit front to back, how thick each is, and whether it is a solid, a sheet or a cord. The builder then places and sizes the parts from that layout; Gemini never produces geometry. The viewer says "Depth estimated by Gemini" and has a switch back to the flat relief for comparison.

Setting `PLAN_SIDE_VIEWS=1` also asks F13 for a side view and measures depth from it where both views name the same part. It is off by default: in a live run it added about 13 s and measured nothing, because F13 named the parts differently in the two pictures.

### Known limits

- Inflation guesses depth. Thickness comes from how wide a shape is on the page, not from anatomy.
- The front-to-back layout is a language model's estimate. Nobody has checked it against an anatomy source, and it adds 5 to 11 s per 3D picture.
- With a layout, the thin gaps a drawing leaves between parts show as slits from an angle, and parts drawn only as outlines or strokes keep their drawn width whatever the layout says.
- The back is a flattened mirror of the front. The viewer therefore opens in relief mode, limited to 35° either side.
- Every part is a closed rounded shape. A vessel entering a chamber is not joined to it, and parts hidden behind others in the drawing are not rebuilt.
- Choices of ours that no paper backs: later parts are lifted by 0.6 of the surface below, the back is flattened to 0.85, a part's height is capped so a large organ does not dwarf small ones, and each piece is scaled so a long strip has a round cross-section (the plain formula makes it 1.41 times too tall).
- In a hand-drawn SVG without part names, labels are matched to the nearest shape and can land on the wrong part.
- F13 photos are generated, not real anatomy.
- Jobs live in memory and are lost on a restart; files in `out/` stay.

## Partner technologies

| Partner | Job in the product | Status |
|---|---|---|
| F13 | Generates every diagram as vector graphics | Connected: live through `server/server.mjs` and `backend/app/f13.py`, with saved drawings as fallback |
| Gemini | Plans the pictures that explain a question (`backend/app/planner.py`); later also the three explanation levels | Connected for planning |
| Vonage | Sends the phone code that opens the patient's link | Connected in `server/server.mjs` (send and check); not yet tried on a real phone |
| ClickHouse | Stores visits and every patient tap and question | Not connected |
| Tavily | Finds trusted patient sources for each explanation | Not connected |
| Gradium | Reads the explanation aloud | Not connected |
| Aikido | Security scan of this repository | Not connected |

## Planned structure

```
prototype/   clickable reference: one HTML file plus the 3D heart pack
server/      server.mjs: serves the app and calls F13 with the key kept on the server
tools/       extract_heart.py cuts an organ pack out of the anatomy data; f13_draw.mjs asks F13 for one drawing
samples/     drawings generated by F13 during the hackathon
docs/        contracts between the screens and each service
backend/     Python service: Gemini planner, F13 client, svg2mesh (SVG to GLB), job API
frontend/    Vite + React app: plan cards, picture grid, 3D viewer with a parts list
scripts/     gate.sh, and demo.py which runs the pipeline from the command line
web/         the app: doctor screen, code step, patient screen, 3D body   (to be added)
server/      one small API that talks to the partner services             (to be added)
```

`docs/CONTRACTS.md` describes what each service step receives and returns. The screens can be built against sample answers in that shape while each real service is connected behind it.

## Keys

Copy `.env.example` to `.env` and fill in your own keys. `.env` is ignored by git. Never commit a key.

## Third-party work

- **Anatomy geometry:** BodyParts3D, © The Database Center for Life Science, licensed under CC Attribution 4.0 International. https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html
- **Simplified, browser-ready form of that geometry:** the human-atlas project (MIT code), https://github.com/ashemag/human-atlas. `tools/extract_heart.py` reads its model files and writes the heart and great vessels (17 groups, about 85,000 triangles) into `prototype/heart.json`. Our changes: selection of heart structures, recentring, scaling and packing.
- **3D rendering:** three.js r128 (MIT), loaded from a CDN.

More organs can be packed the same way by extending the group list in the tool.

## Not medical advice

This is a hackathon project. The explanations are illustrative, are not checked by a clinician, and the tool does not diagnose.

---

<!-- harness:start -->
## Harness

How agents are kept safe in this repo.

### Rules

| Topic | Description |
|---|---|
| [AGENTS.md](AGENTS.md) | The working agreement every agent reads first |
| [CLAUDE.md](CLAUDE.md) | Loads AGENTS.md into Claude Code |

### Register

| Topic | Description |
|---|---|
| [REQUIREMENTS.md](docs/REQUIREMENTS.md) | What the submission must do, so nobody drops a rule |
| [DECISIONS.md](docs/DECISIONS.md) | Every settled choice with its reason, so it is not argued again |
| [OPEN_QUESTIONS.md](docs/OPEN_QUESTIONS.md) | What is still undecided and the exact step that settles it |
| [PLATFORM_CONSTRAINTS.md](docs/PLATFORM_CONSTRAINTS.md) | Vendor facts marked checked or unchecked, so nobody builds on a guess |

### Checks

| Topic | Description |
|---|---|
| [boundary_check.py](scripts/boundary_check.py) | Fails on a cited id or doc path that does not exist, or a tracked secret |

### Gate

| Topic | Description |
|---|---|
| [gate.sh](scripts/gate.sh) | The free checks to run before every commit |

### Docs

| Topic | Description |
|---|---|
| [docs/README.md](docs/README.md) | The owner index: which doc owns which fact |
| [PRODUCT.md](docs/PRODUCT.md) | Goal, users and what the product is not |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | The map every agent builds from |
| [DESIGN.md](docs/DESIGN.md) | The look every screen follows |
| [OVERVIEW.md](docs/OVERVIEW.md) | The whole idea on one page and what it does not claim |
| [PLANS.md](docs/PLANS.md) | Work that spans sessions and its log |
<!-- harness:end -->
