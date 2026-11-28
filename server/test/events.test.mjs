import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

// A local stand-in for ClickHouse's HTTP interface: /ping, CREATE TABLE, INSERT ... FORMAT JSONEachRow,
// and the one SELECT events.mjs sends. It checks the auth headers like the real service.
// It also plays a Vonage that passes every code, so a test can unlock a visit through the real visits routes.
const fake = { tables: new Map(), calls: [], pingDelayMs: 0, failInsert: false };
let ch, app, mod;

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
        if (fake.failInsert) return reply(500, "Code: 241. MEMORY_LIMIT_EXCEEDED");
        if (!fake.tables.has(m[1])) return reply(404, "UNKNOWN_TABLE");
        fake.tables.get(m[1]).push(...raw.trim().split("\n").map((l) => JSON.parse(l)));
        return reply(200, "");
      }
      if (sql.startsWith("SELECT type, detail") && sql.includes("{v:String}")) {
        const v = url.searchParams.get("param_v");
        const data = fake.tables.get("visit_events").filter((r) => r.visit_id === v)
          .sort((a, b) => a.at.localeCompare(b.at))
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
  process.env.VONAGE_BASE_URL = process.env.CLICKHOUSE_URL;
  process.env.VONAGE_API_KEY = "key";
  process.env.VONAGE_API_SECRET = "secret";
  mod = await import("../routes/events.mjs");
  const visits = await import("../routes/visits.mjs");
  const routes = { ...mod.routes, ...visits.routes };
  app = http.createServer((req, res) => {
    const handler = routes[`${req.method} ${new URL(req.url, "http://x").pathname}`];
    if (handler) return handler(req, res);
    res.writeHead(404); res.end("{}");
  });
  await new Promise((ok) => app.listen(0, ok));
});

after(() => { ch.close(); app.close(); });

const base = () => `http://localhost:${app.address().port}`;
const postEvent = (body) => fetch(`${base()}/api/events`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const listEvents = (visitId) => fetch(`${base()}/api/events?visitId=${encodeURIComponent(visitId)}`);
const post = async (path, body) => (await fetch(`${base()}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
let phone = 1510000000;
const newVisit = async () => (await post("/api/visits", { patientName: "Sample", phone: `+49 ${phone++}`, diagnosis: "sample", level: "adult", marked: [] })).visitId;
const unlockedVisit = async () => {
  const visitId = await newVisit();
  await post("/api/verify/start", { visitId });
  assert.equal((await post("/api/verify/check", { visitId, code: "123456" })).ok, true);
  return visitId;
};

test("warms the service with /ping and creates both tables before writing", async () => {
  await (await listEvents("warm")).json();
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

test("POST answers before a slow ClickHouse wakes up", async () => {
  // A fresh import gets its own warm-up, so the slow ping really sits in front of this write.
  const id = await unlockedVisit();
  fake.pingDelayMs = 1500;
  const fresh = await import(`../routes/events.mjs?slow=${Date.now()}`);
  const server = http.createServer((req, res) => fresh.routes[`${req.method} ${new URL(req.url, "http://x").pathname}`](req, res));
  await new Promise((ok) => server.listen(0, ok));
  try {
    const started = Date.now();
    const r = await fetch(`http://localhost:${server.address().port}/api/events`, { method: "POST", body: JSON.stringify({ visitId: id, type: "tap", detail: "x" }) });
    assert.equal(r.status, 202);
    assert.ok(Date.now() - started < 1000, "POST waited for ClickHouse");
  } finally {
    fake.pingDelayMs = 0;
    await fetch(`http://localhost:${server.address().port}/api/events?visitId=${id}`);
    server.close();
  }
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
  await listEvents("warm");
  assert.equal(fake.tables.get("visit_events").length, before);
});

test("the visitId reaches the SELECT as a bound parameter, not inside the SQL", async () => {
  await listEvents("d".repeat(24));
  const select = fake.calls.filter((c) => c.sql.startsWith("SELECT")).pop();
  assert.ok(!select.sql.includes("d".repeat(24)));
});

test("storeVisit writes the visit without the phone number or the name", async () => {
  await mod.storeVisit("e".repeat(24), { patientName: "Maria", diagnosis: "partial ACL tear", level: "adult", marked: ["anterior-cruciate-ligament"] });
  const row = fake.tables.get("visits").find((r) => r.visit_id === "e".repeat(24));
  assert.deepEqual(Object.keys(row).sort(), ["created_at", "diagnosis", "level", "marked", "visit_id"]);
  assert.equal(row.diagnosis, "partial ACL tear");
});

test("a failed insert is logged and later writes still go through", async (t) => {
  const id = await unlockedVisit();
  await listEvents("warm");
  const logged = t.mock.method(console, "error", () => {});
  fake.failInsert = true;
  await postEvent({ visitId: id, type: "tap", detail: "one" });
  await (await listEvents(id)).json();
  fake.failInsert = false;
  assert.equal(logged.mock.callCount(), 1);
  await postEvent({ visitId: id, type: "tap", detail: "two" });
  assert.deepEqual((await (await listEvents(id)).json()).map((e) => e.detail), ["two"]);
});

test("health says whether ClickHouse is set up", () => {
  assert.deepEqual(mod.health(), { clickhouse: true });
});
