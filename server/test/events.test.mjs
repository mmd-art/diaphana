import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A local stand-in for ClickHouse's HTTP interface: /ping, CREATE TABLE, INSERT ... FORMAT JSONEachRow,
// and the one SELECT events.mjs sends. It checks the auth headers like the real service.
// It also plays a Vonage that passes every code, so a test can unlock a visit through the real visits routes.
const fake = { tables: new Map(), calls: [], pingDelayMs: 0, failInsert: false };
let ch, app, mod;
const takehomeDir = mkdtempSync(join(tmpdir(), "bbh-event-test-"));

before(async () => {
  ch = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://x");
      const sql = url.searchParams.get("query") || "";
      fake.calls.push({ path: url.pathname, sql });
      const reply = (status, text) => { res.writeHead(status); res.end(text); };
      if (url.pathname === "/v2/verify") return reply(202, JSON.stringify({ request_id: `r${fake.calls.length}` }));
      if (url.pathname.startsWith("/v2/verify/")) return reply(200, JSON.stringify({ status: "completed" }));
      if (url.pathname === "/ping") return setTimeout(() => reply(200, "Ok.\n"), fake.pingDelayMs);
      if (req.headers["x-clickhouse-user"] !== "user" || req.headers["x-clickhouse-key"] !== "pass") return reply(516, "AUTHENTICATION_FAILED");
      let m;
      if ((m = sql.match(/^CREATE TABLE IF NOT EXISTS (\w+)/))) { if (!fake.tables.has(m[1])) fake.tables.set(m[1], []); return reply(200, ""); }
      if ((m = sql.match(/^INSERT INTO (\w+) FORMAT JSONEachRow$/))) {
        if (fake.failInsert) return reply(fake.failInsert === true ? 500 : fake.failInsert, "Code: 241. MEMORY_LIMIT_EXCEEDED");
        if (!fake.tables.has(m[1])) return reply(404, "UNKNOWN_TABLE");
        fake.tables.get(m[1]).push(...raw.trim().split("\n").map((l) => JSON.parse(l)));
        return reply(200, "");
      }
      if (sql.startsWith("SELECT type, detail") && sql.includes("{v:String}")) {
        const v = url.searchParams.get("param_v");
        const data = fake.tables.get("visit_events").filter((r) => r.visit_id === v)
          .sort((a, b) => b.at.localeCompare(a.at))
          .slice(0, 200)
          .map((r) => ({ type: r.type, detail: r.detail, ms: String(Date.parse(r.at.replace(" ", "T") + "Z")) }));
        return reply(200, JSON.stringify({ data }));
      }
      reply(400, `fake does not know: ${sql}`);
    });
  });
  await new Promise((ok) => ch.listen(0, ok));
  process.env.CLICKHOUSE_URL = `http://localhost:${ch.address().port}`;
  process.env.CLICKHOUSE_USER = "user";
  process.env.CLICKHOUSE_PASSWORD = "pass";
  process.env.CLICKHOUSE_RETRY_MS = "200";
  process.env.VONAGE_BASE_URL = process.env.CLICKHOUSE_URL;
  process.env.VONAGE_API_KEY = "key";
  process.env.VONAGE_API_SECRET = "secret";
  process.env.TAKEHOME_DIR = takehomeDir;
  mod = await import("../routes/events.mjs");
  const visits = await import("../routes/visits.mjs");
  const takehome = await import("../routes/takehome.mjs");
  const routes = { ...mod.routes, ...visits.routes, ...takehome.routes };
  app = http.createServer((req, res) => {
    const handler = routes[`${req.method} ${new URL(req.url, "http://x").pathname}`];
    if (handler) return handler(req, res);
    res.writeHead(404); res.end("{}");
  });
  await new Promise((ok) => app.listen(0, ok));
});

after(() => { ch.close(); app.close(); rmSync(takehomeDir, { recursive: true, force: true }); });

