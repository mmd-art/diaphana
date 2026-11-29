/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeBodyPack, type BodyPackJson } from "./bodyPack";

const file = (name: string) => readFileSync(new URL(`../../public/atlas/${name}`, import.meta.url));

function tiny(): { meta: BodyPackJson; bin: ArrayBuffer } {
  const bin = new ArrayBuffer(32);
  new Int16Array(bin, 0, 6).set([32767, 0, -32767, 0, 16384, 0]); // two points
  new Int16Array(bin, 12, 3).set([0, 0, 0]); // one mesh vertex
  new Uint16Array(bin, 20, 3).set([0, 0, 0]);
  return {
    bin,
    meta: {
      source: "test", axes: "", centre: [1, 2, 3], half: 2,
      points: { p: 0, count: 2 },
      knee: { side: "left", centre: [0, 0, 0], sections: [] },
      meshes: [{ id: "patella", src: "X", name: "Left patella", p: 12, v: 1, i: 20, n: 3 }],
    },
  };
}

describe("decodeBodyPack", () => {
  it("turns the packed integers back into metres", () => {
    const { meta, bin } = tiny();
    const pack = decodeBodyPack(meta, bin);
    expect(Array.from(pack.points.slice(0, 3))).toEqual([3, 2, 1]);
    expect(pack.points[4]).toBeCloseTo(3, 3);
    expect(Array.from(pack.meshes[0].positions)).toEqual([1, 2, 3]);
    expect(pack.meshes[0].indices.length).toBe(3);
  });

  it("refuses a pack whose offsets run past the file, instead of drawing garbage", () => {
    const { meta, bin } = tiny();
    expect(() => decodeBodyPack({ ...meta, points: { p: 0, count: 9 } }, bin)).toThrow(/past the end/);
    expect(() => decodeBodyPack({ ...meta, meshes: [{ ...meta.meshes[0], n: 99 }] }, bin)).toThrow(/patella/);
  });
});

describe("the shipped pack (web/public/atlas)", () => {
  const meta = JSON.parse(file("body.json").toString("utf8")) as BodyPackJson;
  const raw = file("body.bin");
  const pack = decodeBodyPack(meta, raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);

  it("carries the BodyParts3D credit (R5)", () => {
    expect(pack.source).toMatch(/BodyParts3D/);
    expect(pack.source).toMatch(/CC BY 4\.0/);
  });

  it("holds 30-60k body points standing on the floor, about one adult tall", () => {
    const n = pack.points.length / 3;
    expect(n).toBeGreaterThanOrEqual(30000);
    expect(n).toBeLessThanOrEqual(60000);
    let minY = Infinity, maxY = -Infinity;
    for (let i = 1; i < pack.points.length; i += 3) {
      minY = Math.min(minY, pack.points[i]);
      maxY = Math.max(maxY, pack.points[i]);
    }
    expect(minY).toBeGreaterThan(-0.01);
    expect(maxY).toBeGreaterThan(1.5);
    expect(maxY).toBeLessThan(2);
  });

  it("puts the knee on the patient's left (+x) with leg outlines above and below it", () => {
    const { centre, sections } = pack.knee;
    expect(meta.knee.side).toBe("left");
    expect(centre[0]).toBeGreaterThan(0);
    expect(sections[0].y).toBeLessThan(centre[1]);
    expect(sections[sections.length - 1].y).toBeGreaterThan(centre[1]);
    for (const s of sections) expect(s.rx > 0.02 && s.rx < 0.12 && s.rz > 0.02 && s.rz < 0.12).toBe(true);
  });

  it("has no genitals in front of the crotch, and no hole there either (captain, 2026-11-29)", () => {
    let jutting = 0, crotch = 0;
    for (let i = 0; i < pack.points.length; i += 3) {
      const [x, y, z] = [pack.points[i], pack.points[i + 1], pack.points[i + 2]];
      if (Math.abs(x) < 0.03 && y > 0.76 && y < 0.84 && z > 0.065) jutting++;
      if (Math.abs(x) < 0.03 && y > 0.76 && y < 0.84 && z > -0.01) crotch++;
    }
    expect(jutting).toBe(0);
    expect(crotch).toBeGreaterThan(40);
  });

  it("names the knee bones the way the F13 drawing does", () => {
    expect(pack.meshes.map((m) => m.id)).toEqual(["femur", "tibia", "fibula", "patella"]);
    expect(pack.meshes.map((m) => m.name)).toEqual(["Left femur", "Left tibia", "Left fibula", "Left patella"]);
  });
});
