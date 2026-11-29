import { describe, expect, it } from "vitest";
import { MAX_ZOOM, MIN_ZOOM, bound, fitAll, opening, wheelFactor, zoomAt } from "./canvasView";

const view = { w: 1200, h: 700 };

describe("the overview's canvas", () => {
  it("fits every slide in the window, centred, never larger than life", () => {
    const small = fitAll(view, { w: 600, h: 300 });
    expect(small).toEqual({ k: 1, x: 300, y: 200 });
    const big = fitAll(view, { w: 2288, h: 1400 });
    expect(big.k).toBeCloseTo((700 - 56) / 1400);
    expect(big.x + 2288 * big.k / 2).toBeCloseTo(600);
  });

  it("opens readable: a tall canvas is fitted to the width from the top, not shrunk to a stamp", () => {
    const cam = opening(view, { w: 1150, h: 2600 });
    expect(cam.k).toBeCloseTo((1200 - 56) / 1150);
    expect(cam.y).toBe(28);
  });

  it("zooms round the pointer: the point under it stays under it", () => {
    const cam = { x: 100, y: 50, k: 1 };
    const z = zoomAt(cam, 2, 400, 300);
    expect(((400 - z.x) / z.k)).toBeCloseTo((400 - cam.x) / cam.k);
    expect(((300 - z.y) / z.k)).toBeCloseTo((300 - cam.y) / cam.k);
  });

  it("holds the zoom between its limits", () => {
    expect(zoomAt({ x: 0, y: 0, k: 1 }, 100, 0, 0).k).toBe(MAX_ZOOM);
    expect(zoomAt({ x: 0, y: 0, k: 1 }, 0.001, 0, 0).k).toBe(MIN_ZOOM);
  });

  it("never lets the slides leave the window", () => {
    const world = { w: 1150, h: 1400 };
    expect(bound({ x: 5000, y: 5000, k: 1 }, view, world)).toEqual({ k: 1, x: 600, y: 350 });
    expect(bound({ x: -5000, y: -5000, k: 1 }, view, world)).toEqual({ k: 1, x: 600 - 1150, y: 350 - 1400 });
  });

  it("reads a wheel's pinch as a smooth zoom, in on a pull and out on a push", () => {
    expect(wheelFactor(-10)).toBeGreaterThan(1);
    expect(wheelFactor(10)).toBeLessThan(1);
    expect(wheelFactor(-1000)).toBeCloseTo(wheelFactor(-50));
  });
});
