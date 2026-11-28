// "What happens next" on the stage: which treatment the doctor named, its steps from the server, and what
// the 3D knee shows for the step that is up (D-028 chapter 3, D-029). The steps are written by hand from
// public sources and come from GET /api/treatments (docs/CONTRACTS.md "Treatment scripts"); nothing here
// writes a medical sentence. Pure functions, so they can be tested.
import { KNEE_IDS, partOf } from "../body3d/atlas";
import type { ImplantAsk } from "../body3d/implants";
import type { MotionName } from "../body3d/motions";

export type TreatmentId = "acl-reconstruction" | "acl-rehabilitation" | "tibial-nail";
export type GraftId = "hamstring" | "patellar-tendon";

/** What the doctor chose, by button or by saying it. `heard` is the sentence that said it, when one did. */
export interface Choice { treatment: TreatmentId; variant: GraftId | null; heard: string | null }

/** One quoted source of a sentence. */
export interface Claim { id: string; publisher: string; title: string; year: number | null; url: string; quote: string }
export interface Action { do: string; id?: string; partId?: string; group?: string; kind?: string; in?: string; role?: string; state?: string; motion?: string }
export interface Step {
  id: string;
  text: string;
  /** Knee structures the sentence is about, by the pack manifest's ids. */
  partIds: string[];
  actions: Action[];
  claims: Claim[];
  /** Set on a step that belongs to one graft only. */
  variant: string | null;
  /** That surgeons do this step differently, with its own source. */
  varies: { text: string; claims: Claim[] } | null;
}
export interface Played {
  id: string;
  kind: string;
  title: string;
  summary: string;
  reviewed: boolean;
  steps: Step[];
  /** What the patient weighs: not steps to animate. */
  tradeoffs: Step[];
}

export const TREATMENTS: { id: TreatmentId; label: string }[] = [
  { id: "acl-reconstruction", label: "Reconstruction" },
  { id: "acl-rehabilitation", label: "Rehabilitation" },
];
export const GRAFTS: { id: GraftId; label: string }[] = [
  { id: "hamstring", label: "Hamstring tendon" },
  { id: "patellar-tendon", label: "Patellar tendon" },
];

