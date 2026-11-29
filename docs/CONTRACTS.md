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
{ "visitId": "", "doctorToken": "" }
```

## Phone code (Vonage)

`POST /api/verify/start` with `{ "visitId": "" }` sends the code and returns `{ "sent": true }`.

`POST /api/verify/check` with `{ "visitId": "", "code": "123456" }` returns `{ "ok": true, "visit": {} }` or `{ "ok": false }`.

The visit is never returned before the code is checked.

## What the patient explored (ClickHouse)

`POST /api/events` with `{ "visitId": "", "type": "tap", "detail": "anterior_cruciate_ligament" }`.

`type` is one of `open`, `tap`, `why`, `simpler`, `next`, `listen`, `back`.

`POST /api/events` answers `202 { "ok": true }` at once and writes in the background, so a sleeping ClickHouse never holds up the patient.

Stage take-homes send an `open` when the verified patient loads the saved visit and a `tap` when they select a known anatomy part. Both require the verified browser session and `STAGE_TAKEHOME_2FA=1`. The fixed-code stage never sends events. The standalone patient route keeps its existing event types and the explicit `sample` fixture.

`GET /api/events?visitId=` requires the matching doctor's bearer token and returns up to 200 recent events in time order as `[{ "type": "", "detail": "", "at": "2026-11-28T16:06:34.710Z" }]`. For a new stage visit, the original browser derives an activity-only token from the server-issued write token, bound to the visit ID. The doctor can revisit the activity link in that browser. The patient code and verified patient session do not grant read access.

Analytics event details hold only recognised anatomy IDs or fixed reading levels. Question text is dropped on write and filtered when reading older rows.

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
      "note": "most likely herniated: disc reaches 3.9 mm behind the vertebral line", "flagged": true, "measurements": { "protrusion_mm": 3.9 } }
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

`POST /api/mri/upload?name=scan.mha`, with the file itself as the body, reads a scan someone sends in. The file name's ending picks the reader: `.mha`, `.nii`, `.nii.gz` for a lumbar spine, `.npy`, `.pck` for a knee. It answers like `POST /api/mri/read`, without `sample`, plus `name` and `images` (up to six PNG data URLs of the middle slices, to show what was sent).

- A sent-in knee is filed as `left-knee`: the file does not say which knee it is, and the visit it opens on the stage is the left knee's. The reader still orients the slices as a right knee (`--side right`), as before.
- A sent-in spine scan that is byte for byte one of the demo scans uses the outline that came with it (`maskSource: "expert"`) and answers in about a second. Any other spine scan is outlined by the segmenter first (`"totalspineseg"`), which takes minutes and needs `mri/spine/setup.sh --segmenter`.
- Before an answer is given, Gemini is shown the pictures and asked which part of the body they show. A clear other part (a shoulder, a brain) is refused with 422 `other_part` and a sentence saying so; `not-sure`, no Gemini key or a failed call lets the reading go ahead. The demo scans skip the check.
- No login, so each address has a budget per ten minutes: 30 calls of `POST /api/mri`, 30 uploads, 60 of `POST /api/mri/read`; past it the answer is 429 `too_many_scans`. Two uploads are read at once; a third gets 429 `busy` (Aikido AI pentest 64455773).
- Errors as above, and 415 `unsupported` for another kind of file, 413 over 150 MB. The file is deleted when the answer is sent. DICOM is not read.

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
  "treatment": { "kind": "surgery", "graft": "hamstring", "text": "we will build you a new ligament from a hamstring tendon" },
  "topic": "treatment",
  "context": ["femur", "tibia", "fibula", "patella"],
  "elsewhere": [],
  "source": "gemini"
}
```

