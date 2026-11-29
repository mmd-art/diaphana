// Reads web/public/atlas/body.json + body.bin, written by web/tools/extract_body_pack.py: a point cloud over
// the skin and the left knee bones, cut out of the human-atlas BodyParts3D data (docs/FRONTEND.md 6.2).
// BodyParts3D is CC BY 4.0, so its credit line travels with the pack and is shown on the stage (R5).

export interface LegSection { y: number; cx: number; cz: number; rx: number; rz: number }
interface PackMeshJson { id: string; src: string; name: string; p: number; v: number; i: number; n: number }
export interface BodyPackJson {
  source: string;
  axes: string;
  centre: [number, number, number];
  half: number;
  points: { p: number; count: number };
  knee: { side: string; centre: [number, number, number]; sections: LegSection[] };
  meshes: PackMeshJson[];
}

export interface PackMesh { id: string; name: string; positions: Float32Array; indices: Uint16Array }
export interface Knee { centre: [number, number, number]; sections: LegSection[] }
export interface BodyPack {
  source: string;
  /** xyz in metres: y up, +x the patient's left, +z the front. */
  points: Float32Array;
  knee: Knee;
  /** Not drawn yet: the zoom (docs/FRONTEND.md 6.3) turns these solid. Ids are the F13 data-part names (6.4). */
  meshes: PackMesh[];
}

function positions(bin: ArrayBuffer, offset: number, count: number, centre: readonly number[], half: number): Float32Array {
  if (offset < 0 || offset + count * 6 > bin.byteLength) throw new Error("body pack: positions run past the end of body.bin");
  const q = new Int16Array(bin, offset, count * 3);
  const out = new Float32Array(q.length);
  for (let k = 0; k < q.length; k++) out[k] = (q[k] / 32767) * half + centre[k % 3];
  return out;
}

// The skin of the source model is one mesh with the external genitals in it, so they cannot be left out by
// name as on the solid body (atlas.ts leftOut); the points in front of the crotch are cut by place instead
// and a smooth patch is laid where they were, so the body reads as a mannequin with no hole (captain, 2026-11-29).
// Metres in the pack's own axes, read off the shipped pack: the cut stops short of the belly and the thighs.
const GROIN = { halfWidth: 0.045, low: 0.74, high: 0.875, back: -0.01, bellyFrom: 0.845, bellyFront: 0.068 };
/** Where the smooth crotch is at a height and a side offset: from under the belly down and back to between the thighs. */
const patchFront = (y: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (y - 0.745) / 0.115));
  return -0.005 + 0.062 * Math.sin((t * Math.PI) / 2) - 6 * x * x;
};
/** About as dense as the skin around it, a little thinner: the share of all points the patch gets. */
const PATCH_SHARE = 0.004;

const inGroin = (x: number, y: number, z: number): boolean =>
  Math.abs(x) < GROIN.halfWidth && y > GROIN.low && y < GROIN.high && z > GROIN.back && !(y > GROIN.bellyFrom && z < GROIN.bellyFront);

/** The body points with the genitals cut out and the crotch filled smooth; the same points every time. */
export function smoothGroin(points: Float32Array): Float32Array {
  const kept: number[] = [];
  for (let i = 0; i < points.length; i += 3) {
    if (!inGroin(points[i], points[i + 1], points[i + 2])) kept.push(points[i], points[i + 1], points[i + 2]);
  }
  const patch = Math.round((points.length / 3) * PATCH_SHARE);
  // A fixed low-discrepancy spread, so the patch has no clumps and a reload looks the same.
  for (let k = 0; k < patch; k++) {
    const x = ((k * 0.7548776662) % 1 * 2 - 1) * GROIN.halfWidth;
    const y = 0.745 + ((k * 0.5698402910) % 1) * (GROIN.bellyFrom + 0.015 - 0.745);
    kept.push(x, y, patchFront(y, x));
  }
  return Float32Array.from(kept);
}

export function decodeBodyPack(meta: BodyPackJson, bin: ArrayBuffer): BodyPack {
  const meshes = meta.meshes.map((m) => {
    if (m.i < 0 || m.i + m.n * 2 > bin.byteLength) throw new Error(`body pack: indices of ${m.id} run past the end of body.bin`);
    return { id: m.id, name: m.name, positions: positions(bin, m.p, m.v, meta.centre, meta.half), indices: new Uint16Array(bin, m.i, m.n) };
  });
  return {
    source: meta.source,
    points: smoothGroin(positions(bin, meta.points.p, meta.points.count, meta.centre, meta.half)),
    knee: { centre: meta.knee.centre, sections: meta.knee.sections },
    meshes,
  };
}

export async function loadBodyPack(baseUrl: string, signal?: AbortSignal): Promise<BodyPack> {
  const [meta, bin] = await Promise.all(
    ["body.json", "body.bin"].map(async (name) => {
      const res = await fetch(baseUrl + name, { signal });
      if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
      return res;
    }),
  );
  return decodeBodyPack((await meta.json()) as BodyPackJson, await bin.arrayBuffer());
}
