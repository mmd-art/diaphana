# Frontend

<!--
Status: current - changes when a phase, the look or the flow changes
Owner: frontend lane (Philipp). Decided with Philipp on 2026-11-28.
-->

The whole frontend in one place: the idea, the one stage and its phases, the look in detail, every reference, the 3D plan, the build steps, and the brief for firstmate (section 11).

## The flow and the rules now (D-031, D-033 to D-037)

Decided by Philipp on 2026-11-28 (evening). This is the current word; where a section below says something else, this wins.

**Flow**

| # | Screen | What is there |
|---|---|---|
| 1 | Menu | The solid body; drop an MRI anywhere, or open one of the last runs (`Knee`, `Lower back`). A dropped scan loads here for as long as the read runs: the body dissolves into its cloud of points and builds up again, its outline and the camera as they are; a thin band of its points shows a little stronger as a sweep goes up and down through it, and so do the points where the scan is of (the knee for `.npy`/`.pck`, the lumbar spine otherwise). Nothing else is drawn in the scene: no plane, no pictures of the scan (captain, 2026-11-29). In the middle under the body stands `Reading your scan`, and under it a quiet feed of what the read is doing, the newest line on top, older ones fading out below: the upload route's own steps in its order (`Sending the scan`, `Rendering the slices`, `Checking it shows a knee`, `Checking the anterior cruciate ligament`; for a spine `Checking it shows the lower back`, `Measuring the lumbar discs`, `Ranking the discs`), by time because the route does not tell them, the last one standing until the answer is back; then `Matching to the 3D body` and `Opening the visit`. No line names a count; then a knee goes to the profile and a lumbar scan to the spine visit. A failed read says `Couldn't read this scan` on that line with `Try again` and `Back`; a full server says `Too many scans right now, try again in a minute`. Reduced motion: the message and the newest line, standing still. A last run goes straight to the profile (captain, 2026-11-29) |
| 2 | Profile | Side panels tilted towards the body (D-035): Patient (name, age, sport) and Problems (two short rows) on the left, the MRI card on the right. What the visit is about stands in the title only. The body is see-through with the knee solid. For a dropped scan the profile opens with the read already done: its slices, one row per structure the reader returned (name, its verdict, its score), and what it flagged lit on the body; no line under the rows says who read it (captain, 2026-11-29, D-031). A last run's report is there at once |
| 3 | Live visit (D-033) | No 2D step (D-030). The microphone and the live transcription start by themselves; what is said is quiet text under the voice line. `Show the problem` plays the problem animation, then `Replay` or `Next: treatment`. The treatment animation plays (tunnels, graft, screw, button, from the treatment script, D-029), then `Replay` or `Finish visit`. The model picks among the ready animations from what the doctor says, as they say it |
| 4 | Visit code | The code the doctor hands to the patient |
| 5 | Take-home (D-034) | One screen. Left: the knee inside the see-through person, animating. Right: a tilted, pen-drawn slide deck that replays the visit, the problem then the treatment, as one presentation counting its own slides (ten at most); a question asked is a presentation of its own and turns the page; `All slides` overview. An ask box makes new slides from the visit's own data |

**Polish of the live visit (D-040)** (Philipp, 2026-11-29; this wins over row 3 above and the "Not there" list where they differ):

- **One knee.** The same model, colours and see-through level in every step, from the profile to the take-home. Today the see-through leg and the bare knee alternate between steps; that stops. Proposed look, to confirm on screen: the detailed knee (white bones, coloured ligaments, the torn one red) inside the faint outline of the leg.
- **One way in.** From the whole body the camera flies to the knee and the leg fades to its outline, in one move.
- **Movement you can see.** For a leg movement the camera stands far enough back to show thigh and shin, and the angle does not switch while it moves.
- **One slider.** It moves through the steps of the part, forwards and backwards. No `Next step`, no `Replay`. The doctor's words still move it on.
- **Treatment at once.** The treatment plays as soon as the treatment part opens.
- **The doctor's panel**, on the right: pull the knee apart, hide or show groups of structures, while the animation is paused or playing.
- **Buttons:** one solid button per part, `Next: treatment` and then `Finish visit`.
- Open: pulling the knee apart as a step of the walk itself, or only in the panel. For now only in the panel.
- Until this is done, no other case is merged (the spine voice flow waits on its branch).

**Not there** (each was there once): the 2D drawing step; Listen, Play and timer buttons; the card of layer switches; the pull-apart slider; the treatment panel; in the take-home the dashboard, the tabs, the transcript page and the chat.

**Rules for every screen** (D-035): Lilac air; one glass card style; side panels tilted towards the middle; sentence case; one solid button per step; no disclaimer, hint, sample or warning text (D-031); the external genitals are left out of the body.

**Branches** (D-036): `philipp_ui` is the source of truth for the UI. A merge into `main` keeps the UI of `philipp_ui` and takes only the backend from `main`.

**How far it is built** (on `philipp_ui`, 2026-11-28 late evening, read from the code, not all seen on screen): 1 and 2 are built. 3: the three buttons and the two parts are there; the old buttons, the switches card and the slider are gone. 4 is built. 5: a deck beside the knee and an ask box are there; `All slides`, the ten-slide limit and the replay of the recorded visit in the deck are not. The visit is recorded with its moments (`web/src/stage/recording.ts`); playing it back is not wired into the stage yet.

## The library of explanations (D-037)

Decided by Philipp on 2026-11-28 (late evening). Problems and treatments are not pages or cases to pick: they are entries in one library, and every entry plays on the same stage with the same controls.

| Part of an entry | What it is |
|---|---|
| `region` | The region of the body it explains, as the patient's case names it (`knee`) |
| `words`, `parts` | What points to it: words in the doctor's talk, and structures whose finding names it |
| `owner` | The lane that keeps its animations |
| `problem` | A player that hands back the problem's steps (a D-029 script) and how each is shown |
| `treatment` | The same for the treatment the doctor named, or the entry's own |

How the live visit uses it: the whole see-through person while the doctor greets; the camera moves in when the talk reaches the region; the entry is the one the patient's findings and the doctor's words point to most (a finding counts twice). `Show the problem` walks its problem through, a step at a time: a step moves on when the doctor's words meet the next one, or on a quiet `Next step`. `Next: treatment` does the same for the treatment. A step is shown in the stage's knee (the camera on its parts, its shapes drawn in, its movement played) or in the knee drag, with a slider and play under it to move slowly through the pull. Click a part to make it current or hide it; `Show all` brings back what is hidden.

| # | Entry | Problem | Treatment | Owner |
|---|---|---|---|---|
| 1 | ACL tear (built) | Vitor's chapters: what the ACL does, how it happened, why the knee gives way; the knee drag torn | Reconstruction only for now: tunnels, graft, screw, button; the knee drag held | Vitor (scripts), Philipp (stage) |
| 2 | Tibial shaft fracture (planned) | | Intramedullary nail and locking screws | Artem |
| 3 | Spine (planned) | | | Amina, Vitor |

To add an entry: write it in `web/src/stage/library.ts` with its region, words, parts and two players; the players may use the treatment scripts' format (`server/treatments/`, D-029). The take-home replaying an entry the same way is not built yet.

## Live flow now (D-030)

Decided by Philipp on 2026-11-28. This overrides sections 3.2, 3.2a (the 2D geometry), 3.2b and 3.2c below where they differ. One 3D knee stays on screen; there is no 2D drawing step.

The doctor does three things: **click** (what the talk is about), **talk** (the sentence is pinned to that part, D-025), **drag** (show what happens).

| # | Step | Doctor does | Patient sees |
|---|---|---|---|
| 0 | How it happened (D-032, required) | Says out loud how it happened, or the patient does. The transcript picks the trigger (turning, landing, contact); there is no picker and no button | The knee plays the injury movement and the ACL ends marked torn; the sentence for that trigger is pinned to the ACL |
| 1 | The problem | Opens the visit: patient data, the MRI and its AI pre-read (D-027) | Their data and scan beside a healthy 3D knee |
| 2 | What is broken | Clicks the ACL and says what is wrong | The ACL turns red with the tear; the sentence is pinned to it |
| 3 | What no longer works | Drags the shin: Healthy, then Torn | Healthy: the ligament pulls tight, the shin stops. Torn: the shin slides forward and twists |
| 4 | The fix | Picks the treatment (D-029); drags again | The new ligament with its fixation; the shin holds again |
| 5 | Home | Presses Next | The same knee to explore: tap a part for the doctor's sentences in their language, replay the drags, ask more, see the whole visit |

- Built: the drag (`web/src/body3d/kneeDrag/`, prototype branch `philipp_knee_drag`, carried to main by the 3D lane) and the treatment steps (branch `treatment-stage`, D-029).
- Rules: no numbers; hand-written motion, never "AI-simulated" (D-028). No label on screen says it is an illustration (D-031): the docs and whoever presents say so.
- Dropped: the 2D marking stage, pen strokes, the `Show in 3D` handoff. The F13 drawing may stay as a take-home extra.
- Open: an orthopaedist checks the three drags and the treatment steps (Q-018).

### Two parts: Problem, then Treatment (Philipp, 2026-11-28)
The live visit is split into two clearly separate parts on the same stage, built on Vitor's branch `treatment-stage` (the treatment panel and the tunnels, graft, screw and button in the 3D knee), with the 2D step removed.

- **Part 1, the problem.** Starts by itself when the live visit starts: the microphone and the live transcript run in real time, and the doctor only talks, clicks and drags. It covers steps 1 to 3 above (the problem, what is broken, what no longer works). Nothing about treatment is on screen yet.
- **One button: `Next: treatment`.** The only thing the doctor presses. No other step buttons. The visit also follows the doctor's own words between the two parts: it opens the treatment when they turn to the operation and comes back to the problem when they return to it (the `topic` and `treatment` of `POST /api/live/prompt`, docs/CONTRACTS.md; Vitor, 2026-11-29). Coming back, by voice or by `Back to the problem`, shows the problem again from its first step. A small mic in the doctor's panel, with nothing written beside it, turns this following off for a presenter who wants only the buttons and the slider to move the stage (captain, 2026-11-29). The voice line across the foot is there only while the microphone listens and this mic is on; otherwise it fades out and keeps its room. The sentence under it is words only: a source is never a link inside it, sources stand in the take-home's `Sources` row (captain, 2026-11-29).
- **Part 2, the treatment.** The stage changes visibly (its own heading and treatment panel): the doctor picks the treatment, the steps play in the 3D knee as they talk, and the same drag shows the knee holding again. Then `Finish visit` leads to the take-home.
- Removed from the flow: `MarkPhase`, `SketchBoard` and the `Mark the drawing` phase, with their buttons (`Show in 3D`, `Stay in 2D`, `Clear drawing`, `Back to drawing`).

## Redirect (2026-11-28, Philipp): what is built now

This section overrides the rest of the file where the two differ (D-021). The walkthrough and sections 3, 6.3-6.6, 7a and 8 below describe the earlier plan and are kept for reference until they are rewritten.

1. **Open Innovation track (D-021).** No live F13 call on the stage. The 3D comes from the atlas models in `frontend/public/anatomy`: the whole body (BodyParts3D) and the detailed knee (SPL Knee Atlas, 48 named structures with ligaments, menisci and cartilage). Every name on screen comes from their manifests.
2. **Flow, one stage, one URL:** menu (drop an MRI and it loads, or a last run) → **Profile** (the read in its MRI card) → **Live visit** (how it happened, the problem, the treatment; D-030, D-032) → **Open your visit** (the visit code) → **Take-home** (one screen, D-034).
   - **Home (the menu):** the first screen is the wordmark, one line on the left (the README's "Doctors explain once. Patients see through."), the body in the middle in its own light (a glow behind it, a beam from above, rings on the floor: all drawn in the field from the palette tokens, the 3D canvas untouched) and the `New visit` menu on the right. No other words (decided by Philipp). While the `Case` row is focused a ring marks the case's region on the body (the left knee). On home the body turns but does not zoom, and its column is sized from the stage's height, so it never runs under the line or the menu (decided by Philipp; on the other phases it zooms as before). On load the two sentences arrive one after the other and the menu last; coming back from a visit they are simply there. Styles in `web/src/stage/Home.module.css`.
   - **Body:** particles assemble, then hand over to the solid atlas body and stay as a faint shimmer on its outline and a drifting dust in the field. The overview is calm: the skeleton inside the particle silhouette, facing front with a slight sway, no organs (the other systems can be switched on in the report). The body is on every phase and can always be turned (drag), zoomed (scroll or pinch), hovered and tapped for a structure's name.
   - **Profile:** the patient's intake data for the visit only: name, age, presenting problems, basic facts, the reason for the visit. No "understood" scores, question counts or progress bars. All of it is sample data, marked in the data and the code and not on screen (D-031). Under the problems, the patient's MRI: a sample left-knee scan (CC BY 4.0, README) as a small slice viewer, scrubbed by hover, drag, arrow keys or the thumbnails. `I have my MRI report` sends its slices and sample report to `POST /api/mri`; the knee opens with what the report names in red (the ACL). Without a Gemini key, or without the server, the report's own words are read and nothing on the card says so (D-031).
   - **Live visit:** starting it flies the camera to the case's region at once (the left knee) and the knee pack takes the body's place. The doctor talks (microphone, or the sample visit as fallback); the transcript runs as a chat at the bottom left. What the doctor calls torn or damaged turns red; with something marked, only the marked structures and the bones around them stay on screen, the camera frames the mark, and its label stands beside it on a thin line. The doctor can also mark by hand: `Mark damaged` (red) or `Mark important` (yellow), then a tap on a structure; `Clear` takes the marks away. Transcript marks and hand marks are one list and both go into the report. Groups of the knee (bone, ligament, muscle...) can be shown and hidden.
   - **Open your visit** (captain, 2026-11-28; the idea of the patient page `web/src/patient/`): `Finish visit` ends the visit and the doctor's side shows the visit's six-digit code on a glass sheet beside the whole body (`Hand over to <name>`). The sheet then becomes the patient's: `Open your visit`, a box for the code and `Open`. A wrong code says so in one quiet line and opens nothing. The demo uses the fixed code 123456, already in the box and labelled `Sample code`: the stage has no phone number to text a real one to (`POST /api/verify/start` needs one, CONTRACTS.md "Phone code"). The check is one function (`codeOpens`, `web/src/stage/visit.ts`).
   - **Take-home** (captain, 2026-11-28; D-034): one screen, `web/src/stage/ReportPhase.tsx`. On the left the knee, its joint clear (bones, cartilage, menisci, ligaments), inside the see-through person: zoomed out, the whole body is there with the knee in it, as in the live visit (captain, 2026-11-28). On the right one deck of slides turned towards the knee by the shared HUD tilt (`--hud-tilt`, `styles/hud.css`), under it one ask box, at the foot three one-line boxes. No tabs, no second page, no transcript, no chat, and no helper, source or sample line anywhere (D-031).
     - **The deck is the visit again:** first the problem (the visit's first three topics: the summary's restatement, or the doctor's own sentences when there is no summary), then the treatment (the steps of the treatment script from `GET /api/treatments`, D-029: the first, which says why, and the ones that put something into the knee), then whatever was asked. The treatment is the one the doctor chose in the visit; only the sample visit, whose doctor shows the reconstruction (`sample.ts`), has one without a choice, and a real visit that named none gets no treatment slides (D-028). `web/src/stage/Stage.tsx` builds the deck, `board.ts` the explanations.
     - A **slide** (`EpicDeck.tsx`, `EpicDeck.module.css`, timings in `epic.ts`) is drawn on one sheet of dotted paper, nothing under it. It is drawn by itself in a handwriting font (no pen is shown): the question or the name of the part, a headline, the boxes of the explanation joined by arrows, one more box per slide, and the whiteboard sketch its box is about (`whiteboard.ts`: the healthy or torn ACL, the menisci, the tunnels, the graft, its fixing, the way back to sport), wiped in from the top; a box about none of them has no picture (captain, 2026-11-29). One clock per slide drives every stroke, so `Next` is offered only when the slide is finished; a click on the paper or the right arrow finishes the drawing first. Inside a presentation nothing is animated and the paper never moves: `Next` and `Back` swap what is on it at once, and the new slide is drawn. Only a question that is asked turns the page (the paper eases out to the left, the next comes in from the right, 350 ms), and the answer is drawn on the paper that came. A slide gone back to is there finished. On the last slide the button is `Ask a question` and goes to the ask box.
     - **Presentations** (captain, 2026-11-28; `presentationsOf`, `board.ts`): the visit with its treatment is one presentation, every question one of its own, and each counts its own slides in the paper's corner (`1 / 10`, `1 / 3`). There are no dots. A slide is one box; ten slides a presentation is the only limit, and no sentence is left out for it: past ten, the two neighbouring boxes of one sheet with the least to say share a slide, are drawn one after the other in full, and the knee follows each. An answer is three slides at most (`capBoard`: the last slide takes the rest of the sentences). The deck keeps the three newest questions (`capDeck`).
     - **`All slides`** (the grid in the paper's corner, or `Esc`): the knee fades, the paper draws back and every presentation is a row under its dark label (`Your visit`, `You asked: …`), its slides small and finished and numbered from 1. They lie on a canvas under the top bar, five slides to a row, moved like a board (captain, 2026-11-29): a drag or two fingers pan it, a pinch, ctrl with the wheel, `+`/`-` or the small zoom pill on the lower right zoom round the pointer (20 % to 250 %), `0` or the pill's last button shows all of it again, and the arrows pan. It opens with everything in view when that is still readable, else as wide as the window from the top; it cannot be pushed further than an edge of the slides to the window's middle. A drag never opens a slide, and the knee behind takes no pointer or wheel meanwhile. The slide that is up wears a violet edge; a slide under the pointer catches the shared light, lifts 3 px and turns its edge and number violet. Under a presentation's row stand the pages it was checked against (D-023) in one row that never breaks (`SourceChips.tsx`): the quiet word `Sources`; a small chip for each of the first two pages with the site's own icon, fetched from the site itself with a neutral globe when it gives none, and its publisher's name, each opening in a new tab; a `+N` chip for the rest, which opens a small list of all of them (icon and name, each a link; a press outside or `Esc` closes it); then one quiet `via Tavily` mark with Tavily's icon, because the summary's and an answer's `sources` are Tavily's search results. The summary's `sources` for the visit, an answer's own for a question, all five the routes give, a stand-in list never. The same chips stand at the foot of the slide itself, on a slide whose words the model wrote with those pages before it (an answer, or the visit's summary), once the slide is drawn; a step of the treatment script has its own claims and carries none of them (captain, 2026-11-29; before that day the pages stood in the overview only). A slide taken opens the deck at it; the top bar's way back reads `Back to slide N` there and returns to the slide that is up, as `Esc` does.
     - **The knee does the explaining** (`kneeAction.ts`, `tell` in `Stage.tsx`; captain, 2026-11-29: it moves only where the movement is the explanation, and stands still everywhere else). For each box:
       1. **What stands:** what the box is about and the inside of the joint round it (`KNEE_CORE`: the two bones, their cartilage, the menisci, the two cruciate ligaments). The kneecap, the other bones, the bands on the sides, muscles, vessels and the rest are gone, not faded to a trace. What the operation has taken away stays away. A structure a slide names outside the joint, such as the tendons a graft is taken from, stands with it.
       2. **The look:** the bones are glass on every slide, the first ones and the operation's alike (`setCalm`, `stageScene.ts`), and what the box is about is lit in the colour of a part pointed at, a damaged structure keeping its red. A highlight holds steady and does not breathe. Nothing is written on the knee: no name, no dot, no line.
       3. **One calm move of the camera** (1.2 s, eased) when the slide comes up, to the side that shows it, and then it stays: a structure inside the joint from the front, the menisci alone from above, a step that puts something into the knee and the shin sliding from the outer side. The knee is never taken apart.
       4. **A slide animates one thing or nothing.** Three kinds move, because the movement is what they say: the shin sliding forward under the thigh with no ACL to hold it ("slides forward", "gives way", "unstable"; the shin bone is lit there so the sliding can be seen, and a sentence that says what *keeps* the shin from sliding stands still); what a step of the operation puts into the knee going in, one shape after the other (the tunnels, the graft, the button and the screw); and the thigh bone coming off the menisci when a slide is about them alone and it still lies over them. Every other slide is a still knee. A step the script bends the knee for is still too.
       5. **The slider under the knee** (`KneeScrub.tsx`, `setScrub` in `stageScene.ts`) is there only on a slide that animates, and runs over that slide's animation and nothing else: left is its start, right its end. It plays once when the camera has arrived and stays at its end; after that it is the patient's, by hand or with its play button. With reduced motion the end is simply there.
       "Torn" shows the damaged structure as it is, "healthy" as a healthy one looks (D-028).
     - **Read aloud** (captain, 2026-11-28; `narration.ts`, `useNarration.ts`): the voice says the slide's own sentences through `POST /api/speak` while the slide is drawn, and 0.7 s after it has finished the presentation goes on to its next slide; its last slide stays up. `Next` does the same at any time. The audio of a slide is fetched once and read again from that when the slide comes back. The voice line of the visit runs along the foot, behind the ask box, while the voice speaks. A small speaker icon in the paper's corner, with no word, switches the voice off and on; switched off, nothing goes on by itself. When the route cannot read (no key, an error) the slides are silent, nothing is said about it and the icon is not there. A presentation that answers a question asked out loud has its own spoken reply (`useTakeHomeVoice.ts`) and is not read a second time.
     - **The body round the knee:** the joint is shown clear inside the see-through person (`isolate(ids, fadeOthers, withBody)`, `stageScene.ts`). While the camera is in on the joint the body's soft layers step back to a hint and the skeleton stays, so nothing lies over what the slide shows; drawn back, the whole person is there.
     - **The patient's own controls on a slide** (captain, 2026-11-28): the knee can always be turned and zoomed; a tap on a structure names it over the knee, with `Hide` to take it out of the picture and `Show all` to bring everything back (the live visit's own card). The next slide brings everything back by itself. The slider under the knee belongs to the slide's animation (above); a still slide has none.
     - **The ask box** (`AskPalette.tsx`, ref 21): one line at rest, `Ask your own question`. With the keyboard in it, it opens upwards over the scene: three numbered offers and the keys that work. A tap on a structure writes `What is the <part>?` into the box; the patient sends it. Every question, offers included, goes to `POST /api/live/answer` (its `board.steps`, or its sentences split, one a box), with the sources the server found (D-042). While it is on its way its own slide is up: the question as its title, `Drawing your answer…` and three empty boxes under a passing light (words only with reduced motion). A failed or slow answer is asked once more; then the slide says `Couldn't answer right now` with `Try again`. A ready explanation of the sample stands in only for one of the sample's own questions, word for word (`sample.ts`). An answer the visit cannot settle is drawn from the model's sentences too and ends on `Ask your doctor at your next visit`.
     - **Three boxes at the foot:** `What you have`, `What happens next`, `What to watch for`, the first line of each block of the visit's digest (`summary.ts`). Nothing is written for them.
     - Not in the take-home: the pull-apart view, the treatment panel, editing tools, copy or download.