const base = () => `http://localhost:${app.address().port}`;
const postRequest = (path, body, cookie) => fetch(`${base()}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
const postEvent = (body, cookie) => postRequest("/api/events", body, cookie);
const doctorTokens = new Map();
const listEvents = (visitId, token = doctorTokens.get(visitId), origin = base()) => fetch(
  `${origin}/api/events?visitId=${encodeURIComponent(visitId)}`,
  { headers: token ? { Authorization: `Bearer ${token}` } : {} });
const post = async (path, body) => (await postRequest(path, body)).json();
const cookieOf = (response) => response.headers.get("set-cookie")?.split(";")[0];
const sha = (value) => createHash("sha256").update(value).digest("hex");
const activityToken = (visitId, writeToken) => sha(`diaphana:visit-activity:v1:${visitId}:${sha(writeToken)}`);
let phone = 1510000000;
const newVisit = async () => {
  const { visitId, doctorToken } = await post("/api/visits", { patientName: "Sample", phone: `+49 ${phone++}`, diagnosis: "sample", level: "adult", marked: [] });
  doctorTokens.set(visitId, doctorToken);
  return visitId;
};
const unlockedVisit = async () => {
  const visitId = await newVisit();
  await post("/api/verify/start", { visitId });
  const checked = await post("/api/verify/check", { visitId, code: "123456" });
  assert.equal(checked.ok, true);
  assert.ok(!JSON.stringify(checked).includes(doctorTokens.get(visitId)));
  return visitId;
};

// A fresh copy of events.mjs behind its own server, with ClickHouse's ping held back for delayMs.
async function freshApp(delayMs) {
  fake.pingDelayMs = delayMs;
  const fresh = await import(`../routes/events.mjs?fresh=${Date.now()}${Math.random()}`);
  const server = http.createServer((req, res) => fresh.routes[`${req.method} ${new URL(req.url, "http://x").pathname}`](req, res));
  await new Promise((ok) => server.listen(0, ok));
  const url = `http://localhost:${server.address().port}`;
  return { fresh, server, url, post: (body) => fetch(`${url}/api/events`, { method: "POST", body: JSON.stringify(body) }) };
}

test("warms the service with /ping and creates both tables before writing", async () => {
  await (await listEvents(await newVisit())).json();
  assert.equal(fake.calls[0].path, "/ping");
  assert.ok(fake.tables.has("visits") && fake.tables.has("visit_events"));
});

test("a tap is accepted at once and the doctor reads the taps back in time order", async () => {
  const id = await unlockedVisit();
  for (const [type, detail] of [["open", ""], ["tap", "anterior-cruciate-ligament"], ["why", "anterior-cruciate-ligament"]]) {
    const r = await postEvent({ visitId: id, type, detail });
    assert.equal(r.status, 202);
    assert.deepEqual(await r.json(), { ok: true });
  }
  await postEvent({ visitId: await unlockedVisit(), type: "tap", detail: "medial-meniscus" });
  const r = await listEvents(id);
  assert.equal(r.status, 200);
  const events = await r.json();
  assert.deepEqual(events.map((e) => e.type), ["open", "tap", "why"]);
  assert.equal(events[1].detail, "anterior-cruciate-ligament");
  assert.ok(!Number.isNaN(Date.parse(events[0].at)));
});

test("a patient question is dropped before inserting and when reading legacy events", async () => {
  const id = await unlockedVisit();
  const detail = "Does the injury explain what I felt last night?";
  for (const type of ["listen", "back", "why", "tap"]) {
    assert.equal((await postEvent({ visitId: id, type, detail })).status, 202);
  }
  await listEvents(id);
  const written = fake.tables.get("visit_events").filter((row) => row.visit_id === id);
  assert.equal(written.length, 4);
  assert.ok(written.every((row) => row.detail === ""));
  fake.tables.get("visit_events").push({ ...written[0], detail });
  assert.ok((await (await listEvents(id)).json()).every((event) => event.detail === ""));
});

test("only the matching doctor token can read a visit's events", async () => {
  const id = await unlockedVisit();
  const other = await newVisit();
  assert.equal((await listEvents(id, "")).status, 403);
  assert.equal((await listEvents(id, "123456")).status, 403);
  assert.equal((await listEvents(id, doctorTokens.get(other))).status, 403);
  assert.equal((await listEvents(id)).status, 200);
});

