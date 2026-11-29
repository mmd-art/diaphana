import { describe, expect, it } from "vitest";
import { parseSent } from "../live/MriSubmit";
import { READ_BY_AI, flaggedFindings, readRows } from "./mriUpload";

const knee = parseSent({ name: "knee.pck", region: "left-knee", pack: "knee", source: "model", context: ["femur"], images: ["data:image/png;base64,AAAA", "data:image/png;base64,BBBB"],
  preRead: [{ id: "anterior_cruciate_ligament", label: "Anterior cruciate ligament", rank: 1, score: 0.94, note: "likely injured", flagged: true }] })!;

describe("a knee scan read on the home screen, shown in the MRI card", () => {
  it("shows one row per structure with the reader's own verdict and score, and lights only what it flagged", () => {
    expect(readRows(knee)).toEqual([{ id: "anterior_cruciate_ligament", label: "Anterior cruciate ligament", note: "likely injured", value: "0.94", apart: false }]);
    expect(flaggedFindings(knee).map((f) => [f.id, f.kind])).toEqual([["anterior_cruciate_ligament", "damaged"]]);
    expect(flaggedFindings({ ...knee, items: knee.items.map((i) => ({ ...i, flagged: false })) })).toEqual([]);
    expect(READ_BY_AI).toBe("Read by AI · the doctor confirms");
  });
});
