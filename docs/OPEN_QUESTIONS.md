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

## Q-011 — Which demo diagnoses can the 3D body actually show?
Known: human-atlas has no cruciate ligaments and no menisci, so the ACL example lights up nothing in 3D; the heart (chambers, valves, coronary arteries) and the bones are all there (PLATFORM_CONSTRAINTS.md). `prototype/heart.json` currently packs the heart only.
Settles it: pick the three or four demo diagnoses and search each structure name in `atlas.json` before building on it
Who: team · Opened: 2026-11-28 · Blocks: the live demo script

## Q-012 — How fast does Aikido rescan after a push, and can agents list findings without the dashboard (MCP or CLI)?
Settles it: after the owner connects Aikido (issue #10, Step 0), push one plant, time until it shows in the feed; try `/aikido:setup` and `aikido-api-client` and see what each returns
Known (28/11, 16:34 CET): a scan started through the REST API (`POST /repositories/code/3952086/scan` with SAST, IaC and secrets on) finished in about 5 s and its findings were in `GET /open-issue-groups` straight away (5 open went to 9, four new dependency CVEs). A push alone does not rescan quickly: main was pushed at 16:15 CET and the repo's last scan was still 15:15 CET 18 minutes later. So the agents trigger a REST scan after every push instead of waiting. Still to measure: whether a planted SAST finding shows on the first REST scan after its push, and what the MCP tools return.
Who: Aikido side track · Opened: 2026-11-28 · Blocks: batch size for D-011

## Q-013 — The pictures-to-3D pipeline (D-014) sits outside the lanes: it is Python in `backend/` and `frontend/` on branch `mvp-pictures-3d`, while LANES.md gives F13 to 3D to Artem in `server/` and `web/`. Merge it, port it, or keep it as a side demo?
Known: it makes 3D from any F13 picture, including knee ligaments, which the anatomy data lacks (Q-011). It touches no lane-owned code, but the branch edits shared files (README.md, `.env.example`, CONTRACTS.md, `scripts/gate.sh`)
Settles it: Vitor and Artem decide; until then it stays on its branch and is not merged into main
Who: Vitor, Artem · Opened: 2026-11-28 · Blocks: merging the branch