test("a real stage handover records opens and anatomy taps for its doctor", async (t) => {
  process.env.STAGE_TAKEHOME_2FA = "1";
  t.after(() => { delete process.env.STAGE_TAKEHOME_2FA; });
  const visitId = `stage-${randomUUID()}`;
  const saveKey = randomUUID();
  const input = { visitId, saveKey, phone: "+12025550149", takeHome: { visit: {}, turns: [] } };
  const saved = await postRequest("/api/takehome", input);
  assert.equal(saved.status, 200);
  const { accessPin, writeToken } = await saved.json();
  const openEvent = { visitId, type: "open" };
  assert.equal((await postEvent(openEvent)).status, 403);
  const pending = await postRequest("/api/verify/start", { visitId, accessPin });
  assert.equal(pending.status, 200);
  assert.equal((await postEvent(openEvent, cookieOf(pending))).status, 403);
  const verified = await postRequest("/api/verify/check", { visitId, code: "123456" }, cookieOf(pending));
  const cookie = cookieOf(verified);
  assert.equal((await postRequest("/api/takehome/open", { visitId }, cookie)).status, 200);
  assert.equal((await postEvent(openEvent, cookie)).status, 202);
  assert.equal((await postEvent({ visitId, type: "tap", detail: "anterior_cruciate_ligament" }, cookie)).status, 202);
  assert.equal((await postEvent({ visitId, type: "tap", detail: "Synthetic question" }, cookie)).status, 400);
  assert.equal((await postEvent({ visitId, type: "listen" }, cookie)).status, 400);
  const token = activityToken(visitId, writeToken);
  assert.equal((await listEvents(visitId, accessPin)).status, 403);
  assert.equal((await listEvents(visitId, saveKey)).status, 403);
  assert.equal((await listEvents(visitId, activityToken(visitId, saveKey))).status, 403);
  assert.equal((await listEvents(visitId, writeToken)).status, 403);
  assert.equal((await listEvents(visitId, activityToken(`stage-${randomUUID()}`, writeToken))).status, 403);
  assert.equal((await fetch(`${base()}/api/events?visitId=${visitId}`, { headers: { Cookie: cookie } })).status, 403);
  assert.equal((await postRequest("/api/takehome", { ...input, writeToken: token })).status, 403);
  const read = await listEvents(visitId, token);
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json()).map(({ type, detail }) => ({ type, detail })), [
    { type: "open", detail: "" },
    { type: "tap", detail: "anterior_cruciate_ligament" },
  ]);
});

test("the fixed-code stage has no activity even after its take-home opens", async () => {
  const visitId = `stage-${randomUUID()}`;
  const saveKey = randomUUID();
  const saved = await postRequest("/api/takehome", { visitId, saveKey, sample: true, takeHome: { visit: {}, turns: [] } });
  assert.equal(saved.status, 200);
  const { accessPin, writeToken } = await saved.json();
  const opened = await postRequest("/api/verify/start", { visitId, accessPin });
  const cookie = cookieOf(opened);
  assert.equal((await postRequest("/api/takehome/open", { visitId }, cookie)).status, 200);
  assert.equal((await postEvent({ visitId, type: "open" }, cookie)).status, 403);
  assert.equal((await listEvents(visitId, activityToken(visitId, writeToken))).status, 403);
});

test("POST answers before a slow ClickHouse wakes up", async () => {
  const id = await unlockedVisit();
  const { server, url, post } = await freshApp(1500);
  const started = Date.now();
  assert.equal((await post({ visitId: id, type: "tap", detail: "x" })).status, 202);
  assert.ok(Date.now() - started < 1000, "POST waited for ClickHouse");
  fake.pingDelayMs = 0;
  await listEvents(id, doctorTokens.get(id), url);
  server.close();
});

test("rejects an unknown type and a malformed visitId without writing", async () => {
  const before = fake.tables.get("visit_events").length;
  assert.equal((await postEvent({ visitId: "c".repeat(24), type: "delete" })).status, 400);
  assert.equal((await postEvent({ visitId: "x'; DROP TABLE visits", type: "tap" })).status, 400);
  assert.equal((await listEvents("")).status, 400);
  assert.equal(fake.tables.get("visit_events").length, before);
});

test("a made-up visit, and one whose code has not passed, get 403 and write nothing", async () => {
  const before = fake.tables.get("visit_events").length;
  for (const visitId of ["nope-not-a-visit", "1".repeat(24), await newVisit()]) {
    const r = await postEvent({ visitId, type: "tap", detail: "x" });
    assert.equal(r.status, 403);
    assert.equal((await r.json()).error.code, "locked");
  }
  await listEvents(await newVisit());
  assert.equal(fake.tables.get("visit_events").length, before);
});

test("the app's sample visit has no code and its taps are still stored", async () => {
  assert.equal((await postEvent({ visitId: "sample", type: "tap", detail: "anterior-cruciate-ligament" })).status, 202);
  await listEvents(await newVisit());
  assert.equal((await listEvents("sample")).status, 403);
  assert.equal(fake.tables.get("visit_events").filter((row) => row.visit_id === "sample").at(-1).detail, "anterior-cruciate-ligament");
});

