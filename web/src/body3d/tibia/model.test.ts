import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { Atlas } from "../../../../atlas/app/anatomy";
import { planTibia } from "./model";

describe("implant placement in the stage's BodyParts3D mesh", () => {
  it("keeps the nail in the tibial shaft and sends the two screws across it", () => {
    const root = join(process.cwd(), "../atlas/public/models");
    const atlas = JSON.parse(readFileSync(join(root, "atlas.json"), "utf-8")) as Atlas;
    const part = atlas.parts.find(p => p.system === "skeletal" && p.name === "Left tibia")!;
    const file = atlas.chunks[part.chunk].gzip!.split("/").pop()!;
    const data = Uint8Array.from(gunzipSync(readFileSync(join(root,file))));
    const model = planTibia(part, data.buffer);
    for (const point of model.nail) {
      const slice = model.sections.reduce((a,b) => Math.abs(a.y-point.y) < Math.abs(b.y-point.y) ? a : b);
      const hits = slice.ring.flatMap((a,i) => {
        const b = slice.ring[(i+1)%slice.ring.length];
        return (a.z < point.z) !== (b.z < point.z) ? [a.x+(b.x-a.x)*(point.z-a.z)/(b.z-a.z)] : [];
      }).sort((a,b) => a-b);
      expect(hits.filter(x => x < point.x).length % 2).toBe(1);
      expect(Math.min(...hits.map(x => Math.abs(x-point.x)))).toBeGreaterThan(model.length*.012);
    }
    for (const lock of model.locks) {
      const i = model.nail.findIndex(p => p.y <= lock.from.y);
      const a = model.nail[i-1], b = model.nail[i];
      const axis = a.clone().lerp(b,(a.y-lock.from.y)/(a.y-b.y));
      expect(lock.from.x).toBeLessThan(axis.x);
      expect(lock.to.x).toBeGreaterThan(axis.x);
      expect(Math.abs(lock.from.z-axis.z)).toBeLessThan(model.length*.002);
    }
    expect(model.locks[0].from.y).toBeGreaterThan(model.cut.y);
    expect(model.locks[1].from.y).toBeLessThan(model.cut.y);
  });
});