3. **Dropped for now:** live translation and the language choice in the menu; the status rings; pasting a report of one's own (the MRI way in runs on the sample scan only).
4. **Buttons** say what they do on each phase, in sentence case: `Change patient`, `Start live visit`, `Back to profile`, `Next: treatment`, `Back to the problem`, `Finish visit`, `Hand over to <name>`, `Open`, `Back to visit`, `End visit`. One solid button per phase; controls are 36 px high, chips 26 px and outlined.
5. **Look:** colours stay in `web/src/styles/tokens.css` as custom properties, so a new palette drops in there; nothing sits at the bottom of the stage: the anatomy credits are in the README, not on the page (decided by Philipp).
6. **Where structures are found:** `web/src/body3d/findings.js` (plain rules over the doctor's words) decides what is marked; `POST /api/live/prompt` adds the doctor's short note and the plain-word facts when it answers; `POST /api/live/answer` answers questions (with the boxes of its slides) and `POST /api/live/summary` writes the summary of `Your visit`; both read the visit the stage sent under its own id. When either does not answer, the stage uses only the doctor's own sentences and labels that as a sample.

## 0. Walkthrough: the product, step by step

One stage, no page changes. Section numbers point to the detail below.

**Before the visit (Profile, 3.1)**
1. The doctor opens diaphana: an empty violet stage, a liquid-glass menu (ref 20): Patient · Lukas (sample), Case · Left knee, **Doctor speaks · English, Patient reads · Polski** (the transcript and translation languages are set here, at the start).
2. The body assembles: particles fly in, form a loose cloud, settle into a human (refs 17-19, 6.2).
3. Lukas's profile: title "Lukas · Left knee", profile cards right (sample), empty topic cards left, pill **Start live visit**.

**In the room (Live, 3.2)**
4. Start live visit: the profile cards slide away, the body stays, the **Clio-style audio ribbon** rises at the bottom (section 7).
5. The doctor just talks; the ribbon swells with the voice and the live transcript runs underneath (Clio bubbles, `/api/live/prompt`).
6. Topics fill in by themselves: "ACL tear · mentioned", "Meniscus", "Surgery or physio".
7. **2D first**: as the doctor explains, the F13 knee drawing appears on the stage next to the body (it draws itself line by line, section 8); the body stays as particles in the background.
8. **The doctor marks while explaining**: circles the ACL in red with the cursor, taps parts red or blue, all while talking ("this band here is partly torn"). Marks show only in 2D at this point.
9. **Then 3D**: the doctor presses `Show in 3D` (or the step finishes on its own after marking): the drawing slides aside, the body flies to the knee, the Human Atlas bones turn solid, the F13 knee model fades in between them, and the marked ACL glows red with the tear effect and the healthy ↔ torn slider (6.3, 6.5).
10. **Next**: `Finish visit` ends the visit on the same stage and shows the visit's six-digit code; the doctor hands over, and the patient opens the visit with the code (Redirect 2, "Open your visit").

**Patient canvas (Home, 3.3)**
11. The stage stays; the doctor's tools fade out and the ask box rises.
12. His knee exactly as the doctor left it: the red ACL glows, topics "not opened" left. `YOUR VISIT` opens the take-home summary (*what you have, what happens next, what to watch for*) and the full transcript as time sections with mini drawings, each tappable to fly to its part (3.3; as built: Redirect 2, "Take-home").

**His open questions (Ask, 3.4)**
13. The ask box floats at the bottom with suggestions ([1] What is the ACL? [2] Will it heal by itself? [3] How long until I can run again?); he types or talks (same ribbon).
14. "What is the kneecap?": the camera flies onto the atlas kneecap, a glass caption answers beside it, breadcrumb `Body › Knee › Kneecap`.
15. Deeper or back out: "How did this happen?" moves to the ACL (a new F13 picture if needed); "Simpler please" marks the topic unclear; a breadcrumb tap flies back out.
16. What the visit cannot settle ("Do I need surgery?") ends with "Ask your doctor at the next visit" and is saved.
17. "Got it" flips a topic to understood; its ring on the knee turns green.

**Next visit (Profile again)**
18. The doctor opens Lukas's profile: coloured knee rings, Understood 3 / 5, 6 questions, Still unclear: Surgery. They know what to talk about.

**Second way in (D-017):** at step 3 Lukas presses "I have my MRI report", pastes the text, and the flow runs from step 7.

**Stage demo** (D-019): a partial ACL tear, front view; a teammate plays the doctor and speaks a rehearsed English script into a real mic; the patient side reads Polish; the sample transcript is the fallback button.

## 0a. Core idea: pinned sentences (D-025)

**Nothing the doctor says gets lost: every sentence is pinned to the part of the body it was about.**

- **In the room, 2D**: the doctor talks and marks at the same time. Each finished transcript sentence is anchored to the parts the doctor marked or tapped from 1 s before the sentence started to 3 s after it ended, plus the parts the sentence names (`findingsFromText`, `web/src/body3d/findings.js`).
- **Speech suggests, marking decides**: parts named in speech pulse faintly with a dashed outline; a tap or circle confirms them as solid red. Only confirmed marks are red in 3D; suggestions stay faint.
- **3D ("Show in 3D")**: every marked part carries its sentences as a small glass label (doctor, `0:42`); a `Replay` pill walks part by part through the explanation in the order it was given.
- **At home**: tapping a part opens "What your doctor said about this" (its pinned sentences, translated), then `Ask more`. The take-home summary and the transcript timeline are built from the same anchors.
- **Data**: the frontend keeps `segments: [{ t, text, partIds }]` (partIds = F13 `data-part` names) and sends them to `/api/live/prompt` (CONTRACTS.md); marks go to the 3D view by id.

## 1. The idea in one paragraph

Focus (D-017): the knee MRI result talk at the orthopaedist or sports doctor. Knee only (ACL tear, meniscus). A patient hears "partial ACL tear" once and goes home with questions. diaphana is **one continuous 3D stage**: a particle human stands in the middle; when the doctor talks, the body flies to the knee, the F13 drawing of exactly this problem appears, the doctor circles what is torn and it glows in 3D. At home the patient opens the same stage and keeps asking: each question flies the camera to the part it is about and answers right there. What stays unclear flows back to the doctor's view. Doctors explain once; patients see through.

## 2. One stage, no pages, no links

One URL, one stage. The phases flow into each other like a pipeline: the body, the cards and the camera carry over and transition in place. No route changes, no new tabs, no slides or carousels (ref 22). No links: `Finish visit` moves on to the visit code and the take-home on the same stage (3.3). Texting the code to the patient's phone comes later.

```
 Profile ──"Start visit"──▶ Live ──"Next"──▶ Home ──▶ Ask ⟲ (zoom in / out)
    ▲                                                                   │
    └──────────────── still-unclear questions flow back ────────────────┘
```

| Phase | Who | What is on the stage |
|---|---|---|
| Profile (start) | Doctor; or patient via the MRI report | Name + case, particle body with rings, topic cards left, stat cards right |
| Live | Doctor drives, patient watches | Audio ribbon + transcript, topic cards fill, zoom to knee, F13 drawing, red circle, NEXT |
| Home | Patient, after Next | Same stage with the doctor's marks, ask box |
| Ask | Patient | Camera flies to the asked part, answer caption in place, breadcrumb back out |

Two ways in (D-017): the doctor's live visit, or "I have my MRI report" in the Profile phase (pasted text) which runs the same flow with `source: "report"` (CONTRACTS.md).

## 3. Each phase in detail

### 3.1 Profile (refs 16, 03, 20)
- **Top**: left a dark pill `PREV ■`, a pale pill `NEXT →` (arrow in a white chip); right a white pill `CLOSE ■`. Centre title in Figtree 300-400: "Lukas" in white + " · Left knee" in white 60 %. A small mono label "SAMPLE PATIENT".
- **Centre**: the particle human (section 6) with **rings** around the knee, one per topic, coloured by status: green understood, amber unclear, white not opened. Rings are bands of brighter particles around the limb (as on ref 16's joints), slowly rotating.
- **Left column**, heading "Left knee" then topic cards (dark violet glass): title (ACL tear / Meniscus / Surgery or physio / Recovery), status line with a dot (● Understood, ▲ Unclear, ○ Not opened), right-aligned "n / m", a footer line ("Asked 2 questions"), and a segmented progress bar (white segments, amber for unclear). The not-opened card uses a dashed border (ref 16 "Branching Recursion").
- **Right column**: big-number cards: "Understood 3 / 5" with segmented bar, "Questions 6", "Still unclear" listing the topic + an outlined `Explain` button, "Profile" (age, height, sport: sample).
- **Bottom centre**: a white pill `Start live visit ●`; next to it a quiet glass pill `I have my MRI report`.
- **First visit**: before any data, the liquid-glass menu (ref 20) floats right: header "New visit" with no step count, rows with icon + label + value: Patient · Lukas (sample), Case · Left knee, **Doctor speaks · English**, **Patient reads · Polski**, `Try the demo instead ›`; the focused row is a solid white pill. The two languages are set here, at the start: *Doctor speaks* sets speech-to-text (`en-US`) and the `language` of `/api/live/prompt`; *Patient reads* sets `/api/live/translate` `to`, and the `language` of answers, summary and suggestions (D-019 demo: English → Polish). Both stay visible as small pills on the stage and can be changed any time.
- Numbers are SAMPLE until Home logs real events: marked so in the data, not on screen (D-031).

### 3.2 Live (refs 01, 03, 06, Clio)
1. **Enter**: pressing Start live visit dissolves the Profile cards (fade + 6 px drop, staggered 40 ms), the body stays. The right column becomes the profile cards only; the left column becomes an empty "Topics" list.
2. **Listening**: a bottom bar rises: the **audio ribbon** (section 7) across the full width, under it the last 2-3 transcript bubbles, a pulsing live dot and a mono timer `00:42`. A glass pill `Stop`.
3. **Topics fill**: as the transcript mentions a structure, a topic card slides into the left list (fade up 6 px, 220 ms) with status "Mentioned".
4. **2D first**: on the first knee mention the F13 drawing (normal knee, section 8) opens as a large white card left of the body and draws itself; the body stays as particles. Tabs on the card for other views when the backend returns them (front / side). Tapping a topic card re-opens its drawing.
5. **Mark while explaining**: the doctor draws freehand with the cursor (pen pill to arm it): stroke `#e23d2d`, 3 px, round caps, slight smoothing; on release the loop closes and every `data-part` whose box centre lies inside it is marked damaged (red fill). Tap a part = toggle red / blue / off. Undo pill. The transcript keeps running; the marks are 2D only at this point.
6. **Then 3D**: the pill `Show in 3D` (enabled once something is marked): the card slides to the left column, the body flies to the knee (6.3), the F13 knee model fades in between the Atlas bones, and every mark appears on its mesh with glow + tear effect + healthy ↔ torn slider (6.5). Marks changed afterwards in 2D update the 3D live.
7. **Next**: the pill `NEXT →` (pale, white arrow chip) ends the live part: the ribbon sinks, the marking tools fade, and the stage carries on into the hand-over (3.3) with everything in place. Later (not now): the code texted to the patient's phone.

### 3.2a How a mark works (decided by Philipp: speech fills, the doctor can edit)
A mark = **which part** (geometry) + **what kind** (pen colour) + **what is wrong** (the doctor's words).
- **Which part**: a tap hits exactly one `g[data-part]`. A circle becomes a polygon; a part counts when at least 50 % of its sample points lie inside. If several parts count, the smallest with the most overlap wins and chips offer the others (`ACL ✓ · Femur · Medial meniscus`) to correct with one tap. Paint with `querySelectorAll` (femur is two groups).
- **What kind**: red pen = damaged, blue pen = important (D-019).
- **What is wrong**: right after marking a small glass note pops up beside the part, **prefilled with the sentence the doctor said** from 1 s before to 3 s after the mark (D-025), e.g. "This band here is partly torn". No action needed: it saves after 3 s. Tap it to edit or type. If nothing was said, the note offers chips the doctor picks: `torn` `partly torn` `inflamed` `worn` `normal` `+ own text`. The app never chooses the words.
- **Speech without a mark** only suggests (faint, dashed); "fine", "normal", "intact" suggest nothing (`findingsFromText`).
- **Mismatch** (the sentence names another part than the circle): no guessing; the chip row asks "Did you mean the ACL?".
- **Result** (kept in the visit, sent to the 3D view by id and to the backend with the segments):
  `{ id: "anterior_cruciate_ligament", partId: "anterior-cruciate-ligament", kind: "damaged" | "important", severity: "partial" | "complete" | null, note: "partly torn", said: [{ t: 42, text: "This band here is partly torn" }] }`
  `severity` drives the tear effect (6.5): partial = the gap goes halfway, complete = through, null = glow only. It comes from the note's words (Gemini in `/api/live/prompt`, or the chip), never invented.

### 3.2b The four chapters of the live visit (D-028)
The middle of the visit follows the patient's questions. Each chapter keeps the doctor's sentences pinned to its parts (D-025) and is reachable again at home.

| # | Patient question | What the stage shows | Doctor's input |
|---|---|---|---|
| 0 | How did it happen? | Slow motion: foot planted, knee slightly bent, it buckles inward and twists; the ACL tightens, glows red, tears | One tap: `turning` · `landing` · `contact` · `not known` |
| 1 | What is broken? | 2D drawing marked while talking (3.2a), then 3D: the ACL glows with the tear | Marks and words |
| 2 | Why does my knee give way? | Healthy vs torn knee bending; on load the torn knee's shin slides forward and twists, the knee buckles. Slider healthy ↔ torn | `Show movement` |
| 3 | What happens next? | Reconstruction: the torn ACL fades, a tunnel appears in femur and tibia, the graft slides in, screws or a button fix it, the knee bends stable. Or physio: the thigh and hamstring muscles glow, with a simple timeline | Picks `physio` or `reconstruction` (graft type if known) |

How: the GLBs are fixed meshes with no joints, so three.js moves the lower leg (tibia, fibula, lower meniscus parts) as one group: a hinge rotation to bend, plus a small forward shift and inward twist when torn. The ACL is stretched between its two attachments, or shown as two frayed ends. Tunnels, graft and screws are simple shapes.
Rules: no label on screen (D-031 replaced the visible "Illustration, movement exaggerated"); no millimetres or degrees on screen; nothing about this patient the doctor did not say; an orthopaedist checks the animations before the demo.
Build order: chapters 1 and 2 fully, 3 as a simple version without movement, 0 if time is left. The 3D knee belongs to the 3D lane (request in LANES.md).

### 3.2c The doctor's pen drives the chapters (D-028)
The 2D drawing is the doctor's notepad. They draw and talk as usual; each kind of stroke starts a chapter of 3.2b, so there are no buttons to press.

| Stroke on the 2D | Means | 3D shows |
|---|---|---|
| Circle or tap on a part | "this is broken" | Chapter 1: the part glows and tears (3.2a) |
| Arrow at the knee or lower leg | "this is how it moved" | Chapter 0: the injury movement in the arrow's direction (pointing inward = buckles, curved = twists), the ACL tears |
| Arrow forward on the tibia | "this is where it slides" | Chapter 2: healthy vs torn knee, the shin slides forward |
| Line through femur and tibia | "this is where we drill" | Chapter 3: tunnels, graft and screws appear |
| Dot on a bone end | "the screw goes here" | Chapter 3: the screw turns in |

Example:
```
"You turned with your foot planted..."  draws a curved arrow at the knee  -> 3D: slow-motion turn, the ACL tears
"...and this band tore here."           circles the ACL                   -> 3D: the ACL glows red, the tear
"That's why the shin slides forward."   arrow forward on the tibia        -> 3D: the knee bends, the shin slides
"We'd replace it, here and here."       line through femur and tibia      -> 3D: tunnels, new ligament, screws
```

- Detection: an arrow is a stroke with a head (start, end, direction); a line counts as "through" when it crosses two bone parts. A few hours on top of the circle and tap logic.
- The stroke only picks which animation runs; the 3D uses standard positions, never where the stroke was drawn, so nothing looks like a surgery planned to the millimetre.
- An unclear stroke gets chips: `Movement?` · `Surgery?` · `Just a mark`.
- The sketch stays: the patient takes home this drawing as "Your doctor's sketch" next to the 3D, each stroke with the sentence said with it (D-025).

### 3.3 Open your visit, then the take-home (captain, 2026-11-28)
What is built is described in the Redirect at the top (2, "Open your visit" and "Take-home"); this section only names the order, so the two cannot drift apart.
1. `Finish visit`: the doctor's side shows the visit code (sample: 123456) beside the whole body.
2. `Hand over to <name>`: the same sheet asks the patient for the code; `Open` opens the take-home, a wrong code says so quietly.
3. The take-home, one screen: the knee on the left, the deck on the right (the problem, the treatment, then what is asked), the ask box under it, three one-line boxes at the foot.

### 3.4 Ask (ref 21 for the box, ref 22 for the rule)
The ask box and the slides it fills are described in the Redirect (2, "Take-home"). Kept here because the code cites it:
- **Suggested questions for the knee** (questions patients really have; the answers come from the backend, never hardcoded):
  What is the ACL? / Where exactly is it torn? / What is the kneecap and what does it do? / How did this happen? / Was it something I did? / Will it heal by itself? / Do I need surgery? / What happens in surgery? / How long until I can walk, run, do sport again? / What can I do now, what should I avoid? / Will it hurt more later? / Can it happen again? / What does this word on my report mean? / What should I ask my doctor next time?

## 4. The look

**Field (refs 16-22)**: saturated violet, not the light lavender of the older DESIGN.md (this file wins for the knee demo). Base `#7b6fd8`, a lighter top `#9b90f0`, soft blurred blobs (radial gradients of `#a99cf5` and `#5e52c4`, 40-60 % alpha) drifting very slowly; a faint particle dust in the background.

**Type**: Figtree 300/400/500 (titles 300-400, big numbers 300 at 56-72 px), IBM Plex Mono 400/500 for small labels (uppercase, tracking .14em, 10-11 px). White text at 100 / 80 / 60 / 40 %.

**Liquid glass (ref 20, must-have)**: fill `rgba(255,255,255,.14)`, `backdrop-filter: blur(24px) saturate(140%)`, a 1 px light rim drawn with the mask-composite border trick (DESIGN.md 5, gradient white .9 → .3 → .9), inset top highlight `inset 0 1px 0 rgba(255,255,255,.5)`, drop shadow `0 20px 50px rgba(40,30,110,.25)`, radius 22 (cards) / 14 (rows) / 999 (pills). Selected row: solid white, text `#1b1838`.
**Data cards (refs 03, 16)**: darker violet glass `rgba(60,48,170,.55)`, 1 px inner edge `rgba(255,255,255,.12)`, radius 10, padding 18.
**Pills**: white solid `CLOSE ■` (text `#1b1838`, a 8 px square dot), dark `PREV` (`#1b1838`, white text), pale `NEXT` (`#c9d2ff`) with a white arrow chip. Height 44, mono 12 px uppercase.
**Marks** (D-019): damaged `#e23d2d`, important `#3b5bdb` (blue: F13 already draws the ligaments yellow), unclear status `#f5b82e` on cards and rings only (never on the drawing), understood `#3ddc97`. Only for marks and status, never chrome.
**Motion**: entrances `cubic-bezier(.22,1,.36,1)`, 220-320 ms; camera 900-1800 ms; press scale .97; respect `prefers-reduced-motion` (fades only, no camera flights).

### 4a. Brand

The mark is the "one-line knee": one stroke that reads as a bent knee and as the letter d (picked by Philipp, 2026-11-28). It was drawn for this project; the word beside it is Figtree Medium turned into outlines. Colours are the palette's own: ink `#1a1638`, violet `#5b47d6`, lilac `#e4dcff`.

| File | What it is | Where it is used |
|---|---|---|
| `docs/brand/lockup-on-light.svg`, `lockup-on-dark.svg` | mark + the word "diaphana" | top of `README.md` (light and dark via `<picture>`); the light one is also `web/src/assets/diaphana-lockup.svg`, shown at the top left of the home screen (`web/src/stage/VisitMenu.tsx`) |
| `docs/brand/mark-on-light.svg`, `mark-on-dark.svg` | the bare mark, one colour | not used on the stage yet; for places too small for the word |
| `docs/brand/app-icon.svg` | the mark on its ink tile | `web/public/app-icon.svg`, with PNG renders `apple-touch-icon.png` (180) and `app-icon-512.png`, listed in `web/public/site.webmanifest` |
| `web/public/favicon.svg`, `favicon-32.png` | the favicon, drawn on its own 32-unit grid with a heavier stroke | `<link rel="icon">` in `web/index.html` |

The older `assets/diaphana.svg` is no longer shown anywhere.

## 5. References (frontend_references/, table in its README)

| Ref | Use it for |
|---|---|
| 16 | Profile phase layout |
| 17, 18, 19 | Particle assemble: empty → cloud with rings → formed |
| 20 | Liquid glass menu, pills |
| 21 | Ask box, suggestions, footer hints (not its slides) |
| 22 | The rule: one space, the stage changes in place |
| 03, 01 | Live layout: body centre, cards both sides |
| 11, 12 | Particle body look |
| 06, 07 | Agent progress (plan → draw → check → 3D) shown as a slim mono step list while F13 works |
| 13, 14, 15 | Glass details (DESIGN.md 5.1-5.3) |
| 02 | Level styles (kid / adult / senior), later |
| Clio repo | Live audio ribbon + transcript (section 7) |
| Human Atlas repo | The body and knee bones (section 6) |

## 6. 3D: Human Atlas + F13 together

### 6.1 Who does what
Human Atlas (github.com/ashemag/human-atlas, notes/HUMAN_ATLAS.md; code MIT, anatomy CC BY 4.0: keep its ATTRIBUTION credit visible in a small mono footer) is the **space**: the whole body and the real knee bones (femur, tibia, fibula, patella, muscles). It has **no cruciate ligaments or menisci** (Q-011). F13 is the **explanation**: the drawing of exactly this injury, and the GLB built from it with one mesh per part (CONTRACTS.md "Pictures and 3D pipeline"). Neither replaces the other.

### 6.2 Particle body and the assemble transition (refs 17-19, must-have)
- Ship a slim pack, not the ~33 MB model: a body point cloud (30-60k points sampled over the atlas surface, weighted by area) + the knee-region meshes only, cut out like `tools/extract_heart.py` does for the heart.
- `THREE.Points` with a ShaderMaterial: per point `start` (random in a tall column around the body, wider sideways), `target` (surface point), `delay` (0-0.6 s by height + noise). Progress `t` eases with `cubic-bezier(.22,1,.36,1)`, 1.4-2.0 s total. Frame 2 of the ref: the ring points reach their height first, scattered sideways, then everything settles.
- Points: 1.2-2 px, additive blending, white with a lilac tint, alpha by depth; a slow idle drift (simplex noise, ±0.003). Rings: denser, brighter bands in the status colour.
- The same shader runs **dissolve** (reverse) and **morph** (target = another shape).

### 6.3 The zoom: peel the body down to what this knee needs (decided by Philipp)
Human Atlas shows only the parts that are needed and removes the rest, as an animation (its Systems panel, played as a story). About 3-4 s:
1. **Whole body** as particles.
2. **Clear away**: systems not needed for the knee (organs, vessels, nerves, head, upper body, the other leg) dissolve into particles that drift off, staggered by distance from the knee. The left leg stays.
3. **Zoom**: the camera flies to the left knee (1.2-1.6 s).
4. **Peel layers**: skin, then the thigh and calf muscles fade out one after another; the muscles and tendons that attach at the knee stay as faint ghosts (15 %).
5. **Bones solid**: femur, tibia, fibula, patella turn from points into solid meshes (soft bone white `#efe9e1`).
6. **F13 fills what the atlas lacks**: the F13 knee GLB (ACL, PCL, menisci, collateral ligaments, cartilage) fades in between the bones, scaled and placed from the atlas bones' bounding box; marked parts glow with the tear effect (6.5). If the fit looks wrong, cross-fade atlas knee -> F13 model.
- The reverse rebuilds the layers: the breadcrumb `Knee › Leg › Body` in Ask, and `Knee` -> `Leg` adds the muscles back first.
- Which atlas structures count as "needed" comes from a small list per case (knee: the four bones + muscles/tendons attaching at the knee), checked against `atlas.json` names, never guessed.

### 6.4 Matching by name
A question about a structure the atlas has (kneecap, femur, a muscle) lights the atlas mesh; one it lacks (ACL, meniscus) lights the F13 part.
- F13 SVG uses `data-part="anterior-cruciate-ligament"`; the GLB node and manifest `name` are the same id slugged with underscores (`anterior_cruciate_ligament`: lowercase, every character outside a-z0-9 becomes `_`). Map with `partId.replaceAll("-", "_")`, and read display names from the manifest `label`; never hard-code names (Vitor's agents, 2026-11-28).
- That match only holds when the GLB is built from the **same** drawing the doctor marked: build it from the `svg` that `/api/live/prompt` returns (or the same normal-knee request), never from a differently worded request.
- The plain request "anterior view of the human knee joint, labelled" returns the same textbook diagram every time with: femur, tibia, fibula, patella, articular cartilage, lateral and medial meniscus, anterior and posterior cruciate ligament, lateral and medial collateral ligament. Atlas names for the bones are matched by label, not by id.

### 6.5 Showing the damage in 3D (decided by Philipp: glow + tear effect)
No 3D model of the injury itself: F13 draws an injury freehand (13-18 s, no `data-part` groups), svg2mesh can only inflate what the SVG names, and Human Atlas has no ACL or menisci. So F13 always draws the **normal** knee (`/api/live/prompt` returns a normal-anatomy `f13Prompt`), and the problem travels as `marks` (`{ partId, kind, note }`). The frontend renders the damage on the named mesh:
- **Glow**: the marked mesh turns `#e23d2d` with an emissive pulse (1.2 s), the rest dims.
- **Tear**: a shader cuts a gap across the mesh at its middle (or where the note says, if the backend gives a position later); `partial` = the gap goes about halfway across the band; fibres fray out as particles drifting from the gap edges.
- **Healthy ↔ torn slider**: a glass slider under the knee opens and closes the gap (0 → 1), the demo moment.
- **Label**: the note ("partial tear", from the doctor's mark, never invented) as a glass label anchored on the mesh.
- Optional 2D extra: an F13 drawing of the injury as a picture in the patient's caption only, loaded in the background, never in 3D.

### 6.6 What F13 can draw for the knee (measured by Vitor's agent, 82 calls)
- Exactly **two fast diagrams** with `data-part` groups; the wording only picks one, part names cannot be steered.
  - **Front (the demo, D-019)**: femur, tibia, fibula, patella, anterior-cruciate-ligament, posterior-cruciate-ligament, medial-collateral-ligament, lateral-collateral-ligament, medial-meniscus, lateral-meniscus, articular-cartilage.
  - **Side / section**: femur, tibia, patella, articular-cartilage, meniscus, joint-capsule, patellar-ligament, quadriceps-tendon, synovial-fluid, synovial-membrane. No ACL. Use it as a second tab only.
- Back view, menisci from above, or anything naming an injury come back as slow freehand drawings (10-20 s) without `data-part`: never ask for them on stage.
- `femur` is **two** `<g data-part="femur">` groups: paint marks with `querySelectorAll`, never `querySelector`.
- Labels are always English (`labelLanguage: "en"`); the text sits inside `<g data-label="<partId>">`, so swap or overlay our own translated text per part.

## 7. Live audio: the Clio reference

Clio (github.com/inin-zou/Clio, a Big Berlin Hack project; **no licence: re-implement, do not copy**). Read `frontend/app/page.tsx` `VoiceRibbon` (~470-497) and the live transcript in `HeroCall` (~605-645, `TranscriptBubbleView` 692-725), `frontend/app/globals.css` "Voice ribbons" (~734-753) and "Transcript (chat-bubble layout)" (~668-732).

- **Ribbons**: two thin lines (doctor, patient), one SVG `<path>` each, viewBox 1600×96, `preserveAspectRatio="none"`, a point every 6 px; y = sin(x·f + phase)·amp + sin(x·f·0.5)·amp·0.35. Doctor amp 12, f 0.012, phase 0; patient amp 9, f 0.018, phase π/2.
- **Strokes**: 1 px; doctor white .95, patient lilac `rgba(220,210,255,.85)`; `filter: drop-shadow(0 0 6px rgba(255,255,255,.35))`. Each ribbon 200 % wide, scrolling `translateX(0 → -50%)` (8 s; 11 s reverse), opacity pulse .85-1 over 4-5 s.
- **Ours is better**: amp follows the microphone (Web Audio `AnalyserNode`, RMS smoothed over ~120 ms, mapped to 4-22); silence falls back to Clio's slow drift. Only the speaking voice's ribbon swells.
- **Transcript**: bubbles under the ribbon; 9 px mono uppercase label (speaker + `m:ss`), 13 px body, line-height 1.55, radius 14 with the speaker-side corner 4; doctor bubbles light glass, patient bubbles faint; consecutive turns merged; a pulsing live dot (`#3ddc97`).

## 7a. Live translation (decided by Philipp: a step after Live)

The doctor speaks their language; the patient reads it live in theirs.
- **Pick**: at the start, in the visit menu (3.1): `Doctor speaks` and `Patient reads`; afterwards two small glass pills on the stage, `EN → PL` (list: German, English, Turkish, Arabic, Ukrainian, Russian, Polish). Demo (D-019): doctor speaks English, patient reads Polish.
- **Transcript**: each finished sentence goes to `POST /api/live/translate` (CONTRACTS.md); the bubble shows the **translation large** and the **original small and faint** underneath, so the doctor sees what the patient reads. A mono tag `MACHINE TRANSLATION`.
- **Correct**: the doctor taps a bubble to edit the translation; edited bubbles lose the tag.
- **Everywhere**: the F13 request carries `language` (labels in the patient's language), `/api/live/answer` gets the patient's `language`, captions and suggestions follow it.
- **Without the route**: the transcript shows the original only; nothing breaks.
- Later: read the translation aloud (Gradium, no owner yet).

## 8. F13 drawings on the stage

- Insert the SVG inline after sanitising (reuse `frontend/src/lib/sanitizeSvg.ts`); every `g[data-part]` is tappable, labels are `g[data-label]`.
- **Draw-in**: each path gets `stroke-dasharray = length`, `stroke-dashoffset` animates to 0, staggered by part (60 ms), 700 ms each; fills fade in after; labels fade in last.
- **Highlight**: the asked-about or marked part pulses (fill to the mark colour, 1.2 s ease-in-out, 2 cycles) and its label goes bold.
- F13 keeps no memory between requests (PLATFORM_CONSTRAINTS.md): reuse the visit's knee SVG for most answers and only switch the highlight; ask F13 for a new picture only for a new concept (an everyday example). Show the caption text first, then draw the SVG in; F13 takes about 1-3 s.
- While F13 works: a slim mono step list (refs 06, 07): `plan 0.8s · draw 1.9s · check · 3D` with ticks.

## 9. Data and APIs (CONTRACTS.md)

| Need | Route | State |
|---|---|---|
| Transcript or report → F13 request, marks, facts | `POST /api/live/prompt` (`source: transcript / report`) | Vitor's lane, not built: use `web/src/live/sample.ts` (labelled sample) |
| Draw + 3D | `POST /api/plan` → `POST /api/jobs` → `GET /api/jobs/{id}` | Built on the Python backend; offline: `frontend/public/sample/knee.svg`, `knee.glb`, `knee.manifest.json` |
| Patient answers | `POST /api/live/answer` | Not built: sample answers, flagged `sample` in the data (not on screen, D-031) |
| Phone code | `/api/verify/start`, `/api/verify/check` | Built |
| Events (taps, questions) | `POST /api/events` | Not built: keep them in local state for the demo |

Never invent anatomy labels or medical facts; every sample text is flagged as sample in the data and code, never on screen (D-031). No real patient data.

## 10. Build steps (firstmate starts with step 1)

| Step | What | Done when |
|---|---|---|
| 1 | **Stage + look.** Violet field, liquid-glass kit restyled (section 4), the Profile phase (3.1) on sample data, the particle body with the assemble transition and knee rings (6.2). Replace the scaffold's link list in `web/src/App.tsx` with the one stage. | The stage opens, the body assembles from empty → cloud → formed, cards slide in, rings glow; 60 fps on a laptop; reduced motion = fade |
| 2 | **Zoom.** Body → atlas knee → F13 knee GLB (6.3), driven by a phase change, no navigation | "Start live visit" plays it with no keys |
| 3 | **Live phase on the knee.** Move `web/src/live` + `web/src/doctor` from heart to knee; audio ribbon + transcript (7); topic cards fill from the sample transcript; topic card → F13 drawing with draw-in (8); red circle marks 2D + 3D; NEXT pill | The knee visit runs end to end on sample data |
| 3b | **Live translation** (7a): language pill, bilingual bubbles, edit tap, `language` passed on | German sample transcript reads live in Turkish; without the route it shows the original |
| 4 | **Home + Ask in one space.** NEXT carries the stage on, the doctor's marks, ask box, camera to the answered part, caption, breadcrumb (3.3, 3.4) | One typed question flies to the kneecap and answers in place |
| 4b | **Take home** (3.3): YOUR VISIT panel, summary, transcript timeline with thumbnails, questions for next visit, download | Sample visit shows summary + 3 sections; tapping one flies to the part |
| 5 | **MRI report way in.** "I have my MRI report" → paste → same flow (`source: report`) | A pasted sample report opens the marked knee |
| 6 | **Real APIs** as Vitor's lane ships them (9) | Sample fallbacks still work with no keys |

## 11. Brief for firstmate

```text
Project: diaphana (repo mmd-art/body-explained), branch philipp_ui, folder web/.
Read docs/FRONTEND.md completely, then AGENTS.md, docs/CONTRACTS.md, docs/DESIGN.md (glass recipes),
notes/HUMAN_ATLAS.md and every image in frontend_references/ (README has the table).
Build step N of section 10 (start with step 1). One stage, no pages, no links (section 2).
web/ already has kit/ (glass components), doctor/ (board + marking), live/ (screen + transcript),
body3d/ (particle heart): keep and reshape them; switch heart -> knee. Borrow from frontend/
(Artem's viewer: GLB loading, sanitizeSvg) by importing or copying, without editing frontend/.
Do not edit prototype/, backend/ or server/routes/live.mjs. Clio has no licence: re-implement.
Never invent anatomy labels or medical facts; flag every sample in the data and code. The screen carries no disclaimer, hint, sample or warning text (D-031).
Commit small on philipp_ui with one-sentence subjects; `git pull --rebase` and scripts/gate.sh before
each push. Report: outcome, files changed, checks run, what was skipped. Then wait for "next step".
```