- `marks` are the structures to show; `kind` is `damaged` for the problem itself and `important` for a part worth pointing at. A structure the doctor calls healthy is never a mark. One mark per structure.
- Every `id`, in `marks`, `segments` and `context`, is an id from the manifest `pack` names, as in the MRI intake. The model is offered only those ids and the server drops anything else, so no structure name is ever made up. `label` is the manifest's label; for the lumbar spine it names the level (`L4-L5 disc`, `L4 vertebra`).
- `segments` are the sentences of the transcript that name a structure, in order, for the take-home report. `text` is the doctor's own words: a sentence that is not in the transcript is dropped. `ids` also lists structures the sentence calls healthy, so a segment can point at more than the marks.
- `facts` are zero to four plain-language points at the reading level, each restating something the doctor said.
- `cause` says that someone in the room told how the injury happened, which is the cue to play stage 0 (D-032); otherwise it is `null`. `text` is the sentence that told it, word for word: a sentence that is not in the transcript is dropped, so the movement never starts on a guess. `trigger` is `turning`, `landing` or `contact`, or `null` when it was told another way; pass it to `GET /api/treatments?pack=knee&chapter=how-it-happened&trigger=` for the sentences to show. Advice ("avoid twisting"), a symptom ("it gives way when you turn") and an unanswered "how did it happen?" are not a cause. The transcript goes in whole each time, so the same `cause` comes back on every later call: play it once per `text`. It can arrive before any structure is marked. Always `null` when `source` is `sample`.
- `treatment` says that the doctor has turned to what will be done about the problem, which is the cue to open the treatment part of the live visit by voice; otherwise it is `null`. `text` is the latest sentence that tells it, word for word: a sentence that is not in the transcript is dropped, so a treatment never opens on a guess (D-028). `kind` is `surgery`, `rehabilitation` or `other`; `graft` is `hamstring` or `patellar-tendon` when the doctor named that tendon, else `null`. Surgery named to rule it out, a question about past operations and a remark about treatments in general are not a treatment. Like `cause`, it comes back on every later call: act on a `text` once. Without a Gemini key it is always `null`.
- `topic` is what the last sentence of the transcript is about: `problem` (what is injured, how it happened, what no longer works), `treatment` (what will be done, any step of it) or `null` for anything else. The live visit follows it between its two parts: back to the problem when the doctor returns to it by voice. It is the model's reading of one sentence, with no quote to prove it, so it only ever moves between the two parts and never shows anything of its own. Without a Gemini key it is always `null`.
- `context` lists the structures to keep visible, faded, around the marks: the same list the MRI intake returns for that region.
- `region` in the request is what the MRI intake returned: `left-knee`, `right-knee` or `lumbar-spine`; or `body` for the whole body. Without it the route reads it from the transcript's own words: knee words pick the knee (with no side named, `right-knee`, as in the MRI intake), lumbar words the lumbar spine, anything else the whole body.
- **The whole body (D-026).** `region: "body"`, `pack: "body"`: the marks can be any of the 2,126 structures of `/anatomy/body.manifest.json`, so a shoulder, a wrist or a kidney works like the knee. What differs from the two regions:
  - `context` is the bones around the marks (up to 30, nearest first), not a fixed list. There is no entry in `regions.json`: a viewer frames the marks themselves (their `bbox` in the manifest).
  - A group the doctor names ("the rotator cuff") comes back as its member structures. A joint or area named with no structure in it ("my shoulder") comes back as the bones that form it, `kind: "important"`, never `damaged`.
  - When no side is said, the right one is marked, as for the knee.
  - A structure the model does not have (tendons such as the Achilles, the knee's ligaments and menisci) is not marked at all. The knee pack is the only place with ligaments, menisci and cartilage.
  - With no marks the answer is `region: "body"` with empty lists: stay on the whole person.
- **A visit filed under one region stays in it (D-038).** When `region` in the request is a knee or the lumbar spine, the answer's `region` and `pack` are always that region's: the view never leaves the injury the scan found, whatever else the doctor mentions. While nothing said so far points into the region, the same words are looked up on the whole body, and what that finds comes back apart, in `elsewhere`: up to 6 marks `{ id, label, kind, note }` with ids and labels of `/anatomy/body.manifest.json`, by the whole-body rules above. They are for the take-home, not for the live view: do not fly to them. Once the transcript is about the region the whole body is not asked again, and `elsewhere` keeps what was found earlier in the same visit (the same `visitId` and a transcript that starts the same way). So a part of the body mentioned only after the region is being discussed is not in the list. `elsewhere` is `[]` when `region` is `body` or left out (those marks are the answer itself), and when `source` is `sample`.
- `source` is `gemini`, or `sample` when no Gemini key is set: then the word rules of the MRI intake pick the structures and `facts` is empty; the whole body has no word rules, so there it marks nothing.
- Optional in the request: `language` (default `en`) for `note` and `facts`; `segments: [{ "t": 12.5, "text": "" }]`, the transcript as timed pieces (`t` in seconds from the start of the visit), which lets the summary say when each topic was spoken.
- The latest call for a `visitId` is what `/api/live/answer` and `/api/live/summary` read.
- Errors: 400 `bad_request`; 502 `llm_error`, 504 `timeout`, 503 `no_model` when Gemini fails. All as `{ "error": { "code": "", "message": "" } }`.

## Hear the doctor (Gemini, D-024)

`POST /api/live/transcribe`. The body is one spoken phrase as raw audio, not JSON: 16-bit mono PCM at 24 kHz, `Content-Type: audio/pcm`, at most 15 seconds. The answer is `{ "text": "the front cruciate ligament is partly torn." }`.

- The page cuts the microphone at pauses and sends the phrases in order; the texts joined are the transcript that goes to `/api/live/prompt`.
- `text` is empty when nobody speaks. Silence, a faint hum and steady noise never reach Gemini, and Gemini also says whether it heard speech: given silence or noise alone, it wrote words nobody said.
- Runs on `gemini-3.5-flash-lite` unless `LIVE_TRANSCRIBE_MODEL` names another model. Measured on 28 Nov on sample audio (synthetic voices): a phrase of 1.3 to 11.6 s comes back in about 1 s, where `gemini-3.8-flash` took 2.6 s at the median. Not yet tried on a real voice.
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
  "sections": [{ "from": 0, "to": 42, "title": "What the ACL is", "said": "", "partIds": ["anterior_cruciate_ligament"], "citations": [{ "phrase": "anterior cruciate ligament", "sourceIndex": 0 }] }],
  "elsewhere": [{ "id": "right_scapula", "label": "Right scapula", "kind": "important", "note": "" }],
  "sources": [{ "title": "", "url": "https://...", "publisher": "AAOS OrthoInfo" }]
}
```

- Grounded in that visit's transcript and marks; never contradicts the doctor (R3). `have` / `next` / `watch` restate only what the visit says or clearly implies. `from` / `to` are seconds into the visit, taken from the timed `segments` sent to `/api/live/prompt`; `null` when none were sent. `partIds` are manifest ids of the visit's pack.
- `sources` (D-023): up to 5 verified `https` patient pages returned by Tavily Search for the visit's primary finding/region, filtered to the exact host and path allowlist of `GET /api/sources` (`server/routes/sources.mjs`, one per site). `[]` when `TAVILY_API_KEY` is unset, Tavily fails/times out, or no allowlisted page matched; Tavily errors never fail the summary route.
- `sections[].citations` is optional (omitted when none): `[{ phrase, sourceIndex }]` linking a phrase that appears in `section.said` to `sources[sourceIndex]`. The server drops any citation whose `sourceIndex` is out of range or whose `phrase` does not appear in `section.said`, so no URL or citation is ever invented. When `sources` are available, `sections[].said` may include concise plain-language background backed by those pages without contradicting the doctor.
- `have` / `next` / `watch` are short plain sentences for the three summary blocks; empty lists are fine.
- `elsewhere` is the list of the same name from the visit's latest `/api/live/prompt` call (D-038): parts of the body outside the visit's region that were mentioned, for an "also mentioned in your visit" line on the take-home. Body pack ids, not the visit's pack; `[]` when there are none. The model is told they are not the patient's problem, so they stay out of `have`, `next` and `watch`.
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
  "sources": [{ "title": "", "url": "https://...", "publisher": "AAOS OrthoInfo" }],
  "citations": [{ "phrase": "anterior cruciate ligament", "sourceIndex": 0 }],
  "board": { "headline": "", "steps": [{ "text": "", "partIds": ["anterior_cruciate_ligament"], "citations": [{ "phrase": "anterior cruciate ligament", "sourceIndex": 0 }] }] }
}
```

