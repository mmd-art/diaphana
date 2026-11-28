// Where the camera stands to show a few structures of an open region together: the question a patient asks
// at home is about one ligament, or the muscles above the joint, and the picture has to go there. Kept apart
// from three.js so the rule can be tested.

export interface FocusInput {
  /** The box around the structures: [min x, y, z, max x, y, z] in metres. */
  box: readonly number[];
  /** The middle of the open region and its size in metres, or null when no region is open. */
  region: { focus: readonly number[]; radius: number } | null;
  /** The direction the picture is looked at from so far: a unit vector from what is looked at to the camera. */
  from: readonly number[];
  /** How far off the camera stands when the whole region is the picture; it never stands farther off than that. */
  farthest: number;
  /** tan of half the vertical field of view, the canvas's width over its height, and the share of its width that is free. */
  tan: number;
  aspect: number;
  free: number;
  /** The share of the view's height and of its free width the structures may take, when they are to fill the picture (the take-home's knee). */
  fill?: { tall: number; wide: number };
}

/** The structures take about this share of the view's height and of its free width: what lies round them stays in the picture. */
const TALL = 0.42;
const WIDE = 0.5;
/** Never nearer than this share of the region's own framing: a small ligament still sits in a joint one can recognise. */
const NEAREST = 0.42;
/** How far the camera goes round to the side a structure lies on, once it lies well off the region's middle. */
const SWING = 0.8;

/**
 * The camera looks at the middle of the structures, near enough that they are the picture. A structure off
 * the middle of the region (the muscles behind the knee, a ligament on its outer side) is looked at from
 * its own side, so it is not hidden behind the joint; one in the middle keeps the region's own view.
 */
export function focusPose(v: FocusInput): { at: number[]; look: number[] } {
  const lo = v.box.slice(0, 3), hi = v.box.slice(3, 6);
  const look = lo.map((x, k) => (x + hi[k]) / 2);
  const size = Math.max(0.02, Math.hypot(...hi.map((x, k) => x - lo[k])));
  const tall = v.fill?.tall ?? TALL, wide = v.fill?.wide ?? WIDE;
  const fit = Math.max(size / tall / (2 * v.tan), size / wide / (2 * v.tan * v.aspect * v.free));
  const depth = Math.min(v.farthest, Math.max(fit, v.farthest * NEAREST));
  let dir = [...v.from];
  if (v.region) {
    // Sideways only: how high a structure lies moves the picture, it does not turn it.
    const off = [look[0] - v.region.focus[0], 0, look[2] - v.region.focus[2]];
    const far = Math.hypot(...off);
    const pull = SWING * Math.min(1, far / (v.region.radius * 0.6));
    if (far > 1e-6) dir = dir.map((x, k) => x + (off[k] / far) * pull);
  }
  const len = Math.hypot(...dir) || 1;
  return { look, at: look.map((x, k) => x + (dir[k] / len) * depth) };
}
