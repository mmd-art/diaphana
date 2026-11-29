import { test, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
// These tests make wrong tries on purpose, all from this one address: the limit for an address is set out of
// their way here and has tests of its own (verify_address.test.mjs).
process.env.VERIFY_IP_MAX_WRONG = "1000";
const { isUnlocked, routes } = await import("../routes/visits.mjs");

// A local stand-in for Vonage Verify v2 that only knows code 123456.
// Like Vonage, it refuses a second open request to the same number (409).
const calls = [];
const requests = new Map();
const fakeVonage = { maxTries: 100, failDelete: false, settleMs: 0 };
let fake, app, seq = 0;

before(async () => {
  fake = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : null;
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      const send = (status, obj) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(obj ? JSON.stringify(obj) : ""); };
      if (req.method === "POST" && req.url === "/v2/verify") {
        const to = body.workflow[0].to;
        if ([...requests.values()].some((r) => r.to === to && r.state === "open")) return send(409, { title: "Conflict" });
        const id = `req-${++seq}`;
        requests.set(id, { to, tries: 0, state: "open", createdAt: Date.now() });
        return send(202, { request_id: id });
      }
      const id = decodeURIComponent(req.url.split("/").pop());
      const r = requests.get(id);
      if (req.method === "DELETE") {
        if (fakeVonage.failDelete) return send(500, { title: "Server Error" });
        if (!r || r.state !== "open") return send(404, { title: "Not Found" });
        r.state = "cancelled"; return send(204);
      }
      if (!r || r.state === "done" || r.state === "cancelled" || Date.now() - r.createdAt < fakeVonage.settleMs) return send(404, { title: "Not Found" });
      if (r.state === "expired") return send(410, { title: "Gone" });
      if (body.code === "123456") { r.state = "done"; return send(200, { request_id: id, status: "completed" }); }
      if (++r.tries >= fakeVonage.maxTries) { r.state = "expired"; return send(410, { title: "Gone" }); }
      return send(400, { title: "Invalid Code" });
    });
  });
  await new Promise((ok) => fake.listen(0, ok));
  process.env.VONAGE_BASE_URL = `http://localhost:${fake.address().port}`;
  process.env.VONAGE_API_KEY = "key";
  process.env.VONAGE_API_SECRET = "secret";
  app = http.createServer((req, res) => {
    const handler = routes[`${req.method} ${new URL(req.url, "http://x").pathname}`];
    if (handler) return handler(req, res);
    res.writeHead(404); res.end("{}");
  });
  await new Promise((ok) => app.listen(0, ok));
});

after(() => { fake.close(); app.close(); });

beforeEach(() => { fakeVonage.maxTries = 100; fakeVonage.failDelete = false; fakeVonage.settleMs = 0; });

const request = (path, body, cookie) =>
  fetch(`http://localhost:${app.address().port}${path}`, {
    method: "POST", headers: { "Content-Type": "application/json", ...(cookie && { Cookie: cookie }) }, body: JSON.stringify(body),
  });
const api = async (path, body, cookie) => {
  const res = await request(path, body, cookie);
  return { status: res.status, body: await res.json() };
};

// Each visit gets its own number, so the fake's one-open-request rule never crosses tests.
let phone = 1512345000;
const newVisit = async () =>
  (await api("/api/visits", { patientName: "Sample Patient", phone: `+49 ${phone++}`, diagnosis: "sample", level: "adult", marked: ["left-atrium"] })).body.visitId;
const newProtectedVisit = async () =>
  (await api("/api/visits", { patientName: "Sample Patient", phone: `+49 ${phone++}`, diagnosis: "sample", requirePin: true })).body;
const withCookie = async (path, body, cookie) => {
  const res = await request(path, body, cookie);
  const setCookie = res.headers.get("set-cookie");
  return { status: res.status, body: await res.json(), setCookie, cookie: setCookie?.split(";")[0] };
};
const lastRequestId = () => [...requests.keys()].pop();
// Runs a test on a fake clock, so it can skip the 30 s resend wait and the 10 s settle window.
const onFakeClock = (fn) => async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  try { await fn(); } finally { mock.timers.reset(); }
};
const wait = (ms) => mock.timers.tick(ms);

