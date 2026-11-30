<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/lockup-on-dark.svg">
  <img src="docs/brand/lockup-on-light.svg" width="320" alt="Diaphana">
</picture>

**Explain MRI findings with interactive 3D anatomy.**

Built at Big Berlin Hack 2026 for the Wildcard (Open Innovation) and Aikido tracks.

</div>

Diaphana helps a doctor explain an injury and its treatment during a visit. The doctor talks, and a 3D model of the body follows along, zooming in on the part being discussed. After the visit the patient gets a take-home page on their phone with illustrated slides, read-aloud narration and a place to ask questions about their own visit.

## How a visit works

1. **Upload an MRI.** The doctor drops in a knee or lower-back scan, and a reader suggests what it sees.
2. **Live visit.** The doctor explains the problem and then the treatment. Speech is transcribed and the 3D stage moves to the matching anatomy.
3. **Hand over.** The doctor hands the visit to the patient, protected by a PIN (and optionally an SMS code).
4. **Take-home.** The patient replays the explanation and asks follow-up questions, answered from their visit and trusted medical sources.

## Before you run it: API keys

**The full demo only works with all partner keys in place.** Copy [`.env.example`](.env.example) to `.env` and fill in every key below. Without them, voice transcription, narration, take-home answers and SMS stay off, and you can only click through the built-in sample visit.

| Key | Service | What it powers |
| --- | --- | --- |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Google DeepMind (Gemini) | Transcribes doctor and patient speech, moves the live stage to the right anatomy, writes visit summaries and answers patient questions. |
| `GRADIUM_API_KEY` | Gradium | Reads the take-home narration and spoken answers aloud. |
| `TAVILY_API_KEY` | Tavily | Looks up background on allowlisted medical sites and links them in answers. |
| `VONAGE_API_KEY`, `VONAGE_API_SECRET` | Vonage | Sends the SMS code at handover. Also set `STAGE_TAKEHOME_2FA=1`, otherwise the handover uses only the sample PIN. |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | ClickHouse | Stores visit metadata and what the patient explored on the take-home page. |
| `ESPRESSO_API_KEY` / `F13_API_KEY` | F13 Espresso | Generates SVG diagrams through `/api/diagram`. The main take-home uses bundled illustrations. |
| `AIKIDO_TOKEN` | Aikido | Zen runtime protection when the server runs through `npm --prefix server start`. |

`.env.example` explains the remaining optional settings (rate limits, proxy, remote knee reader). Never commit `.env`.

## Run the demo

You need Node.js 24 (the version in the [Docker image](Dockerfile)). From the repository root:

```sh
cp .env.example .env    # then fill in the keys above
npm --prefix web ci
npm --prefix web run build
node server/server.mjs
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787) and follow the sample patient, Lukas:

1. Under **Last runs**, choose **Knee** to open Lukas's sample MRI.
2. Select **Start live visit**, then **Show the problem**. Scrub the timeline, or use the side panel to pull the knee apart and hide layers.
3. Select **Next: treatment** to see the ACL reconstruction, then **Finish visit**.
4. Choose **Hand over to Lukas**, enter the sample PIN `481729` and select **Open**. Browse the slides and try a suggested question.

Choose **Lower back** on the home screen for a second example with a lumbar spine. For frontend development, run `npm --prefix web run dev` next to the server and open [http://127.0.0.1:5173](http://127.0.0.1:5173).

## Screenshots

| **1. MRI upload** | **2. Sample knee MRI and patient profile** |
| :---: | :---: |
| ![Home screen with 3D body and MRI upload](docs/screenshots/01_home.png) | ![Patient profile with 3D body and knee MRI slices](docs/screenshots/03_profile.png) |
| **3. ACL injury and instability** | **4. ACL reconstruction** |
| ![3D knee showing the ACL tear and live transcript](docs/screenshots/04_live_problem.gif) | ![ACL reconstruction with a timeline and anatomy panel](docs/screenshots/05_live_treatment.gif) |
| **5. Take-home slides and questions** | **6. Lumbar spine example** |
| ![Take-home slides alongside interactive 3D anatomy](docs/screenshots/06_takehome.gif) | ![Lumbar spine view showing a sample herniated disc and nerve root](docs/screenshots/07_spine_3d.png) |

## MRI readers (optional)

The sample visits run without these. You only need them to upload your own scans.

- **Knee:** accepts `.npy` and `.pck` volumes, shows the slices and highlights suggested findings. Set up with `sh mri/knee/setup.sh`.
- **Lower back:** accepts `.mha`, `.nii` and `.nii.gz`, runs the spine reader and then opens the built-in lower-back visit. Set up with `bash mri/spine/setup.sh --segmenter` if you need automatic outlines.

Both need [uv](https://docs.astral.sh/uv/) and Python 3.12. The [knee](mri/knee/README.md) and [spine](mri/spine/README.md) guides cover downloads, sample scans and command-line use. With Gemini configured, the upload can also send up to three preview slices to Gemini to check the body region.

| Reader | Tested on | Result |
| --- | --- | --- |
| Knee ACL, 8-model ConvNeXt ensemble | 757 held-out KneeMRI cases | **0.891 AUC** for injured versus healthy. At the demo thresholds it caught 43 of 44 complete ruptures and missed 52 of 138 partial tears. |
| Lumbar spine, geometry-based reader | Five-fold SPIDER cross-validation, 159 patients, dataset outlines | **0.877 AUC per disc** for herniation. For patients with one herniated level, it ranked that level first in 29 of 44 cases and in the top two in 41 of 44. |

The spine numbers use expert outlines from the dataset. How the readers do with automatic outlines or with scans from other hospitals is untested. See [MODEL_ACCURACY.md](docs/MODEL_ACCURACY.md) for the method, the alternatives we tried and the limits.

## Security (Aikido side track)

Aikido scans this repository and opened dependency AutoFix PRs during the hackathon. During the event, one agent planted known vulnerabilities and another fixed them, with Aikido as the detector; every round is logged in [docs/AIKIDO_SIDETRACK.md](docs/AIKIDO_SIDETRACK.md). The capture below shows zero open issues on `main`.

![Aikido repository view for Diaphana's main branch showing zero open issues](docs/screenshots/08_aikido_main.png)

## Project layout

- [`web/`](web/): the React, TypeScript and Three.js app.
- [`server/`](server/): Node HTTP API that also serves the built app.
- [`mri/`](mri/): Python scan readers.
- [`docs/`](docs/README.md): design notes, decisions, [API contracts](docs/CONTRACTS.md) and [asset attribution](docs/ATTRIBUTION.md).

The home screen links to a `/waitlist` page that stores signups in SQLite (`WAITLIST_DB`, default `data/waitlist/signups.sqlite`).

Run `scripts/gate.sh` for the repository checks and `npm --prefix web test` for the web tests.

## Disclaimer

Diaphana is a hackathon prototype for explanation and research, not a medical device. The animations are illustrations, and the scan readers and generated answers would need clinical review before any use in care. Use only sample data or properly licensed public scans.
