# Platform constraints

<!--
Status: register
Checked against: cef12ea
-->

Vendor facts. VERIFIED has a source link; ASSERTED does not yet.

| Vendor | Fact | Status | Source |
|---|---|---|---|
| F13 | Model natively emits vector graphics, fast; unreleased | ASSERTED | F13 track brief |
| F13 | Unlimited credits during the hackathon; help on Discord | ASSERTED | F13 track brief |
| F13 | API at api.f13.com: `POST /v1/generations` streams SVG as server-sent events; bearer key from app.f13.com, keep it on the server | VERIFIED | https://docs.f13.com |
| F13 | A `diagram` frame lists each part's id (same as in the SVG) with its name | VERIFIED | https://docs.f13.com |
| F13 | 120 requests/min per key, 600 per workspace, 30 s timeout | VERIFIED | https://docs.f13.com |
| F13 | Edits via `parentAssetId` only on models that support it; `f13-illustrative` does not | VERIFIED | https://docs.f13.com |
| F13 | ~1.8 s and ~3 cents per image (docs example values) | ASSERTED | https://docs.f13.com |
| F13 | **Hackathon endpoint is Espresso:** `POST /chat/completions` at `https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1`, model `espresso`, bearer key, one JSON answer, no streaming; call it from the server only | VERIFIED | F13 Espresso API guide (hackathon PDF, 27 Nov) and our own calls through `server/server.mjs` |
| F13 | Espresso takes words and returns one SVG. Nothing is remembered and there is no image input, so a picture cannot be edited, only requested again in other words | VERIFIED | Espresso guide, "Limits" |
| F13 | Espresso diagrams arrive with named groups: `data-part="left-atrium"`, labels as `data-label`. The names follow the words of the request (knee test returned `anterior-cruciate-ligament`, `medial-meniscus`) | VERIFIED | `samples/heart-labelled.svg`, `samples/knee-labelled.svg` |
| F13 | Espresso measured on 28 Nov: about 1 to 3 s per picture over 8 pictures, one took 20 s. Limit 2 requests per second per email; allow up to 300 s; a key lasts 48 h | VERIFIED | our calls with `tools/f13_draw.mjs`; Espresso guide |
| F13 | Espresso options: `labels` and `language` (55 codes) for drawings, `photo` for drawings and diagrams | VERIFIED | Espresso guide, "Request" |
| human-atlas | Bones and the heart are there in detail; there are no cruciate ligaments and no menisci (searched the names in `atlas.json`) | VERIFIED | `public/models/atlas.json` in human-atlas |
| Aikido | Free plan: 2 users, 10 repos, 10 AutoFixes/month; PR Security Review from Basic plan up | VERIFIED | https://www.aikido.dev/pricing |
| Vonage | Verify v2: `POST /v2/verify` with Basic auth (key:secret) returns 202 and a `request_id`; `POST /v2/verify/{id}` with the code returns 200 `completed` | VERIFIED | https://developer.vonage.com/en/api/verify.v2 |
| Vonage | `code_length` 4 to 10, default 4; SMS `to` is E.164 without the plus | VERIFIED | https://developer.vonage.com/en/api/verify.v2 |
| Vonage | 3 wrong codes end the request; a second open request to the same number is refused, so cancel before resend | ASSERTED | Vonage SDK snippets |
| human-atlas | 2,234 meshes, 15 systems, 3,432 named concepts; code MIT | VERIFIED | https://github.com/ashemag/human-atlas |
| BodyParts3D | Anatomy data CC BY 4.0, attribution required | VERIFIED | https://github.com/ashemag/human-atlas |

**Clash to resolve:** the rows about `api.f13.com` (`POST /v1/generations`, streaming, the `diagram` frame, `parentAssetId` edits) describe a different API from the one our hackathon key works on. Our key was issued for Espresso and every call we made went to Espresso. Build against the Espresso rows.

Further F13 detail: notes/F13.md. Aikido: notes/AIKIDO_*.md.
