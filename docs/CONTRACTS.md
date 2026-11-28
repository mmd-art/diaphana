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

For the stage handover, include `"requirePin": true` in `POST /api/visits`. The response is
`{ "visitId": "", "accessPin": "012345" }`. Show the access PIN to the doctor for in-person handover.
The patient enters that PIN in `POST /api/verify/start` as `{ "visitId": "", "accessPin": "012345" }`.
A wrong PIN returns 403 and sends no SMS. Five incorrect PINs lock the link and require a fresh handover.
A correct PIN starts Vonage Verify and issues an HTTP-only cookie for that browser.

Use the existing `POST /api/verify/check` shape from the same browser with the six-digit SMS code.
On success the server replaces the pending cookie with a visit session valid for an hour.
Use same-origin requests so the browser sends the cookie when reading the saved visit or logging patient events.

## What the patient explored (ClickHouse)

`POST /api/events` with `{ "visitId": "", "type": "tap", "detail": "left-atrium" }`.

`type` is one of `open`, `tap`, `why`, `simpler`, `next`, `listen`, `back`.

`POST /api/events` answers `202 { "ok": true }` at once and writes in the background, so a sleeping ClickHouse never holds up the patient.

Only a visit whose phone code has passed can take events, plus the app's sample visit (`visitId` `sample`), which has no code; any other `visitId` gets `403 { "error": { "code": "locked" } }` and nothing is written.

`GET /api/events?visitId=` returns `[{ "type": "", "detail": "", "at": "2026-11-28T16:06:34.710Z" }]` in time order for the doctor. (The server matches exact paths only, so the visit id goes in the query, not the path.)

The phone number and the patient's name are not stored in ClickHouse.

## Trusted sources (Tavily)

`GET /api/sources?diagnosis=` returns `[{ "title": "", "url": "" }]`, limited to an agreed list of medical sites.

- At most 5 pages, one per site, in Tavily's ranking order. Only `https` pages on exactly these hosts, no PDFs, only `/health/` pages on `my.clevelandclinic.org` and only `/diseases-conditions/` and `/tests-procedures/` on `www.mayoclinic.org` (their other sections are booking pages or written for doctors): `medlineplus.gov`, `www.nhs.uk`, `www.mayoclinic.org`, `my.clevelandclinic.org`, `orthoinfo.aaos.org`, `www.niams.nih.gov`, `www.healthdirect.gov.au`. Subdomains such as NHS trust leaflets or Mayo's news site are left out, though Tavily returns them.
- `diagnosis` is plain words, matched without regard to case or spacing. The two demo cases are `partial ACL tear` and `lumbar disc herniation`: the server looks both up at start, so the stage never waits on a search.
- Each answer is kept in memory per diagnosis for as long as the server runs; a second ask never calls Tavily.
- If Tavily fails or times out (8 s) before the first answer, the demo cases get a fixed list with `"sample": true` on every item; other diagnoses get `502 { "error": { "code": "tavily_error" } }`. Without a key the demo cases get the same sample list and others `503 no_key`. A missing or overlong (over 200 characters) diagnosis is `400 bad_diagnosis`.
- An empty list is a real answer: none of the agreed sites matched.

## Read aloud (Gradium)

`POST /api/speak` with `{ "text": "", "level": "senior" }` returns audio.

## MRI intake (D-022)

`POST /api/mri`. The patient's scan opens the dashboard on the part of the body it shows.

```json
{ "images": ["data:image/png;base64,…"], "report": "MRI left knee: partial tear of the anterior cruciate ligament…" }
```

`images` is one to six slices of the scan as PNG or JPEG. `report` is optional: the written findings that came with the scan.

```json
{
  "region": "left-knee",
  "pack": "knee",
  "findings": [{ "id": "anterior_cruciate_ligament", "label": "Anterior cruciate ligament", "kind": "damaged", "note": "partial tear", "source": "report" }],
  "context": ["femur", "tibia", "fibula", "patella"],
  "source": "gemini"
}
```

