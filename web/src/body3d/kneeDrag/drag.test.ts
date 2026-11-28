import { describe, expect, it } from "vitest";
import { BoxGeometry, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, Vector3 } from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  BACK_SHARE, CALIBRATION, HELD_SHARE, INJURY_SECONDS, INJURY_TEAR_AT, MODES, REST, SHOW_SECONDS, atRest, clampPose, injuryFrame, lowerMatrix, respond, showInput,
  softStop, spanWeight, springBack, tension, tornShare,
} from "./drag";
import { AtlasShin } from "./AtlasShin";

const c = CALIBRATION.clamps;

describe("calibration", () => {
  it("was read off the knee pack: the ACL runs from high and behind on the thigh to low and in front on the shin", () => {
    const { femur, tibia } = CALIBRATION.acl;
    expect(femur[1]).toBeGreaterThan(tibia[1]);
    expect(femur[2]).toBeLessThan(tibia[2]);
  });

  it("gives every axis a limit above zero", () => {
    for (const v of Object.values(c)) expect(v).toBeGreaterThan(0);
    expect(CALIBRATION.tornReach.length).toBeGreaterThan(1);
  });
});

describe("softStop", () => {
  it("follows small drags and never passes its stop", () => {
    expect(softStop(0.001, 1)).toBeCloseTo(0.001, 5);
    expect(softStop(100, 0.5)).toBeLessThanOrEqual(0.5);
    expect(softStop(-100, 0.5)).toBeGreaterThanOrEqual(-0.5);
    expect(softStop(1, 0)).toBe(0);
  });
});

describe("respond", () => {
  const hard = { forward: 10, bend: 0 };

  it("stops the shin softly when the ACL or the new ligament holds, the same in both", () => {
    const healthy = respond("healthy", hard), graft = respond("graft", hard);
    expect(healthy.slide).toBeLessThanOrEqual(c.forward * HELD_SHARE);
    expect(healthy.slide).toBeGreaterThan(c.forward * HELD_SHARE * 0.99);
    expect(healthy.twist).toBe(0);
    expect(graft).toEqual(healthy);
  });

  it("lets the torn knee's shin slide further forward and turn inward", () => {
    const torn = respond("torn", hard), healthy = respond("healthy", hard);
    expect(torn.slide).toBeGreaterThan(healthy.slide * 2);
    expect(torn.twist).toBeGreaterThan(0);
    expect(torn.slide).toBeLessThanOrEqual(c.forward * tornShare(0));
  });

  it("holds the shin the same way backwards in every mode", () => {
    const back = MODES.map((m) => respond(m, { forward: -10, bend: 0 }));
    for (const p of back) expect(p).toEqual(back[0]);
    expect(back[0].slide).toBeGreaterThanOrEqual(-c.back * BACK_SHARE);
  });

  it("bends only forwards of straight, and not past the calibrated bend", () => {
    expect(respond("healthy", { forward: 0, bend: -1 }).bend).toBe(0);
    expect(respond("healthy", { forward: 0, bend: 99 }).bend).toBeLessThanOrEqual(c.bend);
  });

  it("never leaves the clamps, whatever the drag", () => {
    for (const mode of MODES) for (const forward of [-5, -0.01, 0, 0.01, 0.05, 5]) for (const bend of [0, 0.3, 0.8, 5]) {
      const p = respond(mode, { forward, bend });
      expect(clampPose(p)).toEqual(p);
    }
  });
});

describe("tension", () => {
  it("is drawn tight at the stop, slack at rest and never on a torn ACL", () => {
    expect(tension("healthy", REST)).toBe(0);
    expect(tension("healthy", respond("healthy", { forward: 10, bend: 0 }))).toBeGreaterThan(0.99);
    expect(tension("torn", respond("torn", { forward: 10, bend: 0 }))).toBe(0);
  });
});

