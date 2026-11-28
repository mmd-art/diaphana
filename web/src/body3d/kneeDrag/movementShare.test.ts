import { describe, expect, it } from "vitest";
import { injuryFrame, INJURY_TEAR_AT, respond, REST } from "./drag";
import { decodeMovement, encodeMovement, fixationForReplay, MAX_EVENTS, patientMovementLink } from "./movementShare";
import { replayAt, replayPlan, type SessionEvent } from "./session";

const drag = respond("torn", { forward: .08, bend: .28 });
const events: SessionEvent[] = [
  { at: 5, kind: "mode", mode: "torn" }, { at: 5.2, kind: "pose", pose: drag },
  { at: 5.8, kind: "pose", pose: REST }, { at: 21, kind: "mode", mode: "graft" },
];
describe("phone replay link", () => {
  it("preserves the doctor's poses, mode sequence and replay timing at a new browser", () => {
    const url = new URL(patientMovementLink(events, "right", "https://visit.example")!);
    expect(url.pathname).toBe("/atlas/");
    expect(url.searchParams.get("side")).toBe("right");
    const decoded = decodeMovement(url.hash.slice("#replay=".length))!;
    expect(decoded.map(e => e.at)).toEqual(replayPlan(events).map(e => Number(e.at.toFixed(3))));
    expect(decoded[0]).toMatchObject({ mode: "torn" });
    expect(decoded[3]).toMatchObject({ mode: "graft" });
    if (decoded[1].kind !== "pose") throw Error("missing pose");
    for (const k of ["slide", "twist", "bend"] as const) expect(decoded[1].pose[k]).toBeCloseTo(drag[k], 4);
  });
  it("rebuilds only the fixation the doctor displayed", () => {
    const url = new URL(patientMovementLink(events, "left", "https://visit.example", [
      { id: "top", kind: "button", bone: "femur" },
      { id: "bottom", kind: "screw", bone: "tibia" },
    ])!);
    const hardware = new URLSearchParams(url.hash.slice(1)).get("fixation")!;
    expect(fixationForReplay(hardware).map(a => [a.kind, a.bone])).toEqual([
      ["tunnel", "femur"], ["button", "femur"], ["tunnel", "tibia"], ["screw", "tibia"],
    ]);
    expect(fixationForReplay("unknown")).toEqual([]);
  });
  it("preserves the buckle and tear timing in an injury replay", () => {
    const tear = injuryFrame(INJURY_TEAR_AT);
    const code = encodeMovement([
      { at: 0, kind: "mode", mode: "healthy" },
      { at: 1, kind: "mode", mode: tear.mode },
      { at: 1, kind: "pose", pose: tear.pose },
      { at: 2, kind: "pose", pose: REST },
    ])!;
    const replay = decodeMovement(code)!;
    const start = { part: null, mode: "healthy" as const };
    expect(replayAt(replay, 0.5, start).mode).toBe("healthy");
    expect(replayAt(replay, 1.4, start).mode).toBe("torn");
    expect(replayAt(replay, 1.4, start).pose.buckle).toBeCloseTo(tear.pose.buckle ?? 0, 4);
    expect(replayAt(replay, 1.9, start).pose.buckle).toBeCloseTo((tear.pose.buckle ?? 0) / 2, 4);
    expect(replayAt(replay, 2.4, start).pose.buckle ?? 0).toBe(0);
  });
  it("omits all speech and part selections, and requires movement", () => {
    const speech: SessionEvent = { kind: "say", at: 2, part: "acl", text: "private sentence" };
    expect(encodeMovement([speech])).toBeNull();
    expect(encodeMovement([...events, speech])).toBe(encodeMovement(events));
  });
  it("rejects truncated, unknown-version and overlong recordings", () => {
    const code = encodeMovement(events)!;
    for (const broken of ["", "%", code.slice(0,-3), "////", "A".repeat(12000)]) expect(decodeMovement(broken)).toBeNull();
    expect(decodeMovement("Ag" + code.slice(2))).toBeNull();
    expect(encodeMovement(Array(MAX_EVENTS + 1).fill(events[1]))).toBeNull();
  });
});
