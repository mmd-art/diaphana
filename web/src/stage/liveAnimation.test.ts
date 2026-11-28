import { describe, expect, it } from "vitest";
import { ACL, angleFor, animatedSteps, liftedFor, matchShot, scrubPose, talksOfTheKnee, problemAnimation, problemShots, treatmentShots, treatmentToPlay, triggerFromText } from "./liveAnimation";
import type { Step } from "./treatment";

type Act = Step["actions"][number] & { a?: string; b?: string };
const step = (id: string, actions: Act[]): Step => ({ id, text: id, partIds: [], actions, claims: [], variant: null, varies: null });

describe("the live visit's animations", () => {
  it("tears the ACL in the drag when the visit is about it, and moves another damaged structure otherwise", () => {
    expect(problemAnimation([])).toEqual({ kind: "drag" });
    expect(problemAnimation(["medial_meniscus", ACL])).toEqual({ kind: "drag" });
    expect(problemAnimation(["medial_meniscus"])).toEqual({ kind: "motion", motion: "meniscus-load", part: "medial_meniscus" });
    expect(problemAnimation(["patellar_ligament"])).toEqual({ kind: "motion", motion: "anterior-drawer", part: "patellar_ligament" });
  });

  it("plays the reconstruction only, with the graft the doctor named or the hamstring graft", () => {
    expect(treatmentToPlay(null)).toEqual({ treatment: "acl-reconstruction", variant: "hamstring", heard: null });
    expect(treatmentToPlay({ treatment: "acl-reconstruction", variant: null, heard: "a new ligament" }).variant).toBe("hamstring");
    expect(treatmentToPlay({ treatment: "acl-reconstruction", variant: "patellar-tendon", heard: null }).variant).toBe("patellar-tendon");
    expect(treatmentToPlay({ treatment: "acl-rehabilitation", variant: null, heard: null }).treatment).toBe("acl-reconstruction");
  });

  it("animates only the steps that draw, take away or move something", () => {
    const steps = [
      step("why", [{ do: "focus", id: ACL }, { do: "mark", id: ACL }]),
      step("keyhole", [{ do: "fade" }]),
      step("clear", [{ do: "fade", partId: ACL }]),
      step("tunnels", [{ do: "add_pin", id: "femoral-tunnel" }]),
      step("graft", [{ do: "add_tube", id: "graft" }]),
      step("heals", [{ do: "flex" }]),
    ];
    expect(animatedSteps(steps)).toEqual([2, 3, 4, 5]);
    expect(animatedSteps([steps[0], steps[1]])).toEqual([0, 1]);
  });

  it("plays the chapters' focus and bend in the stage's knee, and the injury and giving way in the torn drag", () => {
    const shots = problemShots([
      step("acl-where", [{ do: "focus", partId: ACL }, { do: "mark", partId: ACL, kind: "important" }]),
      step("acl-job", [{ do: "flex", state: "healthy" }]),
      step("injury-movement", [{ do: "flex", state: "injury" }]),
      step("slides-forward", [{ do: "compare", a: "healthy", b: "torn", motion: "forward-slide" }]),
      step("giving-way", [{ do: "caption", partId: "tibia" }]),
      step("partial-tear", [{ do: "compare", a: "healthy", b: "partial", motion: "forward-slide" }]),
    ]);
    expect(shots.map((s) => [s.index, s.view, s.mode])).toEqual([[0, "stage", "healthy"], [1, "stage", "healthy"], [2, "drag", "torn"], [3, "drag", "torn"]]);
  });

  it("ends the treatment with the new ligament holding in the drag", () => {
    const steps = [step("why", [{ do: "focus", id: ACL }]), step("tunnels", [{ do: "add_pin", id: "t" }]), step("graft", [{ do: "add_tube", id: "g" }])];
    expect(treatmentShots(steps).map((s) => [s.index, s.view])).toEqual([[1, "stage"], [2, "stage"], [2, "drag"]]);
    expect(treatmentShots([])).toEqual([]);
  });

  it("moves on when the doctor's words meet the next step's, never back and never far ahead", () => {
    const say = (id: string, text: string): ReturnType<typeof step> => ({ ...step(id, []), text });
    const steps = [
      say("clear", "The remains of the torn ACL are cleared away."),
      say("tunnels", "A tunnel is drilled in the thigh bone and one in the shin bone, so the graft can sit in the same place."),
      say("pass", "The graft is pulled through the tunnel in the shin bone first and then up into the tunnel in the thigh bone."),
      say("fix", "The graft is fixed at both ends, commonly with screws in the bone or with stitches tied to a small metal button."),
    ];
    const shots = steps.map((_, index) => ({ index, view: "stage" as const, mode: "graft" as const }));
    expect(matchShot("Two small tunnels are drilled into the bone.", steps, shots, 0)).toBe(1);
    expect(matchShot("Then the graft is pulled through.", steps, shots, 1)).toBe(2);
    expect(matchShot("It is fixed with a screw and a small button.", steps, shots, 1)).toBe(3);
    expect(matchShot("We clear away what is left of the torn ACL.", steps, shots, 2)).toBeNull();
    expect(matchShot("How are you feeling today?", steps, shots, 0)).toBeNull();
  });

  it("hears how the injury happened only when the doctor says it", () => {
    expect(triggerFromText("You twisted it when you changed direction.")).toBe("turning");
    expect(triggerFromText("It went when you landed from the jump.")).toBe("landing");
    expect(triggerFromText("This band in the middle is the ACL.")).toBeNull();
  });

  it("moves in to the knee when the talk reaches it, not on a greeting or the scan alone", () => {
    expect(talksOfTheKnee("Hello, thanks for coming in.")).toBe(false);
    expect(talksOfTheKnee("So I have looked at your MRI.")).toBe(false);
    expect(talksOfTheKnee("Your left knee has a complete tear of the anterior cruciate ligament, the ACL.")).toBe(true);
    expect(talksOfTheKnee("The ACL keeps the shin from sliding.")).toBe(true);
  });

  it("scrubs from rest to the shin's stop, and further and twisting when the ligament is torn", () => {
    expect(scrubPose("torn", 0)).toEqual({ slide: 0, twist: 0, bend: 0 });
    const torn = scrubPose("torn", 1), held = scrubPose("graft", 1), half = scrubPose("torn", 0.5);
    expect(torn.slide).toBeGreaterThan(held.slide);
    expect(torn.twist).toBeGreaterThan(0);
    expect(held.twist).toBe(0);
    expect(half.slide).toBeGreaterThan(0);
    expect(half.slide).toBeLessThan(torn.slide);
  });

  it("lifts the kneecap off what is behind it, and sees each step from its best side", () => {
    expect(liftedFor([ACL, null])).toEqual(["patella"]);
    expect(liftedFor(["patella", ACL])).toEqual([]);
    expect(liftedFor(["tibia"])).toEqual([]);
    expect(angleFor(step("graft", [{ do: "add_tube", id: "g" }]))).toBe("outer");
    expect(angleFor(step("tunnels", [{ do: "add_pin", id: "t" }]))).toBe("front");
    expect(angleFor(step("heals", [{ do: "flex" }]))).toBeUndefined();
  });
});
