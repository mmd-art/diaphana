// Which pre-made animation the live visit plays, chosen from what the doctor has said (D-030, captain
// 2026-11-28): the problem from the transcript route's marks (/api/live/prompt), the treatment from the
// treatment the doctor named and the steps of its hand-written script (D-029). Nothing here draws or writes
// a medical sentence; it only picks among what the knee drag, the stage's movements and the treatment
// scripts already have. Pure, so it can be tested.
import { CALIBRATION, respond, type KneeMode, type Pose } from "../body3d/kneeDrag/drag";
import type { MotionName } from "../body3d/motions";
import type { ViewAngle } from "../body3d/cameraView";
import { parsePlayed, type Choice, type Step } from "./treatment";

export const ACL = "anterior_cruciate_ligament";

/** A pause between two movements of the knee drag, so the eye sees one end before the next begins. */
export const BETWEEN_SECONDS = 0.8;

/**
 * The problem to animate: the knee drag tearing the ACL (healthy, then torn), or one of the stage's own
 * movements on the damaged structure when the doctor talks about something else.
 */
export type ProblemAnimation = { kind: "drag" } | { kind: "motion"; motion: MotionName; part: string };

/** The problem, from the structures the visit calls damaged, newest last. An ACL anywhere among them wins. */
export function problemAnimation(damaged: readonly string[]): ProblemAnimation {
  if (damaged.length === 0 || damaged.includes(ACL)) return { kind: "drag" };
  const part = damaged[damaged.length - 1];
  return { kind: "motion", motion: /meniscus/.test(part) ? "meniscus-load" : "anterior-drawer", part };
}

/**
 * The treatment to play: the reconstruction only, for now (captain, 2026-11-28), with the graft the doctor
 * named. With none named it is shown with the hamstring graft, whose fixation has both a screw and a button.
 */
export function treatmentToPlay(named: Choice | null): Choice {
  const variant = named?.treatment === "acl-reconstruction" && named.variant ? named.variant : "hamstring";
  return { treatment: "acl-reconstruction", variant, heard: named?.heard ?? null };
}

/** Actions that change what the knee shows; the others only light or caption, and the doctor's words do that. */
const DRAWS = new Set(["add_pin", "add_tube", "flex", "compare"]);

/**
 * The steps worth a moment of animation, by index: those that draw a shape, take a structure away, or move
 * the knee. A script with none of them is played whole.
 */
export function animatedSteps(steps: readonly Step[]): number[] {
  const shown = steps.flatMap((s, i) => (s.actions.some((a) => DRAWS.has(a.do) || (a.do === "fade" && !!a.partId)) ? [i] : []));
  return shown.length ? shown : steps.map((_, i) => i);
}

/** The problem as Vitor's knee script tells it (server/treatments/knee.json "chapters"), in this order. */
export const PROBLEM_CHAPTERS = ["what-the-acl-does", "how-it-happened", "why-it-gives-way"] as const;
export type Trigger = "turning" | "landing" | "contact";

/**
 * How the injury happened, when the doctor says it in plain words: the chapter then shows that movement.
 * Unsaid, it stays null and only the steps that hold for every injury are shown.
 */
export function triggerFromText(text: string): Trigger | null {
  const t = text.toLowerCase();
  if (/\b(twist(ed|ing)?|turn(ed|ing)?|pivot(ed|ing)?|chang(e|ed|ing) direction)\b/.test(t)) return "turning";
  if (/\b(land(ed|ing)?|jump(ed|ing)?)\b/.test(t)) return "landing";
  if (/\b(tackl(e|ed)|collision|hit from|blow to)\b/.test(t)) return "contact";
  return null;
}

/** One moment of a part's walk-through: a step of its script, and where it shows. */
export interface Shot {
  /** Index into the script's steps. */
  index: number;
  /**
   * "stage": the see-through knee looks at the step's parts, draws its shapes or plays its movement;
   * "drag": the knee drag shows the shin, torn and giving way or held by the new ligament.
   */
  view: "stage" | "drag";
  mode: KneeMode;
}

/**
 * The chapters' steps as shots. The ACL's place and job play in the stage's knee; the injury and the knee
 * giving way play in the knee drag with the ligament torn, so the shin is seen sliding forward. A
 * comparison with a partial tear, a caption alone and the muscles' marks are not played: the patient's knee
 * is torn, and the doctor's words carry the rest.
 */
export function problemShots(steps: readonly Step[]): Shot[] {
  return steps.flatMap((s, index): Shot[] => {
    const injury = s.actions.some((a) => (a.do === "flex" && a.state === "injury") || (a.do === "compare" && (a as { b?: string }).b === "torn"));
    if (injury) return [{ index, view: "drag", mode: "torn" }];
    if (s.actions.some((a) => a.do === "focus" || (a.do === "flex" && a.state === "healthy"))) return [{ index, view: "stage", mode: "healthy" }];
    return [];
  });
}

