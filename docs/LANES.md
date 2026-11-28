# Lanes

<!--
Status: current - changes when the team moves a task or a file changes owner
Checked against: a22b6f8
-->

Who builds what, and which files each person owns (D-012). Written for people and for their coding agents.

## 1. How to work in a lane

1. Find your name in section 2. That lane is your whole job until the team moves it.
2. Edit only the files your lane owns. Reading anything is fine.
3. If you need a change in a file you do not own, do not edit it. Add a row to section 5 and tell the owner. Keep working inside your lane meanwhile.
4. Lanes talk to each other only through the shapes in docs/CONTRACTS.md. To change a shape, change that doc first and tell every lane it touches.
5. `prototype/` is a frozen reference. It shows the whole flow working on one page. Read it and copy from it; do not edit it.
6. Pull with rebase before every push, commit small, run `scripts/gate.sh` first (AGENTS.md).
7. Keys never go into chat, commits or docs. They live in each person's own `.env`.

## 2. The lanes

| Lane | Owner | Owns these files | Delivers |
|---|---|---|---|
| Frontend | Philipp | `web/` except `web/src/body3d/` and `web/src/live/`; docs/DESIGN.md; `frontend_references/` | The real app: the doctor's live dashboard and the patient's home board (D-009), in the agreed look. Mounts the 3D component and the transcript panel from the other lanes. |
| Aikido side track | Philipp | docs/AIKIDO_STRATEGY.md, docs/AIKIDO_SIDETRACK.md, the firewall lines in `server/server.mjs` | Aikido connected and scanning all weekend, findings triaged (D-002, D-006). |
| F13 to 3D | Artem | `server/routes/f13.mjs`, `web/src/body3d/`, `tools/f13_draw.mjs`, `tools/extract_heart.py`, `prototype/`, `samples/` | F13 drawings through `POST /api/diagram`. A 3D component that takes the part names of an F13 drawing, finds the same structures in the anatomy data, lights them up and reports taps back. Organ packs for the demo diagnoses (Q-011). |
| Transcript to F13 request | Vitor | `server/routes/live.mjs`, `server/lib/gemini.mjs`, `web/src/live/` | `POST /api/live/prompt` (D-010): the transcript and patient profile go in; the F13 request, the marks, the plain-language facts and the anatomy names come out. The microphone and transcript panel, and the choice of speech-to-text (Q-010). |
| Keys and accounts | Amina | `.env.example`, `tools/check_keys.mjs`, the key and credit rows in docs/PLATFORM_CONSTRAINTS.md | Every partner key obtained and given to each teammate privately. A free check that says which keys work. Credits watched so nothing runs dry during the demo. |
| Server core | Artem | `server/server.mjs`, `server/lib/` | The server stays small and running. Other lanes add a file under `server/routes/` and one line in the MODULES list; that one line needs no request. |

## 3. What each lane can rely on today

Checked by running it, on 28 Nov.

| Piece | State | Where |
|---|---|---|
| F13 drawing, live | Works, about 1 to 3 s | `server/routes/f13.mjs`, `POST /api/diagram` |
| F13 part names | Follow the words of the request | docs/PLATFORM_CONSTRAINTS.md, `samples/knee-labelled.svg` |
| Tap and mark on the F13 drawing | Works in the reference | `prototype/index.html` (search `paintF13`) |
| 3D heart, marked by part name | Works in the reference, heart only | `prototype/index.html` (search `setup3d`), `prototype/heart.json` |
| Phone code | Built; not yet tried on a real phone | `server/routes/visits.mjs` |
| Transcript step | Empty placeholder that answers "not built" | `server/routes/live.mjs` |
| Explanations at three levels | Sample texts only | `prototype/index.html` (search `var DX`) |

Run it: `node server/server.mjs`, then open http://localhost:8787. No install needed.

## 4. Done when

| Lane | Done when |
|---|---|
| Frontend | A doctor can run one visit from start to send, and a patient can open and explore it, on a laptop and a phone |
| F13 to 3D | For each demo diagnosis, marking a part in the F13 drawing lights the same structure in 3D, and tapping in 3D marks it in the drawing |
| Transcript to F13 request | Three spoken demo scripts each produce a drawing with the right part marked, measured on a written list of cases |
| Keys and accounts | `node tools/check_keys.mjs` is green for F13, Gemini, Vonage, Tavily, ClickHouse and Gradium on every teammate's machine |
| Aikido side track | The final Aikido report screenshot is ready for the submission form (R4) |

## 5. Requests between lanes

| From | To | What is needed | State |
|---|---|---|---|
| F13 to 3D | Transcript to F13 request | Write the part names in the F13 request the way the anatomy data names them, so the 3D match is exact | Open |
| Aikido side track | Everyone | Amina's overnight agent plants and fixes small security risks in `server/` and `web/` (D-013, issue #10). Pull with rebase often; tell Amina if a plant touches code you are changing | Open |
| F13 to 3D | Everyone | Agree the demo diagnoses; the anatomy data has no knee ligaments (Q-011) | Open |
| Amina (phone code) | F13 to 3D (`prototype/`) | On the code screen, show `r.body.error.message` when `/api/verify/check` answers 410 (`expired`). Today every non-429 failure says "That code is not right", so a patient with an expired code keeps retyping it instead of asking for a new one | Open |

## 6. Nobody owns these yet

- Visits and the patient's taps stored in ClickHouse, and the doctor's view of them.
- Trusted sources through Tavily.
- Read aloud through Gradium.
- One real-phone test of the phone code. The Vonage account has little credit left (docs/PLATFORM_CONSTRAINTS.md).
- The demo script, the 2-minute video and the submission README (R4).
- Making the repository public before the deadline. Only the repository owner can do this.
