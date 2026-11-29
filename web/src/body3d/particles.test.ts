import { describe, expect, it } from "vitest";
import { bodyFlight, columnOf, dust, dustBehind, easeEnter, mulberry32, pointProgress, SWEEP_SECONDS, sweepAt } from "./particles";

describe("mulberry32", () => {
  it("gives the same cloud for the same seed", () => {
    const a = mulberry32(7), b = mulberry32(7);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect(first.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(mulberry32(8)()).not.toBe(first[0]);
  });
});

describe("bodyFlight", () => {
  // a 1.7 m line of points from the floor up
  const points = new Float32Array(300);
  for (let i = 0; i < 100; i++) points.set([0, (i / 99) * 1.7, 0], i * 3);
  const column = columnOf(points);
  const flight = bodyFlight(points, column, mulberry32(1));

  it("starts every point inside a column as tall as the body", () => {
    expect(column.minY).toBe(0);
    expect(column.maxY).toBeCloseTo(1.7, 5);
    for (let i = 0; i < 100; i++) {
      expect(flight.from[i * 3 + 1]).toBeGreaterThanOrEqual(0);
      expect(flight.from[i * 3 + 1]).toBeLessThanOrEqual(1.7 * 1.04 + 1e-6);
    }
  });

  it("lets low points leave before high ones, with noise", () => {
    const mean = (from: number, to: number) => Array.from(flight.delay.slice(from, to)).reduce((a, b) => a + b, 0) / (to - from);
    expect(mean(0, 30)).toBeLessThan(mean(70, 100));
    expect(Array.from(flight.delay).every((d) => d >= 0 && d <= 1)).toBe(true);
  });
});

describe("the assemble curve", () => {
  it("is empty at 0 and fully formed at 1 for every delay", () => {
    for (const delay of [0, 0.3, 1]) {
      expect(pointProgress(0, delay)).toBe(0);
      expect(pointProgress(1, delay)).toBe(1);
    }
  });

  it("holds a late point back while an early one is already moving", () => {
    expect(pointProgress(0.2, 0)).toBeGreaterThan(0);
    expect(pointProgress(0.2, 1)).toBe(0);
  });

  it("eases out: most of the way in the first half", () => {
    expect(easeEnter(0.5)).toBeGreaterThan(0.9);
    expect(easeEnter(-1)).toBe(0);
    expect(easeEnter(2)).toBe(1);
  });
});

describe("dust", () => {
  it("stays out in the field and behind the body, never on it", () => {
    const d = dust(300, { minY: 0, maxY: 1.7, cx: 0, cz: 0 }, mulberry32(5));
    for (let i = 0; i < 900; i += 3) {
      expect(Math.abs(d.at[i])).toBeGreaterThanOrEqual(0.75);
      expect(d.at[i + 2]).toBeLessThan(-0.3);
    }
  });
});

describe("dustBehind", () => {
  const d = dustBehind(400, { minY: 0, maxY: 1.7, cx: 0, cz: 0 }, mulberry32(7));

  it("lies behind the body, every speck of it", () => {
    for (let i = 0; i < 1200; i += 3) expect(d.at[i + 2]).toBeLessThanOrEqual(-0.55);
  });

  it("fills the middle of the field, where the far dust never goes", () => {
    let middle = 0;
    for (let i = 0; i < 1200; i += 3) if (Math.abs(d.at[i]) < 0.75) middle++;
    expect(middle).toBeGreaterThan(150);
    for (let i = 0; i < 1200; i += 3) expect(Math.abs(d.at[i])).toBeLessThanOrEqual(1.2);
  });

  it("gives every speck its own seed", () => {
    expect(d.seed).toHaveLength(400);
    expect(new Set(d.seed).size).toBeGreaterThan(390);
  });
});

describe("sweepAt", () => {
  it("goes from the feet to the crown and back, once every SWEEP_SECONDS", () => {
    expect(sweepAt(0)).toBe(0);
    expect(sweepAt(SWEEP_SECONDS / 2)).toBeCloseTo(1);
    expect(sweepAt(SWEEP_SECONDS)).toBeCloseTo(0);
    for (let s = 0; s < 20; s += 0.1) { expect(sweepAt(s)).toBeGreaterThanOrEqual(0); expect(sweepAt(s)).toBeLessThanOrEqual(1); }
  });
});