test("sends a 6-digit SMS code with Basic auth", async () => {
  const visitId = await newVisit();
  assert.deepEqual((await api("/api/verify/start", { visitId })).body, { sent: true });
  const start = calls.findLast((c) => c.url === "/v2/verify");
  assert.equal(start.auth, "Basic " + Buffer.from("key:secret").toString("base64"));
  assert.equal(start.body.code_length, 6);
  assert.match(start.body.workflow[0].to, /^49\d+$/);
});

test("a wrong code gets ok:false and the right one still works", async () => {
  const visitId = await newVisit();
  await api("/api/verify/start", { visitId });
  assert.deepEqual(await api("/api/verify/check", { visitId, code: "000000" }), { status: 200, body: { ok: false } });
  assert.equal((await api("/api/verify/check", { visitId, code: "123456" })).body.ok, true);
});

test("the visit is never returned before a passed code, and never carries the phone", async () => {
  const visitId = await newVisit();
  const before = await api("/api/verify/check", { visitId, code: "123456" });
  assert.equal(before.status, 409);
  assert.equal(before.body.visit, undefined);
  await api("/api/verify/start", { visitId });
  const wrong = await api("/api/verify/check", { visitId, code: "000000" });
  assert.equal(wrong.body.visit, undefined);
  const r = await api("/api/verify/check", { visitId, code: "123456" });
  assert.equal(r.body.ok, true);
  assert.deepEqual(r.body.visit.marked, ["left-atrium"]);
  assert.equal(r.body.visit.phone, undefined);
});

test("an expired code gets 410 expired, and the doctor can resend at once", async () => {
  const visitId = await newVisit();
  await api("/api/verify/start", { visitId });
  requests.get(lastRequestId()).state = "expired";
  const r = await api("/api/verify/check", { visitId, code: "123456" });
  assert.equal(r.status, 410);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.error.code, "expired");
  assert.deepEqual((await api("/api/verify/start", { visitId })).body, { sent: true });
  assert.equal((await api("/api/verify/check", { visitId, code: "123456" })).body.ok, true);
});

test("a code Vonage no longer knows (404) also counts as expired", onFakeClock(async () => {
  const visitId = await newVisit();
  await api("/api/verify/start", { visitId });
  wait(11_000);
  requests.delete(lastRequestId());
  const r = await api("/api/verify/check", { visitId, code: "123456" });
  assert.equal(r.status, 410);
  assert.equal(r.body.error.code, "expired");
}));

test("a check right after the send, while Vonage still answers 404, is not an expired code", async () => {
  fakeVonage.settleMs = 60_000;
  const visitId = await newVisit();
  await api("/api/verify/start", { visitId });
  assert.deepEqual(await api("/api/verify/check", { visitId, code: "123456" }), { status: 200, body: { ok: false } });
  fakeVonage.settleMs = 0;
  assert.equal((await api("/api/verify/check", { visitId, code: "123456" })).body.ok, true);
});

test("too many wrong tries: the server stops at 5 without asking Vonage", async () => {
  const visitId = await newVisit();
  await api("/api/verify/start", { visitId });
  for (let i = 0; i < 5; i++) assert.deepEqual((await api("/api/verify/check", { visitId, code: "000000" })).body, { ok: false });
  const sent = calls.length;
  const r = await api("/api/verify/check", { visitId, code: "123456" });
  assert.equal(r.status, 429);
  assert.equal(r.body.error.code, "too_many_tries");
  assert.equal(calls.length, sent);
});

test("too many wrong tries at Vonage (410) ends the code and allows a resend at once", async () => {
  fakeVonage.maxTries = 3;
  const visitId = await newVisit();
  await api("/api/verify/start", { visitId });
  await api("/api/verify/check", { visitId, code: "111111" });
  await api("/api/verify/check", { visitId, code: "222222" });
  const r = await api("/api/verify/check", { visitId, code: "333333" });
  assert.equal(r.status, 410);
  assert.equal(r.body.error.code, "expired");
  assert.deepEqual((await api("/api/verify/start", { visitId })).body, { sent: true });
});

test("a resend within 30 s is refused", async () => {
  const visitId = await newVisit();
  await api("/api/verify/start", { visitId });
  assert.equal((await api("/api/verify/start", { visitId })).status, 429);
});

