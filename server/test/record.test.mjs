import { test, before, after, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import http from "node:http";
import { existsSync, mkdirSync, rmSync, rmdirSync, writeFileSync } from "node:fs";

// record.mjs reaches events.mjs through visits.mjs, and lib/env.mjs fills every unset variable from .env.
// Pinned empty before they load, so no visit of these tests is written to the real ClickHouse.
const writer = randomBytes(24).toString("hex");
process.env.RECORD_WRITE_TOKEN = writer;
process.env.CLICKHOUSE_URL = "";
const { routes: recordRoutes, recordFor } = await import("../routes/record.mjs");
const { routes: visitRoutes } = await import("../routes/visits.mjs");
const { chapter, library } = await import("../routes/treatments.mjs");

// Every text here is SAMPLE data about the form of the record, not a medical statement about anyone.
const SAMPLE_CAUSE = "Sample: I planted my foot to change direction and the knee gave out.";
const SAVED = {
  doctor: "Sample doctor", diagnosis: "Sample diagnosis.", region: "left-knee",
  marks: [{ id: "anterior_cruciate_ligament", label: "Anterior cruciate ligament", kind: "damaged", note: "sample note" }],
};

// record.mjs keeps a JSON copy of each saved record under data/records/; the tests remove theirs when they end.
const DATA = new URL("../../data/", import.meta.url), RECORDS = new URL("records/", DATA);
const hadData = existsSync(DATA), hadRecords = existsSync(RECORDS), written = [];
let vonage, app, phone = 1527650000;
let clock = Date.now();
beforeEach(() => { mock.timers.enable({ apis: ["Date"], now: clock += 600_001 }); });
afterEach(() => mock.timers.reset());

before(async () => {
  // A Vonage Verify that passes every code, so a test can unlock a visit through the real visits routes.
  vonage = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const start = req.url === "/v2/verify";
      res.writeHead(start ? 202 : 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(start ? { request_id: `sample-request-${Math.random()}` } : { status: "completed" }));
    });
  });
  await new Promise((ok) => vonage.listen(0, ok));
  Object.assign(process.env, { VONAGE_BASE_URL: `http://localhost:${vonage.address().port}`, VONAGE_API_KEY: "sample-key", VONAGE_API_SECRET: "sample-secret" });
  const all = { ...visitRoutes, ...recordRoutes };
  app = http.createServer((req, res) => {
    const handler = all[`${req.method} ${new URL(req.url, "http://x").pathname}`];
    if (handler) return handler(req, res);
    res.writeHead(404); res.end("{}");
  });
  await new Promise((ok) => app.listen(0, ok));
});

after(() => {
  for (const s of [vonage, app]) s.close();
  for (const id of written) rmSync(new URL(`${id}.json`, RECORDS), { force: true });
  // Only folders this run made, and only when empty: a real record saved by the running server stays.
  for (const [dir, had] of [[RECORDS, hadRecords], [DATA, hadData]]) if (!had) try { rmdirSync(dir); } catch { /* not empty */ }
});