- `board` is optional: the same answer as an explainer the take-home page can draw step by step, the way a surgeon sketches it at the desk. 2 to 4 steps in the order what the part is, what happened, what it means, what is next, as far as the visit and trusted sources cover them; each `text` is one plain sentence, `partIds` are manifest ids of the visit's pack and may be empty, and `citations` is optional (`[{ phrase, sourceIndex }]`, omitted when none). `board` is left out when `askDoctor` is true or the model gave fewer than two usable steps; the page then splits `head` and `body` itself.
- The visit's transcript, marks and facts are primary truth and are never contradicted (R3). When Tavily returns allowlisted medical pages for the visit's finding and question, Gemini may use them to explain general medical background and cite them inline; personal clinical decisions not covered by the visit still set `askDoctor: true`.
- `partId` tells the frontend where to fly the camera; it is a manifest id of the visit's pack (the `pack` that `/api/live/prompt` returned), or `null`.
- `askDoctor: true` when the visit cannot settle it; the frontend then shows "Ask your doctor at the next visit" and logs it as still unclear.
- `sources` (D-023): up to 5 verified `https` patient pages from Tavily Search filtered by the same host and path allowlist as `GET /api/sources` (`server/routes/sources.mjs`, one per site), cached in memory per normalized query. `[]` without `TAVILY_API_KEY` or when Tavily fails/times out; Tavily errors never fail the answer route.
- `citations` (top-level, matched against `body`) and `board.steps[].citations` (matched against `step.text`) are optional arrays of `{ phrase, sourceIndex }` omitted when empty. The server verifies every `phrase` appears in its text and `0 <= sourceIndex < sources.length`.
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