- `context` lists the structures to keep visible, faded, around the findings: the four knee bones, or L1 to the sacrum with the discs between.
- `region` is `left-knee`, `right-knee`, `lumbar-spine`, or `null` when the scan shows neither. `pack` says which anatomy manifest the ids come from: `knee` (`/anatomy/knee.manifest.json`) or `body` (`/anatomy/body.manifest.json`).
- `region` comes from Gemini looking at the images. A side the images cannot show (left or right knee) is taken from the report, else it is `right-knee`, as the focus view does.
- `findings` come only from the report text; without a report the list is empty. Gemini does not decide what is wrong from the pixels (Q-014). `kind` is `damaged` (a tear, a herniation, a fracture) or `noted` (named in the report without that, such as a bulging disc).
- Every `id` is an id from that manifest. Anything else is dropped, so no structure name is ever made up.
- `source` is `gemini`, or `sample` when no Gemini key is set: then the region is read from the report's own words.
- Volume files (DICOM, `.mha`) are not read by this route. The sample scans are cut into slices beforehand by `tools/mri_slices.py`.

## AI pre-read of a scan (D-027)

`GET /api/mri/samples` lists the demo scans on this machine: `{ "samples": [{ "id": "spider-4", "region": "lumbar-spine", "title": "", "ready": true }] }`. `ready` is false until that reader's `mri/<reader>/setup.sh` has run.

`POST /api/mri/read` with `{ "sample": "spider-4" }` runs the reader for that region on the whole volume.

```json
{
  "sample": "spider-4",
  "region": "lumbar-spine",
  "pack": "body",
  "preRead": [
    { "id": "intervertebral_disk_of_third_lumbar_vertebra", "label": "L3-L4 disc", "kind": "suggested", "rank": 1, "score": 0.83,
      "note": "look here first: disc reaches 3.9 mm behind the vertebral line", "flagged": true, "measurements": { "protrusion_mm": 3.9 } }
  ],
  "context": ["first_lumbar_vertebra", "…"],
  "reader": "spine-geometry-v1",
  "maskSource": "expert",
  "seconds": 4.2,
  "caveats": [""],
  "notice": "AI pre-read for the doctor to confirm. Not a diagnosis and not medical advice.",
  "source": "model"
}
```