test("the visitId reaches the SELECT as a bound parameter, not inside the SQL", async () => {
  const id = await newVisit();
  await listEvents(id);
  const select = fake.calls.filter((c) => c.sql.startsWith("SELECT")).pop();
  assert.ok(!select.sql.includes(id));
});

test("storeVisit writes the visit without the phone number or the name", async () => {
  await mod.storeVisit("e".repeat(24), { patientName: "Lukas", diagnosis: "partial ACL tear", level: "adult", marked: ["anterior-cruciate-ligament"] });
  const row = fake.tables.get("visits").find((r) => r.visit_id === "e".repeat(24));
  assert.deepEqual(Object.keys(row).sort(), ["created_at", "diagnosis", "level", "marked", "visit_id"]);
  assert.equal(row.diagnosis, "partial ACL tear");
});

test("a failed insert is logged and later writes still go through", async (t) => {
  const id = await unlockedVisit();
  const logged = t.mock.method(console, "error", () => {});
  fake.failInsert = true;
  await postEvent({ visitId: id, type: "tap", detail: "tibia" });
  await (await listEvents(id)).json();
  fake.failInsert = false;
  assert.equal(logged.mock.callCount(), 1);
  await postEvent({ visitId: id, type: "tap", detail: "femur" });
  assert.deepEqual((await (await listEvents(id)).json()).map((e) => e.detail), ["femur"]);
});

test("taps that arrive while ClickHouse wakes go out as one INSERT, in order, with distinct times", async () => {
  const id = await unlockedVisit();
  const { server, url, post } = await freshApp(300);
  const inserts = () => fake.calls.filter((c) => c.sql === "INSERT INTO visit_events FORMAT JSONEachRow").length;
  const before = inserts();
  const taps = Array.from({ length: 20 }, (_, i) => i % 2 === 0 ? "tibia" : "femur");
  for (const detail of taps) assert.equal((await post({ visitId: id, type: "tap", detail })).status, 202);
  fake.pingDelayMs = 0;
  const events = await (await listEvents(id, doctorTokens.get(id), url)).json();
  server.close();
  assert.deepEqual(events.map((e) => e.detail), taps);
  assert.equal(new Set(events.map((e) => e.at)).size, 20);
  assert.equal(inserts() - before, 1);
});

test("when ClickHouse is busy (503) the taps wait and go out with the next write", async (t) => {
  const id = await unlockedVisit();
  const logged = t.mock.method(console, "error", () => {});
  fake.failInsert = 503;
  await postEvent({ visitId: id, type: "tap", detail: "tibia" });
  await (await listEvents(id)).json();
  fake.failInsert = false;
  assert.ok(logged.mock.callCount() >= 1);
  await postEvent({ visitId: id, type: "tap", detail: "femur" });
  assert.deepEqual((await (await listEvents(id)).json()).map((e) => e.detail), ["tibia", "femur"]);
});

test("a tap that waits on a busy ClickHouse goes out on its own, with no later write", async (t) => {
  const id = await unlockedVisit();
  t.mock.method(console, "error", () => {});
  fake.failInsert = 503;
  await postEvent({ visitId: id, type: "tap", detail: "last" });
  await new Promise((ok) => setTimeout(ok, 100));
  fake.failInsert = false;
  await new Promise((ok) => setTimeout(ok, 400));
  assert.ok(fake.tables.get("visit_events").some((r) => r.visit_id === id), "the retry did not run");
});

test("no more than 5000 rows wait while ClickHouse is away; the oldest go first", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const id = await newVisit();
  const { fresh, server, url } = await freshApp(500);
  for (let i = 0; i < 5003; i++) fresh.storeVisit(`cap-${i}`, { diagnosis: "", level: "adult", marked: [] });
  fake.pingDelayMs = 0;
  await listEvents(id, doctorTokens.get(id), url);
  server.close();
  const ids = fake.tables.get("visits").filter((r) => r.visit_id.startsWith("cap-")).map((r) => r.visit_id);
  assert.equal(ids.length, 5000);
  assert.equal(ids[0], "cap-3");
  assert.equal(logged.mock.callCount(), 3);
});

test("health says whether ClickHouse is set up", () => {
  assert.deepEqual(mod.health(), { clickhouse: true });
});