/** The treatment's steps as shots: each that draws or moves something in the stage's knee, then the new ligament holding in the drag. */
export function treatmentShots(steps: readonly Step[]): Shot[] {
  if (steps.length === 0) return [];
  const shots: Shot[] = animatedSteps(steps).map((index) => ({ index, view: "stage", mode: "graft" }));
  return [...shots, { index: steps.length - 1, view: "drag", mode: "graft" }];
}

/** Words too common in the scripts and in talk to tell one step from another. */
const COMMON = new Set("that this with from your have will they then there their what when which into over under after about been were because would could should also just like very much more most some them these those here where while knee bone does into only than usually often".split(" "));

/** A sentence's words that can tell steps apart, cut to a short stem so "drilled" meets "drill". */
function stems(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length >= 4 && !COMMON.has(w)).map((w) => w.slice(0, 5)));
}

/**
 * The shot the doctor's sentence has moved on to, or null. Only the next two shots are looked at, so a
 * sentence can skip one step but never jump back or far ahead; it needs two telling words in common with
 * the step's own sentence. Plain rules, read once per sentence.
 */
export function matchShot(text: string, steps: readonly Step[], shots: readonly Shot[], at: number): number | null {
  const said = stems(text);
  let best: { i: number; score: number } | null = null;
  for (let i = at + 1; i <= Math.min(at + 2, shots.length - 1); i++) {
    const step = steps[shots[i].index];
    if (!step) continue;
    let score = 0;
    for (const w of stems(step.text)) if (said.has(w)) score++;
    if (score >= 2 && (!best || score > best.score)) best = { i, score };
  }
  return best?.i ?? null;
}

/** The chapters' steps from the server, in order; empty when they cannot be had. */
export async function problemSteps(trigger: Trigger | null, signal?: AbortSignal): Promise<Step[]> {
  const one = async (chapter: string) => {
    try {
      const q = new URLSearchParams({ pack: "knee", chapter, ...(chapter === "how-it-happened" && trigger ? { trigger } : {}) });
      const res = await fetch(`/api/treatments?${q}`, { signal });
      return res.ok ? (parsePlayed(await res.json())?.steps ?? []) : [];
    } catch {
      return [];
    }
  };
  return (await Promise.all(PROBLEM_CHAPTERS.map(one))).flat();
}

/**
 * Whether a sentence turns the talk to the knee itself, which is when the camera leaves the whole body and
 * moves in (captain, 2026-11-28). A greeting, or the scan named on its own, keeps the whole body in view.
 */
export function talksOfTheKnee(text: string): boolean {
  return /\b(knees?|acl|cruciate|ligaments?|menisc\w*|kneecap|patella|shin ?bone|thigh ?bone)\b/i.test(text);
}

/** Seconds the slider's play takes from one end to the other: slow enough to see where the knee gives. */
export const SCRUB_SECONDS = 6;
/**
 * The knee at slider position `t` (0 to 1): it bends a little first, then the shin is pulled forward evenly
 * along the rest of the track, so a held knee is seen stopping early and a torn one sliding on and twisting.
 * The same bend and pull as the knee drag's own "Show movement" (drag.ts).
 */
export function scrubPose(mode: KneeMode, t: number): Pose {
  const c = CALIBRATION.clamps, at = Math.min(1, Math.max(0, t));
  const pull = Math.max(0, (at - 0.15) / 0.85);
  return respond(mode, { forward: pull * c.forward * 1.3, bend: Math.min(1, at / 0.25) * c.bend * 0.3 });
}

/** What stands in front of a structure from the side it is explained from, and lifts off while it is (captain, 2026-11-28). */
const BLOCKERS: Readonly<Record<string, readonly string[]>> = {
  anterior_cruciate_ligament: ["patella"],
  posterior_cruciate_ligament: ["patella"],
  medial_meniscus: ["patella"],
  lateral_meniscus: ["patella"],
};

/** The structures to lift away so the ones talked about can be seen; never one of those itself. */
export function liftedFor(ids: readonly (string | null | undefined)[]): string[] {
  const about = new Set(ids.filter((id): id is string => !!id));
  return [...new Set([...about].flatMap((id) => BLOCKERS[id] ?? []))].filter((id) => !about.has(id));
}

/**
 * The side a step is best seen from: the graft from the outside, where it runs across the joint; the
 * tunnels, the fixing and a structure pointed at from the front, with what blocks it lifted away. A step
 * that moves the knee frames itself.
 */
export function angleFor(step: Step | undefined): ViewAngle | undefined {
  if (!step) return undefined;
  if (step.actions.some((a) => a.do === "add_tube")) return "outer";
  if (step.actions.some((a) => a.do === "add_pin" || a.do === "focus")) return "front";
  return undefined;
}
