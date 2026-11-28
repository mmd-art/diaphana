import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findStructure, GROUP_IDS, partName, type AtlasNames, type GroupId } from "./parts";

const heart = JSON.parse(readFileSync(new URL("../../../prototype/heart.json", import.meta.url), "utf8")) as {
  groups: { id: GroupId; meshes: { name: string }[] }[];
};
const atlas: AtlasNames = Object.fromEntries(heart.groups.map((g) => [g.id, g.meshes.map((m) => m.name)]));

describe("findStructure", () => {
  it("knows every group in heart.json and nothing it lacks", () => {
    expect(heart.groups.map((g) => g.id).sort()).toEqual([...GROUP_IDS].sort());
  });

  it("round-trips every group through the name a tap reports", () => {
    for (const id of GROUP_IDS) expect(findStructure(partName(id), atlas)).toEqual([id]);
  });

  it("reads F13 ids, concept names and plurals the same way", () => {
    expect(findStructure("left-atrium")).toEqual(["la"]);
    expect(findStructure("Left atrium")).toEqual(["la"]);
    expect(findStructure("bicuspid-valve")).toEqual(["mv"]);
    expect(findStructure("pulmonary-veins")).toEqual(["pv"]);
  });

  it("sends F13 coronary branch names to the prototype's groups", () => {
    expect(findStructure("left-circumflex-artery")).toEqual(["cx"]);
    expect(findStructure("right-coronary-artery")).toEqual(["rca"]);
    expect(findStructure("left-anterior-descending-artery")).toEqual(["cor"]);
  });

  it("falls back to atlas mesh names on whole words", () => {
    expect(findStructure("Arch of aorta", atlas)).toEqual(["aorta"]);
    expect(findStructure("Coronary sinus", atlas)).toEqual(["veins"]);
  });

  it("keeps veins and the septum out of the artery fallbacks", () => {
    expect(findStructure("anterior-interventricular-vein", atlas)).toEqual(["veins"]);
    expect(findStructure("Marginal branch of right coronary artery", atlas)).toEqual(["rca"]);
    expect(findStructure("interventricular-septum", atlas)).not.toContain("cor");
  });

  it("returns nothing for structures the heart data does not have", () => {
    expect(findStructure("Anterior cruciate ligament", atlas)).toEqual([]);
    expect(findStructure("", atlas)).toEqual([]);
  });
});

// The part names of real F13 drawings in samples/, with the answers written down on the
// artem/f13-to-3d branch (web/src/body3d/match.test.mjs), so both matchers are held to one list.
describe("findStructure on real F13 drawings", () => {
  const partsOf = (file: string) =>
    [...new Set([...readFileSync(new URL(`../../../samples/${file}`, import.meta.url), "utf8").matchAll(/data-part="([^"]+)"/g)].map((m) => m[1]))]
      .filter((n) => n !== "flow");
  const EXPECT: Record<string, GroupId | null> = {
    "left-atrium": "la", "right-atrium": "ra", "left-ventricle": "lv", "right-ventricle": "rv",
    "aorta": "aorta", "pulmonary-artery": "pa", "pulmonary-vein": "pv", "superior-vena-cava": "svc",
    "bicuspid-valve": "mv", "tricuspid-valve": "tv", "aortic-valve": "av", "pulmonary-valve": "pvalve",
    "heart-muscle": "muscle", "septum": "muscle",
    "left-coronary-artery": "cor", "right-coronary-artery": "rca",
    // drawn by F13 but not in the heart data: must stay unmatched, never guessed
    "inferior-vena-cava": null, "papillary-muscles": null, "tendons": null, "clot": null, "starved-muscle": null,
    "artery-wall": null, "blood": null, "fatty-deposit": null,
  };

  for (const file of ["heart-labelled.svg", "coronary-arteries.svg"]) {
    it(`places every part of ${file} as expected`, () => {
      const names = partsOf(file);
      expect(names.length).toBeGreaterThan(0);
      for (const name of names) {
        if (!(name in EXPECT)) continue;
        const want = EXPECT[name];
        expect([name, findStructure(name, atlas)]).toEqual([name, want ? [want] : []]);
      }
    });
  }
});
