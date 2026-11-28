// Fixed movements of the open knee, for explaining (D-028). The pack is rigid meshes with no joints, so a
// movement moves the lower leg as one group against the thigh. They are illustrations: the amounts below
// show what happens, they are not measurements of anyone's knee. The screen carries no label saying so
// (D-031); the docs do (docs/FRONTEND.md 3.2b).

export type FixedMotionName = "knee-bend" | "anterior-drawer" | "meniscus-load";
export type MotionName = FixedMotionName | "acl-injury";
/** Where a structure belongs when the joint moves: with the thigh, with the lower leg, or across the joint. */
export type JointSide = "upper" | "lower" | "across";

/** One moment of a movement. */
export interface MotionFrame {
  /** How far the lower leg is bent back round the joint, in radians. */
  bend: number;
  /** How far the lower leg has slid forward, in metres. */
  slide: number;
  /** How far the thigh bone has pressed down, in metres. */
  press: number;
  /** 0-1: how strongly the menisci light up. */
  glow: number;
  /** 0-1: how far what runs across the joint steps back, because a rigid mesh cannot bend with it. */
  hush: number;
}

interface Motion { seconds: number; bend: number; slide: number; press: number; glow: boolean; hush: boolean; fromSide: boolean }
/** Each movement goes there and back in `seconds`, and is played LOOPS times. */
export const MOTIONS: Record<FixedMotionName, Motion> = {
  // The knee bends about 60 degrees.
  "knee-bend": { seconds: 2.8, bend: Math.PI / 3, slide: 0, press: 0, glow: false, hush: true, fromSide: true },
  // Shin and calf bone slide about 8 mm forward under the thigh and back: what the torn ligament no longer stops.
  "anterior-drawer": { seconds: 2.4, bend: 0, slide: 0.008, press: 0, glow: false, hush: false, fromSide: true },
  // The thigh bone presses down on the menisci, which light up under the load.
  "meniscus-load": { seconds: 2.4, bend: 0, slide: 0, press: 0.004, glow: true, hush: false, fromSide: false },
};
export const MOTION_LOOPS = 2;

/** How long a whole play takes, in seconds. */
export function motionSeconds(name: FixedMotionName): number {
  return MOTIONS[name].seconds * MOTION_LOOPS;
}

/**
 * Only bones, cartilage and menisci move as solid things. Everything else runs across the joint: ligaments,
 * tendons, muscles, vessels and nerves, and the kneecap with its cartilage, which glides in a way this does not show.
 */
export function jointSide(id: string, group: string): JointSide {
  if (group === "meniscus") return "lower";
  if (group !== "bone" && group !== "cartilage") return "across";
  if (/patell/.test(id)) return "across";
  if (/femur|femoral/.test(id)) return "upper";
  if (/tibia|fibula/.test(id)) return "lower";
  return "across";
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The movement at `t`, 0 to 1 over the whole play. It starts and ends at rest and passes rest between the
 * loops, so it can be played again without a jump. `still` is for reduced motion: no movement, the furthest
 * point of the movement shown as one still picture for the middle of the play.
 */
export function motionFrame(name: FixedMotionName, t: number, still = false): MotionFrame {
  const m = MOTIONS[name], at = Math.min(1, Math.max(0, t));
  const loop = (at * MOTION_LOOPS) % 1;
  const amount = still ? (at > 0.1 && at < 0.9 ? 1 : 0) : at >= 1 ? 0 : 0.5 - 0.5 * Math.cos(2 * Math.PI * loop);
  // What runs across the joint steps back once for the whole play, not with every loop.
  const whole = still ? amount : smooth(0, 0.12, at) * (1 - smooth(0.88, 1, at));
  return { bend: m.bend * amount, slide: m.slide * amount, press: m.press * amount, glow: m.glow ? amount : 0, hush: m.hush ? whole : 0 };
}