test("a resend cancels the open request first, so Vonage accepts the new one", onFakeClock(async () => {
  const visitId = await newVisit();
  await api("/api/verify/start", { visitId });
  const firstId = lastRequestId();
  wait(31_000);
  const r = await api("/api/verify/start", { visitId });
  assert.deepEqual(r.body, { sent: true });
  assert.ok(calls.some((c) => c.method === "DELETE" && c.url === `/v2/verify/${firstId}`));
  assert.notEqual(lastRequestId(), firstId);
  assert.equal((await api("/api/verify/check", { visitId, code: "123456" })).body.ok, true);
}));

test("if the cancel fails and Vonage says a code is open, the doctor gets code_open", onFakeClock(async () => {
  const visitId = await newVisit();
  await api("/api/verify/start", { visitId });
  fakeVonage.failDelete = true;
  wait(31_000);
  const r = await api("/api/verify/start", { visitId });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, "code_open");
}));

test("unknown visits and malformed codes never reach Vonage", async () => {
  const sent = calls.length;
  assert.equal((await api("/api/verify/start", { visitId: "nope" })).status, 404);
  assert.equal((await api("/api/verify/check", { visitId: "nope", code: "123456" })).body.ok, false);
  const visitId = await newVisit();
  await api("/api/verify/start", { visitId });
  const after = calls.length;
  assert.equal((await api("/api/verify/check", { visitId, code: "12ab" })).status, 400);
  assert.equal(calls.length, after);
  assert.equal(after, sent + 1);
});

test("a phone number without a country code is refused", async () => {
  assert.equal((await api("/api/visits", { phone: "12" })).status, 400);
});

test("a protected visit sends no SMS without the doctor's PIN", async () => {
  const { visitId, accessPin } = await newProtectedVisit();
  assert.match(accessPin, /^\d{6}$/);
  const sent = calls.length;
  const wrongPin = accessPin === "000000" ? "000001" : "000000";
  for (let i = 0; i < 5; i++) {
    assert.equal((await api("/api/verify/start", { visitId, accessPin: wrongPin })).body.error.code, "wrong_pin");
  }
  assert.equal((await api("/api/verify/start", { visitId, accessPin })).body.error.code, "pin_locked");
  assert.equal(calls.length, sent);
});

test("the PIN and SMS must pass in one browser, and only its rotated session opens the visit", onFakeClock(async () => {
  const { visitId, accessPin } = await newProtectedVisit();
  const started = await withCookie("/api/verify/start", { visitId, accessPin });
  assert.equal(started.status, 200);
  assert.match(started.setCookie, /HttpOnly; SameSite=Strict/);
  const check = { visitId, code: "123456" };
  const before = calls.length;
  assert.equal((await api("/api/verify/check", check)).body.error.code, "pin_required");
  assert.equal(calls.length, before);
  assert.equal(isUnlocked(visitId, { headers: { cookie: started.cookie } }), false);
  assert.deepEqual((await api("/api/verify/check", { visitId, code: "000000" }, started.cookie)).body, { ok: false });
  const verified = await withCookie("/api/verify/check", check, started.cookie);
  assert.equal(verified.body.ok, true);
  assert.equal(verified.body.visit.phone, undefined);
  assert.notEqual(verified.cookie, started.cookie);
  assert.equal(isUnlocked(visitId), false);
  assert.equal(isUnlocked(visitId, { headers: { cookie: started.cookie } }), false);
  assert.equal(isUnlocked(visitId, { headers: { cookie: verified.cookie } }), true);
  assert.equal((await api("/api/verify/check", check, started.cookie)).body.ok, false);
  wait(3_600_000);
  assert.equal(isUnlocked(visitId, { headers: { cookie: verified.cookie } }), false);
}));

test("SMS and visit creation budgets apply across visits before paid sends", onFakeClock(async () => {
  wait(7_200_001);
  const before = calls.length;
  for (let i = 0; i < 24; i++) {
    const visitId = await newVisit();
    assert.equal((await api("/api/verify/start", { visitId })).status, 200);
  }
  const visitId = await newVisit();
  const blocked = await api("/api/verify/start", { visitId });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error.code, "verify_rate_limited");
  assert.equal(calls.length - before, 24);
  for (let i = 25; i < 40; i++) assert.ok(await newVisit());
  assert.equal((await api("/api/visits", { phone: `+49 ${phone++}` })).status, 429);
  wait(600_001);
  assert.equal((await api("/api/verify/start", { visitId })).status, 200);
}));
