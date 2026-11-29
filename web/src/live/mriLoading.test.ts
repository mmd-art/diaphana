import { describe, expect, it } from "vitest";
import { AFTER_SECONDS, ALMOST, CLOUD, DISSOLVE_SECONDS, NOTHING_YET, STEP_SECONDS, feedLines, readAnswer, rebuildAt, scanKind, withStep } from "./mriLoading";

describe("rebuildAt", () => {
  it("holds the cloud while the body falls back to it, then only ever builds up", () => {
    expect(rebuildAt(0)).toBe(CLOUD);
    expect(rebuildAt(DISSOLVE_SECONDS)).toBe(CLOUD);
    let last = CLOUD;
    for (let s = DISSOLVE_SECONDS + 0.5; s < 200; s += 0.5) {
      const now = rebuildAt(s);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
  });
  it("never reaches the whole body, however long the scan takes", () => {
    expect(rebuildAt(8)).toBeGreaterThan(0.45);
    expect(rebuildAt(125)).toBeLessThan(ALMOST);
  });
});

describe("withStep", () => {
  it("builds up with the route's steps and never goes back", () => {
    const a = withStep(NOTHING_YET, { step: "received" });
    const b = withStep(a, { step: "loading" });
    const c = withStep(b, { step: "received" });
    expect(a.built).toBe(0.2);
    expect(b.built).toBe(0.5);
    expect(c.built).toBe(0.5);
  });
  it("counts only when the route counts, and stays short of the whole body", () => {
    expect(withStep(NOTHING_YET, { step: "loading" }).count).toBeNull();
    const mid = withStep(NOTHING_YET, { step: "reading", done: 3, of: 8 });
    expect(mid.count).toEqual({ done: 3, of: 8 });
    const end = withStep(mid, { step: "reading", done: 8, of: 8 });
    expect(end.built!).toBeGreaterThan(mid.built!);
    expect(end.built!).toBeLessThan(ALMOST);
    expect(withStep(NOTHING_YET, { step: "reading", done: "x", of: 0 }).count).toBeNull();
    expect(withStep(end, { step: "marking" }).built).toBe(ALMOST);
  });
  it("takes the pictures as soon as they are told, PNG data only", () => {
    const got = withStep(NOTHING_YET, { step: "images", images: ["data:image/png;base64,AAAA", "javascript:alert(1)", 7] });
    expect(got.images).toEqual(["data:image/png;base64,AAAA"]);
    expect(withStep(got, { step: "loading" }).images).toEqual(["data:image/png;base64,AAAA"]);
  });
  it("leaves everything as it is for a step it does not know", () => {
    const now = withStep(NOTHING_YET, { step: "region" });
    expect(withStep(now, { step: "diagnosing" })).toBe(now);
    expect(withStep(now, null)).toBe(now);
  });
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const lines = (rows: unknown[], cut = 17) => {
  const bytes = new TextEncoder().encode(rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  // Cut anywhere, also inside a line: the reader must put the pieces together again.
  const body = new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < bytes.length; i += cut) c.enqueue(bytes.slice(i, i + cut)); c.close(); } });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson" } });
};

describe("readAnswer", () => {
  it("takes a plain JSON answer as the whole of it, with no steps", async () => {
    const steps: unknown[] = [];
    expect(await readAnswer(json({ pack: "knee" }), (s) => steps.push(s))).toEqual({ ok: true, json: { pack: "knee" } });
    expect(steps).toEqual([]);
  });
  it("passes on the server's own sentence, and the pictures it sent with it", async () => {
    const res = json({ error: { code: "other_part", message: "This scan looks like a shoulder." }, images: ["data:image/png;base64,AAAA"] }, 422);
    expect(await readAnswer(res, () => {})).toEqual({ ok: false, message: "This scan looks like a shoulder.", images: ["data:image/png;base64,AAAA"] });
    expect(await readAnswer(new Response("oops", { status: 502 }), () => {})).toEqual({ ok: false, message: "The scan could not be loaded.", images: [] });
  });
  it("tells a stream's steps in order and ends in its answer", async () => {
    const steps: unknown[] = [];
    const res = lines([{ step: "received" }, { step: "reading", done: 1, of: 2 }, { step: "done", pack: "knee", images: [] }]);
    const answer = await readAnswer(res, (s) => steps.push(s));
    expect(steps).toEqual([{ step: "received" }, { step: "reading", done: 1, of: 2 }]);
    expect(answer).toMatchObject({ ok: true, json: { pack: "knee" } });
  });
  it("ends in the stream's own sentence when it fails, and says so when it ends without an answer", async () => {
    expect(await readAnswer(lines([{ step: "received" }, { step: "error", error: { message: "The reader is not installed." } }]), () => {})).toMatchObject({ ok: false, message: "The reader is not installed." });
    expect(await readAnswer(lines([{ step: "received" }]), () => {})).toMatchObject({ ok: false, message: "The scan could not be loaded." });
  });
});

describe("the feed under a load", () => {
  it("tells the kind of scan from its file", () => {
    expect([scanKind("a.npy"), scanKind("a.PCK"), scanKind("a.mha"), scanKind("a.nii.gz")]).toEqual(["knee", "knee", "spine", "spine"]);
  });
  it("gives one more of the route's steps as time passes, and holds the last one", () => {
    expect(feedLines(NOTHING_YET, 0, "knee")).toEqual(["Sending the scan"]);
    expect(feedLines(NOTHING_YET, STEP_SECONDS * 2, "knee")).toHaveLength(3);
    expect(feedLines(NOTHING_YET, 500, "knee").at(-1)).toBe("Checking the anterior cruciate ligament");
    expect(feedLines(NOTHING_YET, 500, "spine").at(-1)).toBe("Ranking the discs");
  });
  it("says what follows the answer only once it is back, and keeps the lines that stood", () => {
    expect(feedLines(NOTHING_YET, 500, "knee")).not.toContain("Opening the visit");
    const back = { ...NOTHING_YET, back: 3 };
    const before = feedLines(NOTHING_YET, 3, "knee");
    expect(feedLines(back, 3, "knee")).toEqual([...before, "Matching to the 3D body"]);
    expect(feedLines(back, 3.1 + AFTER_SECONDS, "knee").at(-1)).toBe("Opening the visit");
    expect(feedLines(back, 60, "knee")).toHaveLength(before.length + 2);
  });
});
