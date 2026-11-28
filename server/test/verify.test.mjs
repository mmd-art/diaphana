import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { handleVisits } from "../verify.mjs";

// A local stand-in for Vonage that only knows code 123456 and allows 3 tries, like Verify v2.
const calls = [];
const requests = new Map();
let fake, app;

before(async () => {
  fake = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : null;
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      const send = (status, obj) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(obj ? JSON.stringify(obj) : ""); };
      if (req.method === "POST" && req.url === "/v2/verify") {
        const id = `req-${requests.size + 1}-${calls.length}`;
        requests.set(id, { tries: 0, done: false });
        return send(202, { request_id: id });
      }
      const id = req.url.split("/").pop();
      const r = requests.get(id);
      if (req.method === "DELETE") { requests.delete(id); return send(204); }
      if (!r || r.done) return send(404, { title: "Not Found" });
      if (body.code === "123456") { r.done = true; return send(200, { request_id: id, status: "completed" }); }
      if (++r.tries >= 3) { requests.delete(id); return send(410, { title: "Gone" }); }
      return send(400, { title: "Invalid Code" });
    });
  });
  await new Promise((ok) => fake.listen(0, ok));
  process.env.VONAGE_BASE_URL = `http://localhost:${fake.address().port}`;
  process.env.VONAGE_API_KEY = "key";
  process.env.VONAGE_API_SECRET = "secret";
  app = http.createServer((req, res) => {
    if (!handleVisits(req, res, new URL(req.url, "http://x").pathname)) { res.writeHead(404); res.end("{}"); }
  });
  await new Promise((ok) => app.listen(0, ok));
});

after(() => { fake.close(); app.close(); });

const api = async (path, body) => {
  const res = await fetch(`http://localhost:${app.address().port}${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

const newVisit = async () =>
  (await api("/api/visits", { patientName: "Sample Patient", phone: "+49 151 2345678", diagnosis: "sample", level: "adult", marked: ["left-atrium"] })).body.visitId;

test("rejects a phone number that is not international", async () => {
  assert.equal((await api("/api/visits", { phone: "12" })).status, 400);
});

test("sends a 6-digit SMS code to the visit's number with Basic auth", async () => {
  const visitId = await newVisit();
  assert.deepEqual((await api("/api/verify/start", { visitId })).body, { sent: true });
  const start = calls.findLast((c) => c.url === "/v2/verify");
  assert.equal(start.auth, "Basic " + Buffer.from("key:secret").toString("base64"));
  assert.deepEqual(start.body.workflow, [{ channel: "sms", to: "491512345678" }]);
  assert.equal(start.body.code_length, 6);
});

test("the visit is returned only after the right code, without the phone number", async () => {
  const visitId = await newVisit();
  await api("/api/verify/start", { visitId });
  assert.deepEqual((await api("/api/verify/check", { visitId, code: "000000" })).body, { ok: false, reason: "wrong" });
  const r = await api("/api/verify/check", { visitId, code: "123456" });
  assert.equal(r.body.ok, true);
  assert.equal(r.body.visit.visitId, visitId);
  assert.deepEqual(r.body.visit.marked, ["left-atrium"]);
  assert.equal(r.body.visit.phone, undefined);
  assert.deepEqual((await api("/api/verify/check", { visitId, code: "123456" })).body, { ok: false }); // single use
});

test("three wrong codes end the request, and a resend works", async () => {
  const visitId = await newVisit();
  await api("/api/verify/start", { visitId });
  await api("/api/verify/check", { visitId, code: "111111" });
  await api("/api/verify/check", { visitId, code: "222222" });
  assert.deepEqual((await api("/api/verify/check", { visitId, code: "333333" })).body, { ok: false, reason: "expired" });
  await api("/api/verify/start", { visitId });
  assert.equal((await api("/api/verify/check", { visitId, code: "123456" })).body.ok, true);
});

test("a resend cancels the open request first", async () => {
  const visitId = await newVisit();
  await api("/api/verify/start", { visitId });
  const first = calls.findLast((c) => c.url === "/v2/verify");
  const firstId = requests.size && [...requests.keys()].pop();
  await api("/api/verify/start", { visitId });
  assert.ok(first);
  assert.ok(calls.some((c) => c.method === "DELETE" && c.url.endsWith(firstId)));
});

test("unknown visits and malformed codes never reach Vonage", async () => {
  const before = calls.length;
  assert.equal((await api("/api/verify/start", { visitId: "nope" })).status, 404);
  assert.deepEqual((await api("/api/verify/check", { visitId: "nope", code: "123456" })).body, { ok: false });
  const visitId = await newVisit();
  assert.deepEqual((await api("/api/verify/check", { visitId, code: "12ab" })).body, { ok: false });
  assert.equal(calls.length, before);
});

test("a body that is not JSON gets a 400, not a crash", async () => {
  const res = await fetch(`http://localhost:${app.address().port}/api/visits`, { method: "POST", body: "{nope" });
  assert.equal(res.status, 400);
});
