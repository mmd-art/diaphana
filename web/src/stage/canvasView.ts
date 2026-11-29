// Where the overview of all slides is looked at from: a canvas that is panned and zoomed like a board
// (captain, 2026-11-29). `x`, `y` are where the canvas's top left stands in the window onto it, `k` its scale.
export interface Cam { x: number; y: number; k: number }
export interface Size { w: number; h: number }

export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 2.5;
/** Room round the slides when they are fitted. */
const PAD = 28;

const clampK = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));

/** The camera held so that the slides can never be lost: an edge of them comes at most to the middle of the window. */
export function bound(cam: Cam, view: Size, world: Size): Cam {
  const k = clampK(cam.k);
  const w = world.w * k, h = world.h * k;
  return {
    k,
    x: Math.min(view.w / 2, Math.max(view.w / 2 - w, cam.x)),
    y: Math.min(view.h / 2, Math.max(view.h / 2 - h, cam.y)),
  };
}

/** Every slide in the window, centred; never larger than life. */
export function fitAll(view: Size, world: Size): Cam {
  const k = clampK(Math.min((view.w - 2 * PAD) / world.w, (view.h - 2 * PAD) / world.h, 1));
  return { k, x: (view.w - world.w * k) / 2, y: (view.h - world.h * k) / 2 };
}

/**
 * How the overview opens: all of it when it fits at a readable size; otherwise as wide as the window allows
 * from the top, so the first presentation is there to read and the rest is a pan away.
 */
export function opening(view: Size, world: Size, readable = 0.55): Cam {
  const all = fitAll(view, world);
  if (all.k >= readable) return all;
  const k = clampK(Math.min((view.w - 2 * PAD) / world.w, 1));
  return bound({ k, x: (view.w - world.w * k) / 2, y: PAD }, view, world);
}

/** Zoomed by `factor` round the point (px, py) of the window: that point of the canvas stays under it. */
export function zoomAt(cam: Cam, factor: number, px: number, py: number): Cam {
  const k = clampK(cam.k * factor);
  const r = k / cam.k;
  return { k, x: px - (px - cam.x) * r, y: py - (py - cam.y) * r };
}

/** A wheel's turn as a zoom factor: smooth for a trackpad's pinch, a fixed step for a mouse's notch. */
export const wheelFactor = (deltaY: number) => Math.exp(-Math.max(-50, Math.min(50, deltaY)) * 0.006);