- A second pack, `pack=spine` (`server/treatments/spine.json`), holds two entries with ids of `body.manifest.json` and no chapters. `lumbar-exercise`: the two sourced steps of the lumbar demo on activity and exercise. `lumbar-microdiscectomy`: the removal of the disc fragment (`move`, `motion: "remove"`) and the same schematic bend as before it (`flex`, `motion: "bend"`); its sentences describe what is drawn and say nothing about what the operation does to pain or movement, because no quote here carries that. Neither is a default: an entry is played only when the clinician names it or the explicit button is pressed (D-028).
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


## The stage's take-home by address

The stage's own take-home opens on any device from the patient's address `/?visit=<visitId>` (`server/routes/takehome.mjs`, `web/src/stage/takeHome.ts`). The stage names its visits `stage-<uuid>`; nothing else is accepted.

`POST /api/takehome` accepts `{ visitId, saveKey, phone, takeHome }` for a live visit, or `{ visitId, saveKey, sample: true, takeHome }` for the built-in sample from **Try the demo instead** (D-039). The stage uses the sample handover only with its sample scan and no custom transcript. `saveKey` is a separate random UUID retained by the doctor tab. The first save of a visit also makes the server issue a write token: the response is then `{ accessPin, writeToken }`, the token is handed out this once and the server keeps only its hash. Every later save of the same visit must carry both, `{ ..., saveKey, writeToken }`, and answers `{ accessPin }`; without the token it is refused with 403 `locked`. The visit PIN, the SMS code and an unlocked patient session never write. Its phone, PIN and access mode stay fixed. The PIN is shown to the doctor. The phone and PIN stay out of the shared link. Requests have a 512 kB limit. The server keeps up to 500 take-homes for 30 days, with the oldest removed first. `TAKEHOME_MAX_ENTRIES`, `TAKEHOME_MAX_BYTES`, `TAKEHOME_MAX_AGE_DAYS` and `TAKEHOME_DIR` set the storage limits and location.

Set `STAGE_TAKEHOME_2FA=1` to enable live handovers and disable shared sample links. By default the stage shares only sample visits, which open with the fixed demo PIN and skip SMS. The patient submits `{ visitId, accessPin }` to `POST /api/verify/start`. In a live handover Vonage sends an SMS and `POST /api/verify/check` checks its code in the same browser. Either successful path grants a one-hour browser session. Wrong PINs and wrong SMS codes are counted per visit (five) and also per client address over all visits: after `VERIFY_IP_MAX_WRONG` wrong tries (default 15) within `VERIFY_IP_WINDOW_MINUTES` (default 10) both routes answer 429 `address_locked` for `VERIFY_IP_LOCK_MINUTES` (default 15), a right PIN or code included. The address is the connection's own; behind a reverse proxy set `TRUST_PROXY=1` so the first `X-Forwarded-For` address is used instead. `POST /api/takehome/open` with `{ visitId }` returns `{ takeHome }` only in that session. Completed visit requests to the transcript, summary and answer routes use the same session. The stage keeps its take-home under `data/takehome/` and can restart verification after a process restart. Earlier stage links that used the shared code need a new handover (the original patient page and the prototype still use their own phone-code routes).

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
  "cause": { "trigger": "turning", "text": "you planted your left foot to change direction and the knee gave out" },
  "discussedTreatments": [{ "treatment": "acl-rehabilitation" }, { "treatment": "acl-reconstruction", "variant": "hamstring" }]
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

`discussedTreatments` lists the options the doctor explicitly discussed, in visit order (D-028). An omitted list or an older record reads back as `[]`. Omit the variant if the doctor did not name one. The server saves each treatment and variant pair once. It validates the entire list against the visit region's catalogue before saving. An unknown treatment or variant returns 400 and preserves any previous record.

After unlock, `discussedTreatments` contains the corresponding catalogue scripts in order. Each uses the response shape of `GET /api/treatments?pack=…&treatment=…`, including `id`, `variant`, `steps`, `tradeoffs`, `claims` on each step, and `review` (D-029). For an unnamed graft, `variant` is null and only common steps and trade-offs are returned. A treatment removed from the catalogue is omitted on read. The knee regions use the `knee` catalogue. The `lumbar-spine` region uses the `spine` catalogue when available.

## Atlas embed

Load `/atlas/?embed=1` in an iframe. When running the atlas dev server on a different localhost port, pass the URL-encoded parent origin as `parent`. Send messages to the iframe’s exact origin.

- `{ type: "body-focus", region, marks: [{ id, kind }], focus? }` shows the region. `kind` accepts `damaged`, `noted`, and `suggested`. Suggested marks appear faintly.
- `{ type: "body-tap", region, id }` comes from the iframe when someone taps a mesh. `region` is `null` for the whole body. Check the event’s origin and iframe window before using it.
- `{ type: "body-label", id, text }` pins one plain-text sentence to a visible part. Send it after `body-focus` when showing a region. An empty `text` clears the pin.