const SURGERY = /\b(reconstruct\w*|graft\w*|new ligament|replace\w* (the|your|that) (ligament|acl)|operat\w+|surgery|surgical)\b/i;
const REHAB = /\b(physio\w*|physical therapy|rehab\w*|strengthen\w*|exercise programme|exercise program)\b/i;
/** "no surgery", "without an operation", "does not need surgery", "instead of surgery": surgery named in order to rule it out. */
const NO_SURGERY = /\b(no|not|n't|without|avoid\w*|instead of|rather than|hold off on)\b[^.!?]{0,40}\b(surgery|surgical|operat\w+|reconstruct\w*)\b/i;
const HAMSTRING = /\bhamstring\w*\b[^.!?]{0,24}\b(tendon|graft)\b|\b(graft|tendon)\b[^.!?]{0,40}\bhamstring/i;
const PATELLAR = /\b(patellar|kneecap|knee cap)\b[^.!?]{0,16}\b(tendon|graft)\b|\bbone[- ]patellar\b/i;

/**
 * The treatment a sentence of the doctor names, or null. Plain rules, like the ones that mark structures
 * (body3d/findings.js): they answer at once and guess nothing. A graft is only taken when the sentence
 * names one; a sentence that only names a graft changes the graft of a reconstruction already chosen.
 * Surgery named in order to rule it out is not a choice of surgery (D-028: the app never picks a treatment
 * the doctor did not).
 */
export function treatmentFromText(text: string, current: Choice | null = null): Choice | null {
  const graft: GraftId | null = HAMSTRING.test(text) ? "hamstring" : PATELLAR.test(text) ? "patellar-tendon" : null;
  const ruledOut = NO_SURGERY.test(text);
  if (SURGERY.test(text) && !ruledOut) {
    return { treatment: "acl-reconstruction", variant: graft ?? (current?.treatment === "acl-reconstruction" ? current.variant : null), heard: text };
  }
  if (graft && current?.treatment === "acl-reconstruction" && !ruledOut) return { treatment: "acl-reconstruction", variant: graft, heard: text };
  if (!REHAB.test(text)) return null;
  // Physiotherapy also follows an operation: once a reconstruction is chosen, only ruling surgery out changes it.
  if (current?.treatment === "acl-reconstruction" && !ruledOut) return null;
  return { treatment: "acl-rehabilitation", variant: null, heard: text };
}

const str = (x: unknown): string => (typeof x === "string" ? x : "");
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" ? (x as Record<string, unknown>) : {});
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

function claimsOf(json: unknown): Claim[] {
  return list(json).flatMap((c) => {
    const o = obj(c), url = str(o.url), quote = str(o.quote).trim();
    // A source is shown as a link: only an https page with the words it is quoted for.
    if (!/^https:\/\//.test(url) || !quote) return [];
    return [{ id: str(o.id), publisher: str(o.publisher), title: str(o.title), year: typeof o.year === "number" ? o.year : null, url, quote }];
  });
}

function stepsOf(json: unknown): Step[] {
  return list(json).flatMap((s) => {
    const o = obj(s), text = str(o.text).trim(), claims = claimsOf(o.claims);
    // A sentence with no source is never shown (D-029).
    if (!text || claims.length === 0) return [];
    const varies = obj(o.varies), variesClaims = claimsOf(varies.claims);
    return [{
      id: str(o.id),
      text,
      partIds: list(o.partIds).map(str).filter((id) => KNEE_IDS.has(id)),
      actions: list(o.actions).map((a) => obj(a) as unknown as Action).filter((a) => typeof a.do === "string"),
      claims,
      variant: str(o.variant) || null,
      varies: str(varies.text).trim() && variesClaims.length ? { text: str(varies.text).trim(), claims: variesClaims } : null,
    }];
  });
}

/** One treatment as GET /api/treatments answers it. null when it has no step that can be shown. */
export function parsePlayed(json: unknown): Played | null {
  const o = obj(json), steps = stepsOf(o.steps);
  if (steps.length === 0) return null;
  return { id: str(o.id), kind: str(o.kind), title: str(o.title), summary: str(o.summary), reviewed: obj(o.review).status === "reviewed", steps, tradeoffs: stepsOf(o.tradeoffs) };
}

/**
 * The steps to show for a choice. Without a graft the steps and trade-offs of one graft only are left out:
 * the stage shows how the graft is taken once the doctor has said which.
 */
export function stepsFor(played: Played, choice: Choice): Played {
  if (choice.variant) return played;
  return { ...played, steps: played.steps.filter((s) => !s.variant), tradeoffs: played.tradeoffs.filter((s) => !s.variant) };
}

export async function treatmentFor(choice: Choice, signal?: AbortSignal): Promise<Played | null> {
  try {
    const query = new URLSearchParams({ pack: "knee", treatment: choice.treatment, ...(choice.variant ? { variant: choice.variant } : {}) });
    const res = await fetch(`/api/treatments?${query}`, { signal });
    if (!res.ok) return null;
    const played = parsePlayed(await res.json());
    return played && stepsFor(played, choice);
  } catch {
    return null;
  }
}

/** What the 3D knee shows for one step: the shapes drawn so far, what is gone, what is lit, where the camera looks, and a movement to play. */
export interface Picture { implants: ImplantAsk[]; gone: string[]; lit: string[]; look: string[]; motion: MotionName | null }

const NOTHING: Picture = { implants: [], gone: [], lit: [], look: [], motion: null };

/**
 * The picture for step `index` of `steps`. Shapes and removals add up from the first step to this one, so a
 * step back takes away what the later step drew; what is lit and what moves belong to this step alone. An
 * action the stage cannot draw (`move`, a comparison it has no movement for) is skipped: the sentence still shows.
 */
export function pictureOf(steps: readonly Step[], index: number): Picture {
  const step = steps[index];
  if (!step) return NOTHING;
  const implants = new Map<string, ImplantAsk>(), gone = new Set<string>();
  for (const s of steps.slice(0, index + 1)) {
    for (const a of s.actions) {
      if (a.do === "add_tube" && a.id) implants.set(a.id, { id: a.id, kind: "graft" });
      if (a.do === "add_pin" && a.id && (a.in === "femur" || a.in === "tibia")) implants.set(a.id, { id: a.id, kind: a.role === "tunnel" ? "tunnel" : a.role === "button" ? "button" : "screw", bone: a.in });
      if (a.do === "fade" && a.partId && KNEE_IDS.has(a.partId)) gone.add(a.partId);
    }
  }
  const named = step.partIds.filter((id) => !gone.has(id));
  // A bone lit solid hides the joint it holds and the tunnels drawn inside it, so a bone is looked at, never lit.
  const soft = named.filter((id) => partOf("knee", id)?.group !== "bone");
  let motion: MotionName | null = null;
  for (const a of step.actions) {
    if (a.do === "flex" && a.state === "healthy") motion = "knee-bend";
    if (a.do === "compare" && a.motion === "forward-slide") motion = "anterior-drawer";
  }
  return { implants: [...implants.values()], gone: [...gone], lit: soft, look: soft.length ? soft : named, motion };
}

/** Seconds a step stays up while the treatment plays by itself: time to read two sentences and see the shape arrive. */
export const STEP_SECONDS = 7;

/** "NHS, 2025": where a sentence comes from, as short as a link can be. */
export const sourceLabel = (c: Claim) => (c.year ? `${c.publisher}, ${c.year}` : c.publisher);