const call = async (path, body, authenticated = true) => {
  const res = await fetch(`http://localhost:${app.address().port}${path}`, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json", ...(path === "/api/record" && authenticated ? { Authorization: `Bearer ${writer}` } : {}) }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

// A visit as the doctor sends it, unlocked by its phone code, so GET /api/record hands its record out.
async function unlockedVisit() {
  const visitId = (await call("/api/visits", { patientName: "Sample Patient", phone: `+49 ${phone++}`, diagnosis: "sample", level: "adult", marked: [] })).body.visitId;
  written.push(visitId);
  assert.equal((await call("/api/verify/start", { visitId })).status, 200);
  assert.equal((await call("/api/verify/check", { visitId, code: "123456" })).body.ok, true);
  return visitId;
}
async function savedThenRead(extra) {
  const visitId = await unlockedVisit();
  const saved = await call("/api/record", { visitId, ...SAVED, ...extra });
  assert.equal(saved.status, 200, JSON.stringify(extra).slice(0, 80));
  const read = await call(`/api/record?visitId=${visitId}`);
  assert.equal(read.status, 200);
  return { visitId, record: read.body };
}
const steps = (trigger) => chapter(library("knee"), "how-it-happened", trigger).steps;

test("a valid cause round-trips, and happened is the library's steps for its trigger", async () => {
  const { visitId, record } = await savedThenRead({ cause: { chapter: "how-it-happened", trigger: "landing", text: `  ${SAMPLE_CAUSE} ` } });
  assert.deepEqual(record.cause, { trigger: "landing", text: SAMPLE_CAUSE });
  assert.deepEqual(record.happened.map((s) => s.id), ["trigger-landing", "injury-movement"]);
  // recordFor, which /api/live/answer reads, carries the same two fields.
  const forAnswer = recordFor(visitId);
  assert.deepEqual(forAnswer.cause, record.cause);
  assert.deepEqual(forAnswer.happened.map((s) => s.id), ["trigger-landing", "injury-movement"]);
});

test("turning reads back the turning step and the general step, each sentence with its sources", async () => {
  const { record } = await savedThenRead({ cause: { trigger: "turning", text: SAMPLE_CAUSE } });
  assert.deepEqual(record.happened.map((s) => s.id), ["trigger-turning", "injury-movement"]);
  // Nothing of its own: exactly what GET /api/treatments?pack=knee&chapter=how-it-happened&trigger=turning gives.
  assert.deepEqual(record.happened, JSON.parse(JSON.stringify(steps("turning"))));
  for (const s of record.happened) {
    assert.ok(s.text && s.claims.length > 0, `${s.id} has no source`);
    for (const c of s.claims) {
      assert.match(c.url, /^https:\/\//, `${s.id} cites ${c.id} without an address`);
      assert.ok(c.publisher && c.title && c.quote, `${s.id} cites ${c.id} without publisher, title or quote`);
    }
  }
});

test("a trigger outside the three becomes null, which leaves the general step only", async () => {
  for (const trigger of ["falling", "", 3, null, { do: "flex" }]) {
    const { record } = await savedThenRead({ cause: { trigger, text: SAMPLE_CAUSE } });
    assert.deepEqual(record.cause, { trigger: null, text: SAMPLE_CAUSE }, JSON.stringify(trigger));
    assert.deepEqual(record.happened.map((s) => s.id), ["injury-movement"]);
  }
});

test("an over-long, empty or non-string text, or a cause that is not an object, is dropped and never a 500", async () => {
  const bad = [
    { trigger: "turning", text: "x".repeat(1001) }, { trigger: "turning", text: 42 }, { trigger: "turning", text: ["Sample."] },
    { trigger: "turning", text: "   " }, { trigger: "turning" }, "Sample: a cause as a bare string.", ["turning", SAMPLE_CAUSE], 7, true,
  ];
  for (const cause of bad) {
    const { record } = await savedThenRead({ cause });
    assert.equal(record.cause, null, JSON.stringify(cause).slice(0, 60));
    assert.deepEqual(record.happened, []);
  }
  // 1000 characters is still a sentence that fits.
  const { record } = await savedThenRead({ cause: { trigger: "contact", text: "y".repeat(1000) } });
  assert.equal(record.cause.text.length, 1000);
});

test("a record saved without a cause, or saved before the field existed, reads back cause null and happened empty", async () => {
  const { record } = await savedThenRead({});
  assert.equal(record.cause, null);
  assert.deepEqual(record.happened, []);
  // An old record on disk, as an earlier server wrote it: no cause field at all.
  const visitId = await unlockedVisit();
  mkdirSync(RECORDS, { recursive: true });
  writeFileSync(new URL(`${visitId}.json`, RECORDS), JSON.stringify({ visitId, savedAt: "2026-11-28T12:00:00.000Z", ...SAVED, facts: [], summary: { have: [], next: [], watch: [], sections: [] }, diagrams: [], sources: [], sample: false }));
  const old = (await call(`/api/record?visitId=${visitId}`)).body;
  assert.equal(old.diagnosis, SAVED.diagnosis);
  assert.equal(old.cause, null);
  assert.deepEqual(old.happened, []);
  assert.deepEqual(old.discussedTreatments, []);
});

test("off the knee the cause is kept but no knee sentence is shown", async () => {
  const { record } = await savedThenRead({ region: "body", cause: { trigger: "contact", text: SAMPLE_CAUSE } });
  assert.deepEqual(record.cause, { trigger: "contact", text: SAMPLE_CAUSE });
  assert.deepEqual(record.happened, []);
});

test("the sample visit carries the two fields too, with no cause", async () => {
  const r = await call("/api/record?visitId=sample");
  assert.equal(r.status, 200);
  assert.equal(r.body.cause, null);
  assert.deepEqual(r.body.happened, []);
  assert.deepEqual(r.body.discussedTreatments, []);
});

test("the phone receives only the discussed options, in order, with the named graft and source steps", async () => {
  const rehab = { treatment: "acl-rehabilitation" };
  const recon = { treatment: "acl-reconstruction", variant: "patellar-tendon" };
  const { record } = await savedThenRead({ discussedTreatments: [rehab, recon, rehab] });
  assert.deepEqual(record.discussedTreatments.map((t) => [t.id, t.variant]), [[rehab.treatment, null], [recon.treatment, recon.variant]]);
  const [first, second] = record.discussedTreatments;
  assert.ok(first.steps.some((s) => s.id === "quadriceps"));
  assert.ok(first.steps.every((s) => s.claims.length));
  assert.ok(second.steps.some((s) => s.id === "fix-patellar"));
  assert.ok(second.steps.every((s) => !s.variant || s.variant === recon.variant));
  assert.equal(second.review.status, library("knee").review.status);
});

test("a patient can reopen each discussed lumbar option in the order it was shown", async () => {
  const surgery = "lumbar-microdiscectomy", exercise = "lumbar-exercise";
  for (const ids of [[surgery, exercise], [exercise, surgery], [exercise], [surgery]]) {
    const { record } = await savedThenRead({
      region: "lumbar-spine",
      discussedTreatments: ids.map((treatment) => ({ treatment })),
    });
    assert.deepEqual(record.discussedTreatments.map((option) => option.id), ids);
    for (const option of record.discussedTreatments) {
      const expected = option.id === exercise ? ["activity", "exercise"] : ["fragment", "bend"];
      assert.deepEqual(option.steps.map((step) => step.id), expected);
    }
  }
});

test("a discussed reconstruction without a named graft has only the common script", async () => {
  const { record } = await savedThenRead({ region: "right-knee", discussedTreatments: [{ treatment: "acl-reconstruction" }] });
  const [script] = record.discussedTreatments;
  assert.equal(script.variant, null);
  assert.ok(script.steps.some((s) => s.id === "pass-graft"));
  assert.ok([...script.steps, ...script.tradeoffs].every((s) => !s.variant));
});

test("a bad option cannot replace the previously saved visit or silently select a different treatment", async () => {
  const good = [{ treatment: "acl-rehabilitation" }];
  const { visitId } = await savedThenRead({ discussedTreatments: good });
  for (const extra of [
    { discussedTreatments: [...good, { treatment: "unknown" }] },
    { discussedTreatments: [{ treatment: "acl-rehabilitation", variant: "hamstring" }] },
    { discussedTreatments: [{ treatment: "acl-reconstruction", variant: "" }] },
    { discussedTreatments: "acl-rehabilitation" },
    { region: "lumbar-spine", discussedTreatments: good },
  ]) {
    assert.equal((await call("/api/record", { visitId, ...SAVED, ...extra })).status, 400);
  }
  assert.deepEqual((await call(`/api/record?visitId=${visitId}`)).body.discussedTreatments.map((t) => t.id), [good[0].treatment]);
});

test("an imaging finding does not select a treatment and a locked visit does not disclose a script", async () => {
  const { record } = await savedThenRead({ region: "lumbar-spine", diagnosis: "Sample L3-L4 disc herniation." });
  assert.deepEqual(record.discussedTreatments, []);
  const visitId = "sample-locked-treatment-" + crypto.randomUUID();
  written.push(visitId);
  assert.equal((await call("/api/record", { visitId, ...SAVED, discussedTreatments: [{ treatment: "acl-rehabilitation" }] })).status, 200);
  assert.equal((await call(`/api/record?visitId=${visitId}`)).status, 403);
  assert.equal(recordFor(visitId), null);
});

test("the patient can read a record but cannot overwrite it without the writer token", async () => {
  const { visitId, record } = await savedThenRead({});
  const res = await call("/api/record", { visitId, ...SAVED, diagnosis: "Changed diagnosis" }, false);
  assert.equal(res.status, 401);
  assert.equal((await call(`/api/record?visitId=${visitId}`)).body.diagnosis, record.diagnosis);
});
