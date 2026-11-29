# Open questions

<!--
Status: register
Checked against: cef12ea
-->

Undecided things and the act that would settle them.

## Q-001 — How fast is F13 per diagram, and does it keep stable named <g> groups per part?
Settle: run a test call with "partial ACL tear, left knee" and inspect the SVG (build priority 1)
Known: the two heart samples in samples/ carry part names. A drawing has one `component-N` group per part, named by a comment. A diagram has `data-part` groups and `data-label` on its labels. Speed, one live call each on 2026-11-28: a knee diagram came back in 1.2 s, a knee drawing with labels in 18.3 s; both carry part names. Not yet tried: whether names stay stable across restyled requests

## Q-002 — Which LLM runs planner/checker and explanations (Gemini per CONTRACTS.md, or other)?
Settle: team picks; record as D-

## Q-003 — Which 4+ partner technologies count for R4?
Settle: confirm partner list with organisers; README table lists candidates

## Q-004 — Demo diagnosis: knee (ACL) per the workflow, or heart per the prototype?
Settle: team picks one; demo script in docs/F13_TRACK.md assumes knee

## Q-005 — Aikido AutoFix and PR review need pull requests, but D-004 pushes straight to main. Use PRs for Aikido fixes only?
Settle: team picks; see notes/AIKIDO_BODY_EXPLAINED.md. Also check in the dashboard whether PR review is on the free plan

## Q-006 — What are this edition's Aikido side-track text, judging criteria and prize?
Settles it: read the dashboard competition tab or the Hackathon Manual; ask Aikido on site
Who: anyone on site · Opened: 2026-11-27 · Blocks: nothing

## Q-007 — Can we get extra AutoFix credits or an AI pentest trial (free plan: 10 AutoFixes, no pentest)?
Settles it: ask the Aikido booth Saturday morning
Who: anyone on site · Opened: 2026-11-27 · Blocks: nothing

## Q-008 — How do judges break a tie between teams at 0 open issues, and how is the "Top x%" benchmark computed?
Settles it: ask Aikido on site
Who: anyone on site · Opened: 2026-11-27 · Blocks: nothing

## Q-009 — Does the F13 track come with credits, a key or a Discord channel?
Known: notes/F13.md found no public mention
Settles it: ask the F13 team on site
Who: anyone on site · Opened: 2026-11-28 · Blocks: Q-001

## Q-010 — Which speech-to-text runs the live transcript: Gradium, the browser's Web Speech API, or another?
Known: notes/ say Gradium speech-to-text is cloud; the equipped reference uses Chrome speech ("Chrome sends your voice to Google")
Settles it: test Gradium STT latency on site; fall back to Web Speech API for the demo
Who: team · Opened: 2026-11-28 · Blocks: nothing (D-010 works with either)
Settled 2026-11-28: Gemini hears the live transcript (D-024); the browser's recognition and Gradium stay selectable on `/live/` as fallbacks. Not yet tried with a real voice in a noisy room.

## Q-011 — Which demo diagnoses can the 3D body actually show?
Known: human-atlas has no cruciate ligaments and no menisci, so the ACL example lights up nothing in 3D; the heart (chambers, valves, coronary arteries) and the bones are all there (PLATFORM_CONSTRAINTS.md). `prototype/heart.json` currently packs the heart only.
Settles it: pick the three or four demo diagnoses and search each structure name in `atlas.json` before building on it
Who: team · Opened: 2026-11-28 · Blocks: the live demo script
Settled 2026-11-28: one demo case, a partial ACL tear on F13's front knee view (D-017, D-019). The atlas gives the body and the knee bones; F13's knee model gives the ligaments and menisci; the damage is drawn by the frontend from the doctor's marks (docs/FRONTEND.md 6.3-6.6).