describe("the ACL injury illustration", () => {
  it("starts intact, bends as it loads and ends at rest with the tear visible", () => {
    const start = injuryFrame(0);
    const before = injuryFrame(INJURY_TEAR_AT - 0.01);
    const tear = injuryFrame(INJURY_TEAR_AT);
    const end = injuryFrame(1);
    expect(start.mode).toBe("healthy");
    expect(atRest(start.pose)).toBe(true);
    expect(before.mode).toBe("healthy");
    expect(before.pose.bend).toBeGreaterThan(0);
    expect(tear.mode).toBe("torn");
    expect(tear.pose.twist).toBeGreaterThan(0);
    const pivot = new Vector3(...CALIBRATION.pivot);
    const shin = pivot.clone().add(new Vector3(0, -0.15, 0));
    expect(shin.applyMatrix4(lowerMatrix(tear.pose)).x).toBeLessThan(pivot.x);
    expect(end.mode).toBe("torn");
    expect(atRest(end.pose)).toBe(true);
  });

  it("changes the visible ligament mesh at the tear and keeps it torn after the shin returns", () => {
    const original = new BoxGeometry(0.1, 0.3, 0.1);
    const material = new MeshBasicMaterial();
    const acl = new Mesh(original, material);
    const shin = new AtlasShin(new EventTarget() as HTMLCanvasElement, new PerspectiveCamera(),
      { enabled: true } as OrbitControls, new Object3D(), acl, [], () => {});
    shin.showInjury(false);
    const intact = acl.geometry;
    shin.advance(INJURY_SECONDS * 0.4);
    expect(acl.geometry).toBe(intact);
    expect(shin.injuryTorn).toBe(false);
    shin.advance(INJURY_SECONDS * 0.2);
    const torn = acl.geometry;
    expect(torn).not.toBe(intact);
    expect(shin.injuryTorn).toBe(true);
    shin.advance(INJURY_SECONDS);
    expect(acl.geometry).toBe(torn);
    expect(shin.moving).toBe(false);
    shin.dispose();
    expect(acl.geometry).toBe(original);
    original.dispose();
    material.dispose();
  });
});

describe("lowerMatrix", () => {
  it("leaves the pivot where it is and moves the shin's front forward and inward when torn", () => {
    const pivot = new Vector3(...CALIBRATION.pivot);
    expect(pivot.clone().applyMatrix4(lowerMatrix({ slide: 0, twist: 0.1, bend: 0.4 })).distanceTo(pivot)).toBeCloseTo(0, 9);
    const front = new Vector3(...CALIBRATION.acl.tibia);
    const moved = front.clone().applyMatrix4(lowerMatrix(respond("torn", { forward: 10, bend: 0 })));
    expect(moved.z).toBeGreaterThan(front.z);
    expect(moved.x).toBeLessThan(front.x);
  });

  it("swings the foot backwards when the knee bends", () => {
    const foot = new Vector3(CALIBRATION.pivot[0], -0.6, 0);
    expect(foot.clone().applyMatrix4(lowerMatrix({ slide: 0, twist: 0, bend: 0.6 })).z).toBeLessThan(foot.z);
  });
});

describe("spanWeight", () => {
  it("is 0 high above the joint line, 1 far below it and in between on it", () => {
    const { line, band } = CALIBRATION.joint;
    expect(spanWeight(line + band)).toBe(0);
    expect(spanWeight(line - band)).toBe(1);
    expect(spanWeight(line)).toBeCloseTo(0.5, 5);
  });
});

describe("springBack", () => {
  it("brings a released shin back to rest without overshooting past straight", () => {
    let state = { pose: respond("torn", { forward: 10, bend: 0.5 }), vel: { ...REST } };
    let minBend = Infinity;
    for (let i = 0; i < 240; i++) {
      state = springBack(state.pose, state.vel, 1 / 60);
      minBend = Math.min(minBend, state.pose.bend);
    }
    expect(atRest(state.pose)).toBe(true);
    expect(minBend).toBeGreaterThan(-1e-3);
  });
});

describe("showInput", () => {
  it("starts and ends at rest and pulls hard enough to reach the stop", () => {
    expect(showInput(0)).toEqual({ forward: 0, bend: 0 });
    expect(showInput(SHOW_SECONDS).forward).toBeCloseTo(0, 9);
    expect(showInput(SHOW_SECONDS).bend).toBeCloseTo(0, 9);
    const peak = respond("healthy", showInput(SHOW_SECONDS / 2));
    expect(tension("healthy", peak)).toBeGreaterThan(0.95);
  });
});
