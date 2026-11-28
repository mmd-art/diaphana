// How the lower leg answers the doctor's drag (?knee=drag). These are hand-written illustration rules, not a
// simulation: a soft stop where the ACL holds, a longer slide with a little inward twist where it is torn
// (docs/FRONTEND.md 3.2b, D-028). Every limit comes from calibration.json, read off the real knee.glb by
// web/tools/knee_drag_calibrate.mjs, so the bones never pass through each other. Nothing here is shown as a number.
import { Matrix4 } from "three";
import calibrationJson from "./calibration.json";

export type KneeMode = "healthy" | "torn" | "graft";
export const MODES: readonly KneeMode[] = ["healthy", "torn", "graft"];
export const MODE_LABEL: Record<KneeMode, string> = { healthy: "Healthy", torn: "Torn", graft: "New ligament" };

/** Where the lower leg stands against the thigh bone, in the pack's own units and radians. */
export interface Pose {
  /** Along the shin's front: forward is positive. */
  slide: number;
  /** Round the shin's long axis: inward is positive. */
  twist: number;
  /** Round the joint: bent back is positive. */
  bend: number;
  /** Towards the medial side. Only present in the injury illustration. */
  buckle?: number;
}
export const REST: Pose = { slide: 0, twist: 0, bend: 0 };

/** What the drag asks for, before the knee answers: how far forward and how far bent. */
export interface DragInput { forward: number; bend: number }

export type Vec3 = [number, number, number];
export interface Calibration {
  pivot: Vec3;
  acl: { femur: Vec3; tibia: Vec3 };
  joint: { line: number; band: number };
  clamps: { bend: number; forward: number; back: number; twist: number };
  tornReach: { bend: number; share: number }[];
}
export const CALIBRATION = calibrationJson as unknown as Calibration;
export const INJURY_SECONDS = 2;
export const INJURY_TEAR_AT = 0.55;
export const INJURY_BUCKLE_LIMIT = CALIBRATION.clamps.twist;

// The named trigger changes the visit's sentence. Every trigger uses the same illustration (D-032).
export function injuryFrame(progress: number): { mode: KneeMode; pose: Pose } {
  const ease = (start: number, end: number) => {
    const t = Math.min(1, Math.max(0, (progress - start) / (end - start)));
    return t * t * (3 - 2 * t);
  };
  const load = ease(0.18, INJURY_TEAR_AT) * (1 - ease(0.63, 1));
  const bend = ease(0, 0.35) * (1 - ease(0.65, 1));
  return {
    mode: progress < INJURY_TEAR_AT ? "healthy" : "torn",
    pose: {
      slide: 0,
      twist: CALIBRATION.clamps.twist * load * 0.45,
      bend: CALIBRATION.clamps.bend * bend * 0.24,
      buckle: INJURY_BUCKLE_LIMIT * load,
    },
  };
}

/**
 * Where a held ACL or graft stops the shin, as a share of the slide the bones allow. Small on purpose: the
 * point is that it stops; the torn knee's slide is exaggerated (the label on the canvas says so).
 */
export const HELD_SHARE = 0.3;
/** Backwards the shin stops early in every mode: only the ACL changes between them (docs/FRONTEND.md 3.2b). */
export const BACK_SHARE = 0.16;

/** A stop that gives softly: grows like `x` at first, never passes `k` (a = k * tanh(x / k)). */
export function softStop(x: number, k: number): number {
  return k > 0 ? k * Math.tanh(x / k) : 0;
}

/** The share of the forward slide and twist the torn shin may reach at this bend, from the calibration. */
export function tornShare(bend: number, cal: Calibration = CALIBRATION): number {
  const r = cal.tornReach;
  if (!r.length) return 0;
  if (bend <= r[0].bend) return r[0].share;
  for (let i = 1; i < r.length; i++) {
    if (bend <= r[i].bend) {
      const u = (bend - r[i - 1].bend) / (r[i].bend - r[i - 1].bend);
      return r[i - 1].share + u * (r[i].share - r[i - 1].share);
    }
  }
  return r[r.length - 1].share;
}