## Q-012 — How fast does Aikido rescan after a push, and can agents list findings without the dashboard (MCP or CLI)?
Settles it: after the owner connects Aikido (issue #10, Step 0), push one plant, time until it shows in the feed; try `/aikido:setup` and `aikido-api-client` and see what each returns
Who: Aikido side track · Opened: 2026-11-28 · Blocks: batch size for D-011

## Q-013 — The pictures-to-3D pipeline (D-014) sits outside the lanes: it is Python in `backend/` and `frontend/` on branch `mvp-pictures-3d`, while LANES.md gives F13 to 3D to Artem in `server/` and `web/`. Merge it, port it, or keep it as a side demo?
Known: it makes 3D from any F13 picture, including knee ligaments, which the anatomy data lacks (Q-011). It touches no lane-owned code, but the branch edits shared files (README.md, `.env.example`, CONTRACTS.md, `scripts/gate.sh`)
Settles it: Vitor and Artem decide; until then it stays on its branch and is not merged into main
Who: Vitor, Artem · Opened: 2026-11-28 · Blocks: merging the branch

## Q-014 — May Gemini say what is wrong from the scan itself, or only from the written report?
Known: on 14 SPIDER lumbar scans (8 with one graded herniation, 6 with none), Gemini 3.8 Flash given five mid-sagittal T2 slices found 1 of 8 herniated discs and flagged 3 discs graded as not herniated (run 2026-11-28, one prompt, middle slices only). `POST /api/mri` therefore takes findings from the report only (R3).
Settles it: Vitor decides; a second run with all slices and axial views, or a model tuned for radiology, would show whether the result is the prompt or the model
Who: Vitor · Opened: 2026-11-28 · Blocks: showing a finding for a scan that has no report
Settled 2026-11-28: no. Findings from the scan come from readers built for the job, as a pre-read the doctor confirms; Gemini names the region and explains (D-027). A second Gemini run with labelled examples and crops reached AUC 0.86 on knees with a hand-drawn ACL box and stayed unusable on the spine.

## Q-015 — Which knee scan may we show and commit? KneeMRI (Rijeka) is CC BY-NC-ND 4.0
Known: KneeMRI has 917 knee volumes with an ACL label and a one-volume sample; slices we cut and annotate may count as a derivative, which ND forbids. MRNet and fastMRI need a signed agreement. No knee slice is committed until this is settled; the lumbar samples are CC BY 4.0 (SPIDER)
Settles it: Vitor or Philipp decides whether showing unmodified KneeMRI slices with credit is acceptable for the demo, or picks another knee source
Who: Vitor, Philipp · Opened: 2026-11-28 · Blocks: a real knee scan in the demo
Settled 2026-11-28 by Vitor ("we can show the picture"): five slices of KneeMRI volume 482432-6 are shown in the stage and committed, unchanged apart from contrast scaling and resizing, with the dataset's credit, for this non-commercial hackathon demo. The licence allows sharing unchanged copies with credit for non-commercial use; nothing is drawn on them.

## Q-016 — May the demo use open MRI models whose licence is non-commercial research only?
Known (read from the model pages on 2026-11-28, nothing downloaded or run): the only open model that grades herniation per lumbar disc level is SpineNetV2 (Oxford, "strictly for non-commercial research", https://github.com/rwindsor1/SpineNet). The only open model that scores ACL, MCL and each meniscus from a knee MRI is Volkopat/rsna-knee-2026-c9cu (CC BY-NC 4.0, https://huggingface.co/Volkopat/rsna-knee-2026-c9cu), trained on RSNA data whose terms, as its card states them, allow research use only and no reliance on outputs in patient care. Both would answer Q-014 with a model built for the job instead of Gemini
Settles it: Vitor decides whether a labelled research experiment under those terms is acceptable in the demo and the public repo; then each model is run on our sample scans and scored against the dataset's grades before anything is shown
Who: Vitor · Opened: 2026-11-28 · Blocks: marking a finding from the scan itself
Settled 2026-11-28 in part: the spine reader is our own and needs no such model (SPIDER CC BY 4.0, TotalSpineSeg LGPL). The knee reader does use the CC BY-NC research-only model, as a labelled research pre-read whose weights are downloaded by `mri/knee/setup.sh` and never committed (D-027). Still open for the team: whether that is acceptable in the pitch.

## Q-017 — Should the drawing follow what the doctor is talking about and pointing at, while they talk?
Known: idea from Philipp, 2026-11-28, parked for later. The doctor talks while marking; the drawing's context could follow what they are showing: speaking about the meniscus or pointing at it brings that view or zooms the drawing there, instead of one fixed front view. F13 has only two fast knee views (front, side/section; docs/FRONTEND.md 6.6), so a "new context" can switch view or zoom inside a view, not draw a new angle live. Today the 2D drawing comes from F13 live via `/api/live/prompt` with the saved F13 knee (`samples/knee-labelled.svg`) as fallback.
Settles it: Philipp decides when the 2D marking step is built: follow speech, follow the pointer, both, or a fixed view
Who: Philipp · Opened: 2026-11-28 · Blocks: nothing yet

## Q-018 — Has a clinician checked the treatment scripts?
Known: `server/treatments/knee.json` is written from public sources (NHS, AAOS OrthoInfo, Cochrane, open-access papers), and every quote is on its page (D-029). That proves the quotes are real; it does not prove each sentence is a fair reading of its quote, that the order of the operation is the one a surgeon would tell a patient, or that nothing important is missing. Left out because no checkable source was found: which thigh muscles besides the two vasti and the three hamstrings belong to rehabilitation (gluteal and calf training are in no guideline we could read), how a knee with a partial tear moves (only what an examiner feels), and whether harvested hamstring tendons grow back. D-028 already asks for an orthopaedist to check the animations before the demo.
Settles it: the doctor the team spoke to on 2026-11-28 reads the two treatments and the three chapters; then `review` in the file becomes `{ "status": "reviewed", "by": "", "date": "" }` with any sentence they change
Who: Vitor · Opened: 2026-11-28 · Blocks: calling the scripts clinician-reviewed in the pitch; until then the stage labels them as an unreviewed illustration

## Q-019 — Which treatment and movement should the lumbar visit explain?

Jonas’s sample records a herniation at L3-L4 and bulging at L4-L5 and L5-S1. His doctor has recorded no treatment choice. The stage shows those findings and offers a general explanation of activity and exercise (729ca3c). Amina and Vitor are deciding which further treatment or movement to illustrate.

The script needs sources for its steps (D-029). Clinician review is tracked separately (Q-018).

## Q-020 What exact disclosure did the Aikido assessment report?

The open export lists disclosure issue 1241648769 at `scripts/boundary_check.py`. Amina provided the other three subissue titles, for malformed requests, the public F13 relay and JavaScript URLs in prototype SVGs. The workspace API credential received HTTP 403 from the per-issue assessment evidence endpoint, and the exact disclosure evidence is still needed.

The Aikido workspace owner can settle this by retrieving the disclosure report and passing on the affected source location and condition still applicable to the current app (D-041).

## Q-021 — Does the live knee operation carry names on the knee?
Known: two rules meet. The frontend lane's rule of 2026-11-29 is that the live visit names nothing on the knee: the parts speak through colour and the camera, and the doctor's words stand in the subtitle line (`web/src/stage/Stage.tsx`, above `labelled`). The lumbar visit does carry two names on its animation ("Disc fragment from L3-L4", "Nearby nerve"), and Vitor asked on 2026-11-29 for the knee's operation to be brought to that animation's level; the plan he approved put the same kind of names on the knee. As built: each step of the operation names only what it puts in, two at most, in the words of the script's own sentence ("Camera", "Tunnel in the thigh bone", "Graft of four strands", "Metal button", "Screw"); the take-home's knee carries none, as its own rule says. The problem part is unchanged by this.
Settles it: Philipp and Vitor watch the treatment part once with the names and once without (`kneeSurgeryLabels` in `web/src/body3d/StageBody.tsx` returning an empty list) and keep one
Who: Philipp, Vitor · Opened: 2026-11-29 · Blocks: nothing; the names stay until it is settled

## Q-022 — Is the operation's animation one a surgeon would show a patient?
Known: the script's sentences (D-029) say what is done; the animation has to show how, and the how is ours. What it shows beyond the sentences: the camera and a shaver coming in at the front of the joint; a stripper run up the hamstring tendon; the shin bone's tunnel drilled from outside upward; the thigh bone's tunnel drilled from outside in, with a cutter then drawn back from the joint to widen the graft's end of it, because in the straight knee the stage shows a drill coming from the joint would have to pass through the shin bone; the graft drawn up by a thread; the button passing lengthwise, turning flat on the bone, its loop shortening; a screw driven in beside the graft over a wire. All of it in a straight knee, where a surgeon bends the knee to drill. The technique choices come from the research notes of the session that planned this (surgical technique papers and makers' guides, found with Tavily on 2026-11-29); no clinician has seen the animation and I have not re-opened those sources. ASSERTED, not checked: that outside-in drilling with a drawn-back cutter is a current way to make the thigh bone's socket. Sizes are drawn larger than life where a true size would not be seen (the button, the screw's thread), and no number is shown.
Settles it: the clinician of Q-018 watches the eight steps of the treatment part for both grafts and says what is wrong or missing; a wrong step is changed in `web/src/body3d/knee/surgeryMotion.ts`
Who: Vitor · Opened: 2026-11-29 · Blocks: calling the animation clinician-checked; it stays an illustration (D-028)
## Q-023 — Do the knee problem's overlays stay as drawn where they go beyond a decision or a sourced sentence?
Known: on 2026-11-29 Vitor asked for the knee problem to be redrawn to the standard of the spine ("take care of 1-6": a lit ACL, a force cue for each way the injury happens, a bone bruise, a ghost of where a healthy shin stops, the meniscus, labels and a close framing), and it was built that way (`web/src/body3d/knee/problemVisuals.ts`, `stageScene.ts`, `StageBody.tsx`, `web/src/stage/Stage.tsx`). Five things in it stand against the register as it was written before, and were kept because the newer instruction asks for them. (1) Labels on the live knee ("Torn ACL", "Bone bruise", "Meniscus at risk", "Shin slides forward", "Healthy knee stops here"), where the captain's note in `Stage.tsx` says the live visit names nothing on the knee. (2) The bone bruise, a glow and a label as the ACL tears, has no sentence and no quote in `server/treatments/knee.json` (D-029); it is drawn in the telling of how such an injury happens, and the sample patient's report names no bruise (D-028: no claim about this patient). (3) "Meniscus at risk", with a glow on the back of both menisci during the pivot shift, rests on one sentence, `risk-instability` ("A knee that keeps giving way is at risk of further damage to the menisci and the cartilage"); which part of a meniscus is loaded is in no source we read. (4) The force cue differs by trigger (a twist arc, a downward arrow for a landing, a side arrow for a hit), where D-032 says one movement for every trigger and that the trigger changes the sentence only; the knee's own movement was already weighted by trigger in `kneeDrag/drag.ts`. (5) The problem's shots are framed close on the joint, where D-040 asks for a movement to be seen with thigh and shin.
Settles it: Vitor and Philipp watch the problem part once and say which stay. Each comes out in one place: a label is a line of `KNEE_PROBLEM_LABELS` (`StageBody.tsx`); the bruise is `bruiseFemur` and `bruiseTibia`, the meniscus `meniscusShear`, in `problemVisualFrame`; the cue per trigger is the rig's ribbons in `problemVisuals.ts`; the framing is `HERO_*` in `stageScene.ts`. For the bruise, a quote from a page on the source list of `knee.json` that `tools/check_treatment_quotes.py` finds would settle it the other way. The doctor of Q-018 reads the overlays together with the scripts.
Who: Vitor, Philipp · Opened: 2026-11-29 · Blocks: calling the problem part sourced end to end; nothing in the demo
Settled 2026-11-29 in part: Philipp reviewed the redraw as merged (f8fa36a) and keeps it as it is, labels and framing included; his agent passed this on over SCP. Still open: Vitor's own look at the built part, a quote for the bone bruise, and the doctor of Q-018.

## Q-024 — Does the live knee visit wait for the doctor's words at a few anchors, instead of playing the treatment through?
Known: today the treatment part plays by itself once it opens: its slider runs through all eight steps at 4 s each (`autoPlay: part === "treatment"` in `web/src/stage/Stage.tsx`, `SHOT_SECONDS` in `web/src/stage/liveAnimation.ts`), which is what D-040 asks for ("The treatment starts playing as soon as the treatment part opens"). The problem part does not play by itself: a sentence moves it on by one step or two (`matchShot`). On 2026-11-29 Philipp asked that a step move only on the doctor's own words and hold there, then left the choice to Vitor, whose topic the voice follow is; nothing was built. His agents wrote two notes, not re-run here. (1) A doctor's script for Lukas, 17 sentences, with trigger phrases for each step and a test set; it reports that `matchShot` lands on the wrong step in 8 of the 22 steps of the script read cleanly: it runs ahead in the problem and never reaches the last treatment shot by voice. (2) A design with five anchors (how it happened; the knee gives way; the operation; the graft; healing): the slider flows on by itself and holds at the next anchor until its words come, the anchors matched in the browser on each finished phrase, with the browser's interim speech results or Gradium's streaming speech-to-text as a faster source of words. The delays named for those two are read from documentation, ASSERTED, not measured. The notes are in the SCP threads of 2026-11-29 from Philipp's first mate and on his machine (`firstmate/data/diaphana-demo-script/report.md`, `firstmate/data/diaphana-voice-beats/issue.md`). For the knee problem's overlays both ways work: every step of the problem has a slider path (`shinScrub` and the progress of `kneeProblem` in `Stage.tsx`) and was captured at 16 slider positions. A hold has to stop just short of a step's boundary: a position exactly on it is the next step's first frame, with that step's camera and sentence (`timelineAt`).
Settles it: Vitor picks one: leave it and rehearse the script against today's behaviour; anchors on the treatment only, the smallest change (a hold on its slider and three anchors); or anchors on both parts. If it is built, the line of D-040 on the treatment playing at once is replaced and the script's test set goes into `web/src/stage/liveAnimation.test.ts`.
Who: Vitor · Opened: 2026-11-29 · Blocks: nothing; the demo runs as it does today
