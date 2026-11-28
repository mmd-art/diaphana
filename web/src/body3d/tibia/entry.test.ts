import { describe, expect, it } from "vitest";
import { entryFor } from "../../stage/library";
import { namesLeftShaft, readReplay, tibiaEntry } from "./entry";

describe("the tibial shaft illustration on the visit stage", () => {
  it("selects the sourced shin entry and plays problem and treatment in order", async () => {
    const entry = entryFor({ region: "shin", said: "Left tibial shaft fracture", findings: ["left_tibia"] });
    expect(entry).toBe(tibiaEntry);
    const problem = await tibiaEntry.problem({ trigger: null });
    const treatment = await tibiaEntry.treatment(null);
    expect([...problem.steps, ...treatment.script.steps].map(s => s.id)).toEqual(["fracture", "aligned", "nail", "locked"]);
    expect(treatment.choice.treatment).toBe("tibial-nail");
    expect(treatment.script.steps.every(s => !!s.claims[0]?.quote)).toBe(true);
  });

  it("keeps a different side, location, or ruled-out injury out of this left-shaft case", () => {
    expect(namesLeftShaft("The left tibial shaft is fractured.")).toBe(true);
    for (const line of ["Right tibial shaft fracture", "Left tibial plateau fracture", "No left tibial shaft fracture", "The left ACL tore"]) {
      expect(namesLeftShaft(line)).toBe(false);
    }
  });

  it("only restores known steps of the fictional fracture illustration", () => {
    expect(readReplay(new URLSearchParams("demo=tibial-shaft&replay=locked&illustration=1"))).toEqual({index:3,generic:true});
    expect(readReplay(new URLSearchParams("demo=tibial-shaft&replay=other"))?.index).toBe(-1);
    expect(readReplay(new URLSearchParams("replay=locked"))).toBeNull();
  });
});
