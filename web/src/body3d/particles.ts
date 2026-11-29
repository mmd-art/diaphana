// The numbers behind the particle intro, kept apart from three.js so they can be tested: where each point
// starts and when it leaves (docs/FRONTEND.md 6.2, frontend_references/17-19).

/** Whole assemble in seconds (1.4-2.0), of which the first third is the points leaving one after another (0-0.6 s). */
export const ASSEMBLE_SECONDS = 1.8;
export const DELAY_SHARE = 1 / 3;

/** Small seeded generator: the cloud looks the same on every load, so a demo take can be repeated. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rand: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}

export interface Column { minY: number; maxY: number; cx: number; cz: number }

/** The tall box the points fly in from: as high as the body, centred on it. */
export function columnOf(points: Float32Array): Column {
  let minY = Infinity, maxY = -Infinity, sx = 0, sz = 0;
  for (let i = 0; i < points.length; i += 3) {
    sx += points[i];
    sz += points[i + 2];
    if (points[i + 1] < minY) minY = points[i + 1];
    if (points[i + 1] > maxY) maxY = points[i + 1];
  }
  const n = Math.max(1, points.length / 3);
  return { minY, maxY, cx: sx / n, cz: sz / n };
}

export interface FlightBuffers {
  /** Start of the flight: random in the column, wider sideways than deep. */
  from: Float32Array;
  /** 0-1 share of the leaving window; low points leave first, with noise, so the body builds upwards. */
  delay: Float32Array;
  /** 0-1 per point, for size and drift so no two points move alike. */
  seed: Float32Array;
}

export function bodyFlight(points: Float32Array, column: Column, rand: () => number): FlightBuffers {
  const n = points.length / 3;
  const from = new Float32Array(n * 3);
  const delay = new Float32Array(n);
  const seed = new Float32Array(n);
  const height = Math.max(1e-6, column.maxY - column.minY);
  for (let i = 0; i < n; i++) {
    from[i * 3] = column.cx + gauss(rand) * 0.24;
    from[i * 3 + 1] = column.minY + rand() * height * 1.04;
    from[i * 3 + 2] = column.cz + gauss(rand) * 0.11;
    delay[i] = Math.min(1, 0.7 * ((points[i * 3 + 1] - column.minY) / height) + 0.3 * rand());
    seed[i] = rand();
  }
  return { from, delay, seed };
}

export interface DustBuffers { at: Float32Array; seed: Float32Array }

/** Faint dust far out in the field, as background atmosphere (docs/FRONTEND.md 4): never on or around the body. */
export function dust(count: number, column: Column, rand: () => number): DustBuffers {
  const at = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const midY = (column.minY + column.maxY) / 2;
  for (let i = 0; i < count; i++) {
    // Far out on either side of the body and behind it: atmosphere for the field, never on the body.
    const side = rand() < 0.5 ? -1 : 1;
    at.set([column.cx + side * (0.75 + rand() * 2.1), midY + (rand() - 0.5) * 2.6, column.cz - 1.7 + rand() * 1.3], i * 3);
    seed[i] = rand();
  }
  return { at, seed };
}

/**
 * Dust behind the body, across the middle of the field: always further back than the body's back, so the
 * scene can hide every speck that lies behind the body's outline (stageScene.ts) and none is ever seen on it.
 */
export function dustBehind(count: number, column: Column, rand: () => number): DustBuffers {
  const at = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const midY = (column.minY + column.maxY) / 2;
  for (let i = 0; i < count; i++) {
    at.set([column.cx + (rand() - 0.5) * 2.4, midY + (rand() - 0.5) * 2.6, column.cz - 0.55 - rand() * 1.5], i * 3);
    seed[i] = rand();
  }
  return { at, seed };
}

/** easeOutQuint, which is cubic-bezier(.22,1,.36,1): the entrance curve of docs/FRONTEND.md 4. The shader uses the same. */
export function easeEnter(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return 1 - Math.pow(1 - t, 5);
}

/** How far one point has come at overall progress p (0 empty, 1 formed). */
export function pointProgress(p: number, delay: number): number {
  return easeEnter((p - delay * DELAY_SHARE) / (1 - DELAY_SHARE));
}

/** A scan's slice of light goes from the feet to the crown and back in this many seconds (stageScene setScan). */
export const SWEEP_SECONDS = 4.4;

/** Where the slice stands `seconds` into a read: 0 at the feet, 1 at the crown, slowing where it turns. */
export function sweepAt(seconds: number): number {
  return 0.5 - 0.5 * Math.cos((Math.max(0, seconds) * 2 * Math.PI) / SWEEP_SECONDS);
}