/** The knee's answer to a drag in each mode. Healthy and New ligament stop softly; Torn slides on and twists. */
export function respond(mode: KneeMode, input: DragInput, cal: Calibration = CALIBRATION): Pose {
  const c = cal.clamps;
  const bend = Math.max(0, softStop(Math.max(0, input.bend), c.bend));
  if (input.forward <= 0) return { slide: softStop(input.forward, c.back * BACK_SHARE), twist: 0, bend };
  if (mode !== "torn") return { slide: softStop(input.forward, c.forward * HELD_SHARE), twist: 0, bend };
  const reach = c.forward * tornShare(bend, cal);
  const slide = softStop(input.forward, reach);
  // The twist grows with the slide, so the shin turns inward as it gives way, never on its own.
  return { slide, twist: reach > 0 ? c.twist * (slide / c.forward) : 0, bend };
}

/** How tight the ACL or graft is drawn, 0 to 1: nearly 1 when the shin sits on its stop. */
export function tension(mode: KneeMode, pose: Pose, cal: Calibration = CALIBRATION): number {
  if (mode === "torn" || pose.slide <= 0) return 0;
  return Math.min(1, pose.slide / (cal.clamps.forward * HELD_SHARE));
}

/** Every axis kept inside what the calibration allows, whatever is asked (replays, rounding, a spring's overshoot). */
export function clampPose(p: Pose, cal: Calibration = CALIBRATION): Pose {
  const c = cal.clamps;
  const lim = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const share = tornShare(p.bend, cal);
  return {
    slide: lim(p.slide, -c.back * BACK_SHARE, c.forward * share),
    twist: lim(p.twist, 0, c.twist * share),
    bend: lim(p.bend, 0, c.bend),
    ...(p.buckle === undefined ? {} : { buckle: lim(p.buckle, 0, INJURY_BUCKLE_LIMIT) }),
  };
}

/**
 * The lower leg's transform: slide along the shin's front, twist inward round its long axis, then bend round
 * the pivot. The model's medial side is -x (the medial meniscus sits there), so inward turns the front towards -x.
 */
export function lowerMatrix(p: Pose, cal: Calibration = CALIBRATION, out = new Matrix4()): Matrix4 {
  const [x, y, z] = cal.pivot;
  return out
    .makeTranslation(x, y, z)
    .multiply(new Matrix4().makeRotationZ(-(p.buckle ?? 0)))
    .multiply(new Matrix4().makeRotationX(p.bend))
    .multiply(new Matrix4().makeRotationY(-p.twist))
    .multiply(new Matrix4().makeTranslation(0, 0, p.slide))
    .multiply(new Matrix4().makeTranslation(-x, -y, -z));
}

/** How much a point of a structure that spans the joint follows the lower leg: 0 above the band, 1 below it. */
export function spanWeight(y: number, cal: Calibration = CALIBRATION): number {
  const { line, band } = cal.joint;
  const t = Math.min(1, Math.max(0, (line + band / 2 - y) / band));
  return t * t * (3 - 2 * t);
}

/** One step of a critically damped spring that brings the pose back to rest after the doctor lets go. */
export function springBack(p: Pose, v: Pose, dt: number, omega = 11): { pose: Pose; vel: Pose } {
  const pose = { ...p }, vel = { ...v };
  for (const k of ["slide", "twist", "bend"] as const) {
    const a = -2 * omega * vel[k] - omega * omega * pose[k];
    vel[k] += a * dt;
    pose[k] += vel[k] * dt;
  }
  return { pose, vel };
}

export function atRest(p: Pose, eps = 1e-4): boolean {
  return Math.abs(p.slide) < eps * 0.1 && Math.abs(p.twist) < eps && Math.abs(p.bend) < eps && Math.abs(p.buckle ?? 0) < eps;
}

/** Seconds "Show movement" takes. */
export const SHOW_SECONDS = 3.2;

/**
 * The drag "Show movement" plays, for when dragging is awkward: the knee bends a little, the shin is pulled
 * forward hard enough to reach its stop, held, and let go. Ends at rest.
 */
export function showInput(t: number, cal: Calibration = CALIBRATION): DragInput {
  const s = Math.min(1, Math.max(0, t / SHOW_SECONDS));
  const ease = (a: number, b: number) => {
    const u = Math.min(1, Math.max(0, (s - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const on = ease(0.05, 0.35) * (1 - ease(0.72, 0.95));
  const bent = ease(0, 0.2) * (1 - ease(0.8, 1));
  return { forward: on * cal.clamps.forward * 2.5, bend: bent * cal.clamps.bend * 0.3 };
}
