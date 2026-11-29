import { describe, expect, it } from "vitest";
import { parseSent } from "../live/MriSubmit";
import { IDLE_READ, READ_BY_AI, flaggedFindings, readRows, statusLine } from "./mriUpload";

const knee = parseSent({ name: "knee.pck", region: "left-knee", pack: "knee", source: "model", context: ["femur"], images: ["data:image/png;base64,AAAA", "data:image/png;base64,BBBB"],
  preRead: [{ id: "anterior_cruciate_ligament", label: "Anterior cruciate ligament", rank: 1, score: 0.94, note: "likely injured", flagged: true }] })!;

describe("a knee scan read inside the MRI card", () => {
  it("claims a slice count only once the pictures or the route's own count are known", () => {
    expect(statusLine(IDLE_READ)).toBe("Reading your scan…");
    expect(statusLine({ ...IDLE_READ, slices: knee.images, lit: 1 })).toBe("Reading slices · 1/2");
    expect(statusLine({ ...IDLE_READ, count: { done: 3, of: 5 } })).toBe("Reading slices · 3/5");
    expect(statusLine({ ...IDLE_READ, status: "checking", scan: knee })).toBe("Checking the ACL…");
    expect(statusLine({ ...IDLE_READ, status: "failed" })).toBe("Couldn't read this scan");
    expect(statusLine({ ...IDLE_READ, status: "busy" })).toBe("Too many scans right now, try again in a minute");
  });
  it("shows one row per structure with the reader's own verdict and score, and lights only what it flagged", () => {
    expect(readRows(knee)).toEqual([{ id: "anterior_cruciate_ligament", label: "Anterior cruciate ligament", note: "likely injured", value: "0.94", apart: false }]);
    expect(flaggedFindings(knee).map((f) => [f.id, f.kind])).toEqual([["anterior_cruciate_ligament", "damaged"]]);
    expect(flaggedFindings({ ...knee, items: knee.items.map((i) => ({ ...i, flagged: false })) })).toEqual([]);
    expect(READ_BY_AI).toBe("Read by AI · the doctor confirms");
  });
});
