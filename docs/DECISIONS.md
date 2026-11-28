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

## D-011 — Vonage Verify v2 texts the patient a 6-digit code before the visit opens; the routes live in server/verify.mjs inside the no-dependency server
Rationale: the code screen in the prototype has six boxes, so `code_length` is 6; server/server.mjs already set the no-dependency pattern, so no Express
Source: user (Amina), 2026-11-28 · Decided: 2026-11-28
