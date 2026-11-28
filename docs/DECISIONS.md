# Decisions

<!--
Status: register
Checked against: cef12ea
-->

Settled choices. A decision without a recorded reason says so.

## D-001 — Enter the F13 track
Source: user, 2026-11-28 · Decided: 2026-11-28

## D-002 — Also enter the Aikido side track, with constant usage all weekend
Rationale: user notes, docs/AIKIDO_SIDETRACK.md
Source: user, 2026-11-28 · Decided: 2026-11-28

## D-003 — The idea is Body Explained: doctor marks the diagnosis on an F13 diagram, patient explores it at home at their own level
Source: user, docs/F13_TRACK.md · Decided: 2026-11-28

## D-004 — No CI, no commit-review hook, no push pipeline; gate is scripts/gate.sh run locally; push straight to main
Rationale: "yolo ... without push pipeline" (user, 2026-11-28)
Source: user, 2026-11-28 · Decided: 2026-11-28

## D-005 — No approval step for paid calls (F13, LLMs)
Rationale: carried over from the bigberlin harness ("i dont need a gate for paid")
Source: user, 2026-11-27 · Decided: 2026-11-28

## D-006 — Aikido plan: an agent plants realistic security risks, Aikido finds them, we fix them with Aikido tools; many fixes and many tools over time is the win, not the most secure repo
Rationale: "put security risk inside as an agent and we fix it. a lot of fixes, various tool usage from aikido over long time is the winning point. not the most secure" (user, 2026-11-28). Plan: docs/AIKIDO_STRATEGY.md
Source: user, 2026-11-28 · Decided: 2026-11-28

## D-007 — Push as often as possible: every small change is its own commit and push
Rationale: "a lot of pushes if possible" (user, 2026-11-28)
Source: user, 2026-11-28 · Decided: 2026-11-28

## D-008 — Go into medical, not education: the win is a wow effect where nobody has the idea yet
Rationale: "winning when you have wow effect in a place where there is no idea, that's why creative. that's why education is saturated and we are going into medical" (user, relaying what the F13 team said, 2026-11-28)
Rejected: education / edtech: saturated, F13's own examples already cover it (notes/F13.md, animal-cell example)
Source: user, 2026-11-28 · Decided: 2026-11-28

## D-009 — Two modes: a live doctor dashboard during the visit, then exploration mode at home
Rationale: "doctor explaining live to the dashboard, where he can draw around the problems in the svg, then it generates 3d where he can show an example how it looks like, and other side information in the dashboard. and then exploration mode when you take it home" (user, 2026-11-28)
Source: user, 2026-11-28 · Decided: 2026-11-28 · Look: frontend_references/ (equipped room and board)

## D-010 — Live mode runs on the transcript: doctor speaks → live transcript → LLM writes the F13 prompt → F13 SVG → 3D view built from the SVG parts
Rationale: "transcripts to svg (generated prompt for f13 from the live transcript) > then create 3d" (user, 2026-11-28)
Source: user, 2026-11-28 · Decided: 2026-11-28 · Supersedes: the typed diagnosis form as the main input (the form stays as fallback)

## D-011 — Aikido target: 100+ fixed findings in 24h, stretch 200+; a red agent plants, a blue agent fixes, through Aikido's MCP, CLI and dashboard
Rationale: "we have 24h, around 100+ fixed would be perfect" and "agent would all the fixes and other agent makes mistakes", fixing "on the dashboard as well, or if we can access through cli" , then "or if possible we do 200+" (user, 2026-11-28). Scales D-006 from 10 rounds to ~10 batches of ~10. Plan: docs/AIKIDO_STRATEGY.md
Source: user, 2026-11-28 · Decided: 2026-11-28

## D-012 — Four lanes with one owner each: frontend and Aikido (Philipp), F13 to 3D (Artem), transcript to F13 request (Vitor), keys and accounts (Amina)
Rationale: "everyone wants to split the tasks … push everything so each takes their piece and works within it … a doc with everyone's responsibilities, so that our Claudes read it and each works on its own task" (user, 2026-11-28, translated)
Source: user, 2026-11-28 · Decided: 2026-11-28 · Detail: LANES.md

## D-013 — Amina's agent runs the Aikido plant/fix loop overnight in the real app code on main, stretch 300+ fixes
Rationale: user chose "Amina runs the loop", "Real app code", "main" (2026-11-28), over a sandbox folder. Clashes with D-012 lanes (plants touch server/ and web/ owned by other lanes); guarded by the rules in issue #10: demo must run after every fix, no plant open over 60 min, stop planting Sunday 07:00.
Source: user, 2026-11-28 · Decided: 2026-11-28

## D-014 — The pictures-to-3D MVP is a Python service (FastAPI) with a Vite + React viewer: Gemini plans the pictures, F13 Espresso draws them, svg2mesh inflates anatomy into a GLB with one named mesh per part
Rationale: build brief pasted by the user, 2026-11-28. Clash: ARCHITECTURE.md 2.2 names a Node server and human-atlas for 3D; the brief is the more recent instruction, so it wins for this pipeline
Source: user, 2026-11-28 · Decided: 2026-11-28 · Shapes: CONTRACTS.md "Pictures and 3D pipeline"

## D-015 — The F13 key is read from ESPRESSO_API_KEY, falling back to F13_API_KEY
Rationale: the brief names ESPRESSO_API_KEY, .env.example already had F13_API_KEY; both work so nobody's .env breaks
Source: user brief, 2026-11-28 · Decided: 2026-11-28

## D-016 — After F13 draws, Gemini checks each picture and supplies the front-to-back layout of its named parts; our code still builds the geometry, and the depth is marked as estimated
Rationale: "have gemini after the f13 calls to judge and assemble the pieces together in a 3d way", then "yes, do it" (user, 2026-11-28). A side view from F13, where one exists, measures depth and overrides the estimate
Rejected: rebuilding from front, back and side views: F13 keeps no memory between requests, and two back views of the knee came out different from each other and from the front
Source: user, 2026-11-28 · Decided: 2026-11-28 · Shapes: CONTRACTS.md "Checked pictures and estimated depth"

## D-017 — The layout also carries where each cord attaches, a front-to-side name map and a per-row depth profile measured from the F13 side view; Gemini is shown the pictures, and the builder still makes all geometry
Rationale: research on 2026-11-28 (notes/INFLATION_RESEARCH.md, plus a second opinion from the Gemini session): the model was a flat relief from the side, ligaments lay on the surface, and only 4 of 11 knee parts shared a name across views. "go ahead - you are working unsupervised, go for it" (user, 2026-11-28)
Rejected: a learned image-to-3D model or an atlas mesh as the shape source: one fused mesh without our part names, and the F13 drawing would stop being the source of the shapes (D-001)
Rejected after a test on 2026-11-28: depth from a monocular depth model (Depth Anything V2 Small) on F13's `photo: true` image. The photo lies exactly over the SVG, but the per-part order followed how far a part sits inside the outline and how low it is in the frame, not the subject (6 subjects, sample run, not a benchmark)
Source: user, 2026-11-28 · Decided: 2026-11-28 · Shapes: CONTRACTS.md "Anchored cords and measured rows"