- `context` is the same list the MRI intake returns for that region.
- `preRead` is separate from the report's `findings` of the MRI intake and is drawn in its own colour. `kind` is always `suggested`. Ids follow the manifest rule of the MRI intake.
- Lumbar spine: up to three disc levels, ranked. The reader ranks where to look first; it cannot say that nothing is wrong, so there is always a first level and never a clean result. `flagged` says the score also passed the reader's own threshold.
- Knee: the anterior cruciate ligament only, and only when the reader's score is in its `possible` or `likely` band; otherwise the list is empty. The model's other scores are not returned.
- `score` is a ranking, not a probability. `maskSource` is `expert` (the dataset's own outline) or `totalspineseg` (outlined by the segmenter).
- Errors: 404 `no_sample`, 503 `not_installed`, 504 `timeout`, 502 `reader_error`. The first read of a knee takes about ten seconds; answers are cached per sample.
- A scan the patient uploads is not read yet: the readers take whole volumes, and `POST /api/mri` takes slices.

## Transcript to the structures to point at (LLM, D-022)

`POST /api/live/prompt`. While the doctor speaks, the transcript so far goes in and the structures the 3D model should point at come out.

```json
{ "visitId": "", "transcript": "…the front cruciate ligament in your left knee is partly torn…", "region": "left-knee", "level": "adult" }
```

```json
{
  "region": "left-knee",
  "pack": "knee",
  "marks": [{ "id": "anterior_cruciate_ligament", "label": "Anterior cruciate ligament", "kind": "damaged", "note": "partly torn" }],
  "segments": [{ "text": "the front cruciate ligament in your left knee is partly torn", "ids": ["anterior_cruciate_ligament"] }],
  "facts": [{ "head": "", "body": "" }],
  "cause": { "chapter": "how-it-happened", "trigger": "turning", "text": "you planted your left foot to change direction and the knee gave out" },
  "context": ["femur", "tibia", "fibula", "patella"],
  "source": "gemini"
}
```

- `marks` are the structures to show; `kind` is `damaged` for the problem itself and `important` for a part worth pointing at. A structure the doctor calls healthy is never a mark. One mark per structure.
- Every `id`, in `marks`, `segments` and `context`, is an id from the manifest `pack` names, as in the MRI intake. The model is offered only those ids and the server drops anything else, so no structure name is ever made up. `label` is the manifest's label; for the lumbar spine it names the level (`L4-L5 disc`, `L4 vertebra`).
- `segments` are the sentences of the transcript that name a structure, in order, for the take-home report. `text` is the doctor's own words: a sentence that is not in the transcript is dropped. `ids` also lists structures the sentence calls healthy, so a segment can point at more than the marks.
- `facts` are zero to four plain-language points at the reading level, each restating something the doctor said.
- `cause` says that someone in the room told how the injury happened, which is the cue to play stage 0 (D-032); otherwise it is `null`. `text` is the sentence that told it, word for word: a sentence that is not in the transcript is dropped, so the movement never starts on a guess. `trigger` is `turning`, `landing` or `contact`, or `null` when it was told another way; pass it to `GET /api/treatments?pack=knee&chapter=how-it-happened&trigger=` for the sentences to show. Advice ("avoid twisting"), a symptom ("it gives way when you turn") and an unanswered "how did it happen?" are not a cause. The transcript goes in whole each time, so the same `cause` comes back on every later call: play it once per `text`. It can arrive before any structure is marked. Always `null` when `source` is `sample`.
- `context` lists the structures to keep visible, faded, around the marks: the same list the MRI intake returns for that region.
- `region` in the request is what the MRI intake returned: `left-knee`, `right-knee` or `lumbar-spine`; or `body` for the whole body. Without it the route reads it from the transcript's own words: knee words pick the knee (with no side named, `right-knee`, as in the MRI intake), lumbar words the lumbar spine, anything else the whole body.
- **The whole body (D-026).** `region: "body"`, `pack: "body"`: the marks can be any of the 2,126 structures of `/anatomy/body.manifest.json`, so a shoulder, a wrist or a kidney works like the knee. What differs from the two regions:
  - `context` is the bones around the marks (up to 30, nearest first), not a fixed list. There is no entry in `regions.json`: a viewer frames the marks themselves (their `bbox` in the manifest).
  - A group the doctor names ("the rotator cuff") comes back as its member structures. A joint or area named with no structure in it ("my shoulder") comes back as the bones that form it, `kind: "important"`, never `damaged`.
  - When no side is said, the right one is marked, as for the knee.
  - A structure the model does not have (tendons such as the Achilles, the knee's ligaments and menisci) is not marked at all. The knee pack is the only place with ligaments, menisci and cartilage.
  - With no marks the answer is `region: "body"` with empty lists: stay on the whole person.
- **A visit filed under one region.** When `region` is a knee or the lumbar spine and nothing said so far points into it, the same words are looked up on the whole body, and the answer comes back as `region: "body"` if that finds something. So the answer's `region` and `pack` can differ from the request's: read them from the answer. A transcript that is about the region stays in it, even if it also mentions another part of the body.
- `source` is `gemini`, or `sample` when no Gemini key is set: then the word rules of the MRI intake pick the structures and `facts` is empty; the whole body has no word rules, so there it marks nothing.
- Optional in the request: `language` (default `en`) for `note` and `facts`; `segments: [{ "t": 12.5, "text": "" }]`, the transcript as timed pieces (`t` in seconds from the start of the visit), which lets the summary say when each topic was spoken.
- The latest call for a `visitId` is what `/api/live/answer` and `/api/live/summary` read.
- Errors: 400 `bad_request`; 502 `llm_error`, 504 `timeout`, 503 `no_model` when Gemini fails. All as `{ "error": { "code": "", "message": "" } }`.

## Hear the doctor (Gemini, D-024)

`POST /api/live/transcribe`. The body is one spoken phrase as raw audio, not JSON: 16-bit mono PCM at 24 kHz, `Content-Type: audio/pcm`, at most 15 seconds. The answer is `{ "text": "the front cruciate ligament is partly torn." }`.

- The page cuts the microphone at pauses and sends the phrases in order; the texts joined are the transcript that goes to `/api/live/prompt`.
- `text` is empty when nobody speaks. Silence, a faint hum and steady noise never reach Gemini, and Gemini also says whether it heard speech: given silence or noise alone, it wrote words nobody said.
- Measured on 28 Nov with `gemini-3.8-flash`: a 6.8 s phrase comes back in 2.6 to 3.8 s.
- Errors: 413 `too_large`, 503 `no_key`, 502 `llm_error`, 504 `timeout` (15 s).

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
  "sections": [{ "from": 0, "to": 42, "title": "What the ACL is", "said": "", "partIds": ["anterior_cruciate_ligament"] }]
}
```

- Built only from that visit's transcript and marks; no sentence that the doctor did not say or imply. `from` / `to` are seconds into the visit, taken from the timed `segments` sent to `/api/live/prompt`; `null` when none were sent. `partIds` are manifest ids of the visit's pack.
- `have` / `next` / `watch` are short plain sentences for the three summary blocks; empty lists are fine.
- 404 `{ "error": { "code": "no_visit" } }` when no `/api/live/prompt` call exists for that visit, like `/api/live/answer`.

## Answer a patient's question (LLM)

`POST /api/live/answer`

```json
{ "visitId": "", "question": "Will it heal by itself?", "partId": "anterior_cruciate_ligament", "level": "adult", "language": "en" }
```

`partId` is the part the camera is on when the patient asks, or `null`.

```json
{
  "head": "",
  "body": "",
  "partId": "anterior_cruciate_ligament",
  "askDoctor": false,
  "sources": [{ "title": "", "url": "" }],
  "board": { "headline": "", "steps": [{ "text": "", "partIds": ["anterior_cruciate_ligament"] }] }
}
```

- `board` is optional: the same answer as an explainer the take-home page can draw step by step, the way a surgeon sketches it at the desk. 2 to 4 steps in the order what the part is, what happened, what it means, what is next, as far as the visit covers them; each `text` is one plain sentence, `partIds` are manifest ids of the visit's pack and may be empty. It is left out when `askDoctor` is true or the model gave fewer than two usable steps; the page then splits `head` and `body` itself. It holds nothing the visit does not, like the rest of the answer.
- The answer is grounded in this visit only: its transcript and marks. It never contradicts the doctor and is labelled as not medical advice.
- `partId` tells the frontend where to fly the camera; it is a manifest id of the visit's pack (the `pack` that `/api/live/prompt` returned), or `null`.
- `askDoctor: true` when the visit cannot settle it; the frontend then shows "Ask your doctor at the next visit" and logs it as still unclear.
- `sources` may be empty until Tavily has an owner (LANES.md section 6).
- A visit this server process has not seen through `/api/live/prompt` is answered from its saved take-home record (`POST /api/record`): its diagnosis and summary stand in for the transcript, with its region, marks and facts. Only when `GET /api/record` would hand the record out: `visitId: "sample"`, or a visit whose phone code passed. Otherwise 404 `no_visit`, the same answer as for a visit with no record, and no model call. A visit seen live in this process still wins over its record.
- The request's `partId` may be kebab-case (`anterior-cruciate-ligament`): it is matched with every `-` read as `_`. The answer's `partId` is always the manifest id.

## Treatment scripts (D-029)

What happens next, as steps the 3D stage can play: chapter 3 of the visit (D-028), and the sourced sentences for chapters 0 and 2. The steps are written by hand in `server/treatments/knee.json`; no model writes them.

`GET /api/treatments?pack=knee` lists what there is:

```json
{
  "pack": "knee",
  "review": { "status": "unreviewed", "note": "" },
  "mechanisms": ["focus", "show", "hide", "fade", "mark", "caption", "move", "add_tube", "add_pin", "flex", "compare"],
  "treatments": [{ "id": "acl-reconstruction", "kind": "surgical", "title": "", "summary": "", "variants": [{ "id": "hamstring", "label": "" }, { "id": "patellar-tendon", "label": "" }] }],
  "chapters": [{ "id": "why-it-gives-way", "title": "" }]
}
```

`GET /api/treatments?pack=knee&treatment=acl-reconstruction&variant=hamstring` returns one treatment as the stage plays it:

```json
{
  "id": "acl-reconstruction", "kind": "surgical", "title": "", "summary": "", "variant": "hamstring",
  "review": { "status": "unreviewed", "note": "" },
  "steps": [{
    "id": "pass-graft",
    "text": "The graft is pulled through the tunnel in the shin bone first and then up into the tunnel in the thigh bone.",
    "partIds": ["tibia", "femur"],
    "actions": [{ "do": "add_tube", "id": "graft", "along": "anterior_cruciate_ligament", "from": "tibial-tunnel", "to": "femoral-tunnel", "role": "graft" }],
    "claims": [{ "id": "selim", "publisher": "", "title": "", "year": 2022, "url": "", "quote": "" }],
    "varies": { "text": "", "claims": [] }
  }],
  "tradeoffs": [{ "id": "graft-choice", "text": "", "claims": [] }]
}
```

- Treatments today: `acl-reconstruction` (variants `hamstring`, `patellar-tendon`) and `acl-rehabilitation` (no variants). The doctor picks the treatment and the graft; the app never guesses one (D-028). Without `variant` the first one is played. An unknown treatment or variant is 404 `no_treatment`, an unknown pack 404 `no_pack`.
- `steps` are in the order of the operation and hold only the chosen variant's steps. `tradeoffs` are what the patient weighs, not steps to animate: what each graft costs, what the trials found, where the evidence is weak.
- `text` is one or two plain sentences and says only what its `claims` say. Each claim is a quote found on the page at `url`. Show the source next to the sentence, the way the doctor's sentences carry "from your visit".
- `varies`, where present, says that surgeons do this step differently, with its own source. Show it, so the animation does not read as the one way it is done.
- `partIds` and the ids inside `actions` (`partId`, `in`, `along`) are ids of `knee.manifest.json`. An action's own `id` (`graft`, `femoral-tunnel`) names a shape the stage draws; a later action refers to it with `from`, `to` or `at`.
- `actions[].do` is one of `mechanisms`. `focus`, `show`, `hide`, `fade`, `mark` and `caption` are what the stage does today; `mark` gains the kinds `donor` and `repaired`. `move` slides a structure aside. `add_tube` draws a graft along the structure named in `along`; `add_pin` draws a tunnel, a screw or a button (`role`) in the bone named in `in`. `flex` bends the knee in a `state` (`healthy`, `injury`); `compare` plays the same `motion` (`forward-slide`, `pivot-shift`) for two states `a` and `b` (`healthy`, `torn`, `partial`). A `group` is `muscle` (every muscle of the pack) or a key of the file's `groups` (`quadriceps`, `hamstrings`). A stage that does not have a mechanism yet skips that action and still shows the sentence.
- `review.status` is `unreviewed` until a clinician has read the file (Q-018). While it is, label the chapter as an unreviewed illustration, next to "Illustration, movement exaggerated".
- No sentence shows millimetres, degrees or percentages (D-028); the numbers stay inside the quotes.
- The chapters (`what-the-acl-does`, `how-it-happened`, `why-it-gives-way`) are in the same file in the same step shape. `how-it-happened` has one step per `trigger` (`turning`, `landing`, `contact`); steps with `appliesTo: "partial"` are for a partial tear only. `GET /api/treatments?pack=knee&chapter=how-it-happened&trigger=turning` returns `{ id, title, review, trigger, triggers, steps }` with the steps in the shape above: the step of the named trigger, then the steps that hold for every injury. Without `trigger` (the doctor said "not known") only those last ones come back, and `triggers` lists what can be asked for; no trigger is ever chosen for the caller (D-032). The other chapters take no `trigger`. An unknown chapter or trigger is 404 `no_chapter`.
- After any change to a quote or a source: `python3 tools/check_treatment_quotes.py` (free, needs the network). The gate checks the file's shape and ids offline in `server/test/treatments.test.mjs`.

## Ask out loud (voice assistant)

The patient holds one button on the stage, next to the body, and asks a question about their scan. The page records it, `POST /api/transcribe` turns it into text, `POST /api/assistant` answers, and `POST /api/speak` reads `speech` aloud.

`POST /api/assistant`

```json
{ "visitId": "", "question": "Will it heal by itself?", "partId": "anterior_cruciate_ligament", "diagnosis": "partial ACL tear", "level": "adult", "language": "en" }
```

`partId`, `diagnosis` and `level` are optional. `question` is at most 500 characters. `language` is `en` for now: Gradium hears and speaks only English, French, German, Spanish and Portuguese, so the Polish demo patient talks to the assistant in English (D-019).

```json
{
  "question": "Will it heal by itself?",
  "head": "",
  "body": "",
  "partId": "anterior_cruciate_ligament",
  "askDoctor": false,
  "sources": [{ "title": "", "url": "" }],
  "speech": ""
}
```

- The route asks `POST /api/live/answer` and `GET /api/sources?diagnosis=` at the same time and does not answer by itself. `head`, `body`, `partId` and `askDoctor` are the answer's own.
- `sources` holds two or three pages: the answer's sources first, then `/api/sources`, one per URL. Without a `diagnosis`, or when `/api/sources` fails, only the answer's sources are given. A fixture source keeps its `sample: true`, and the page shows it as a sample.
- `speech` is what gets read aloud: `head` and `body` cut at a sentence end to at most 400 characters (Gradium's free plan bills one credit a character and caps one reading at 1,500), plus "Please ask your doctor at your next visit." when `askDoctor` is true.
- The visit must have been through `POST /api/live/prompt` in the same server process first: `/api/live/answer` keeps visits in memory and answers 404 `no_visit` otherwise.
- Errors: `400 bad_request` for an empty or too long question; `502 no_answer` when `/api/live/answer` fails (also `no_visit` and `no_key`) or does not answer in 20 s.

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


## Take-home record (the patient's page after the visit)

`POST /api/record` when the doctor ends the visit. Everything the patient's page shows, in one record:

```json
{
  "visitId": "", "doctor": "Dr. Weber, orthopaedics", "patientName": "", "diagnosis": "",
  "region": "right-knee",
  "marks": [{ "id": "anterior_cruciate_ligament", "label": "Anterior cruciate ligament", "kind": "damaged", "note": "complete tear" }],
  "facts": [{ "head": "", "body": "" }],
  "summary": { "have": [""], "next": [""], "watch": [""], "sections": [{ "from": 0, "to": 35, "title": "", "said": "", "partIds": ["anterior_cruciate_ligament"] }] },
  "diagrams": [{ "title": "", "request": "", "svg": "<svg ...>" }],
  "sources": [{ "title": "", "url": "https://..." }],
  "cause": { "trigger": "turning", "text": "you planted your left foot to change direction and the knee gave out" }
}
```

- `summary` is the answer of `POST /api/live/summary`; `marks`, `region` and `facts` come from `POST /api/live/prompt` or `POST /api/mri`; `diagrams` are F13 drawings from `POST /api/diagram`.
- Ids are anatomy pack ids (`frontend/public/anatomy/*.manifest.json`). Answers `{ "saved": true }`; 400 `bad_request` without `visitId` or `diagnosis`.
- `cause` is optional: the latest non-null `cause` of `POST /api/live/prompt` for this visit, as `{ trigger, text }` (its `chapter` may be sent along and is not kept), so the take-home can replay how it happened (D-032). A `trigger` other than `turning`, `landing` or `contact` is stored as `null`; a `text` that is not a string, is empty or is longer than 1000 characters drops the whole cause (stored as `null`, still `saved: true`). On read, a record without it, and every record saved before the field existed, has `cause: null`. `happened` is added on read and never sent: the steps of `GET /api/treatments?pack=knee&chapter=how-it-happened&trigger=<cause.trigger>`, in the same shape and with their sources, so the patient page needs no second request and no words of its own. It is `[]` when there is no cause, and also when `region` is not `left-knee` or `right-knee`, because the chapter is about the ACL. The steps are `unreviewed` (Q-018), as in "Treatment scripts".

`GET /api/record?visitId=` returns the record, but only after `POST /api/verify/check` passed for that visit: before that, 403 `locked`. 404 `no_record` until the doctor saved one. `visitId=sample` opens a demo knee visit without a code. The record comes back with `cause` and `happened` added:

```json
{
  "visitId": "", "region": "right-knee", "diagnosis": "", "…": "the fields above",
  "cause": { "trigger": "turning", "text": "you planted your left foot to change direction and the knee gave out" },
  "happened": [
    { "id": "trigger-turning", "trigger": "turning", "text": "", "partIds": ["anterior_cruciate_ligament"], "actions": [], "claims": [{ "id": "orthoinfo-acl", "publisher": "", "title": "", "url": "", "quote": "" }] },
    { "id": "injury-movement", "text": "", "partIds": [], "actions": [], "claims": [] }
  ]
}
```

The page: `/patient/?visit=<visitId>` (`web/src/patient/`). Names of structures in the summary are links; a click lights the structure up on the 3D body (the atlas viewer, embedded with `?embed=1&parent=<origin>`, driven by `postMessage({ type: "body-focus", region, marks, focus })`) and on the F13 drawing.

## Atlas embed

Load `/atlas/?embed=1` in an iframe. When running the atlas dev server on a different localhost port, pass the URL-encoded parent origin as `parent`. Send messages to the iframe’s exact origin.

- `{ type: "body-focus", region, marks: [{ id, kind }], focus? }` shows the region. `kind` accepts `damaged`, `noted`, and `suggested`. Suggested marks appear faintly.
- `{ type: "body-tap", region, id }` comes from the iframe when someone taps a mesh. `region` is `null` for the whole body. Check the event’s origin and iframe window before using it.
- `{ type: "body-label", id, text }` pins one plain-text sentence to a visible part. Send it after `body-focus` when showing a region. An empty `text` clears the pin.
