import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.TAKEHOME_DIR = mkdtempSync(join(tmpdir(), "diaphana-suggest-"));
let reply = { questions: ["Can I still walk on it?", "How long until it heals?", "Will I need surgery?"] };
const gemini = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }));
});
const { routes, cleanSuggestions, _resetSuggestForTests } = await import("../routes/takehome.mjs");
let app;
const VISIT = "stage-1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed";
const slide = { headline: "Your ACL is torn", steps: ["The ligament in the middle of the knee is torn."] };

before(async () => {
  await new Promise((ok) => gemini.listen(0, "127.0.0.1", ok));
  Object.assign(process.env, { GEMINI_BASE_URL: `http://127.0.0.1:${gemini.address().port}/v1beta`, GEMINI_API_KEY: "test", GEMINI_MODEL: "sample-model" });
  app = http.createServer((req, res) => {
    const handler = routes[`${req.method} ${new URL(req.url, "http://x").pathname}`];
    if (handler) return handler(req, res);
    res.writeHead(404).end();
  });
  await new Promise((ok) => app.listen(0, "127.0.0.1", ok));
});
after(() => { app.close(); gemini.close(); });

const ask = (body) => fetch(`http://127.0.0.1:${app.address().port}/api/takehome/suggest`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("cleanSuggestions keeps three distinct short questions not asked already", () => {
  assert.deepEqual(cleanSuggestions({ questions: ["Why me", "why me", "  Can I run  again? ", "one two three four five six seven eight nine ten?", "Asked before?", 7, "Last?", "Too many?"] }, ["asked before?"]),
    ["Why me?", "Can I run again?", "Last?"]);
  assert.deepEqual(cleanSuggestions(null), []);
});

test("a slide gets three questions from the model", async () => {
  _resetSuggestForTests();
  const res = await ask({ visitId: VISIT, slide, asked: [] });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).questions, reply.questions);
});

test("a bad visit id or an empty slide is refused before the model is asked", async () => {
  assert.equal((await ask({ visitId: "nope", slide })).status, 400);
  assert.equal((await ask({ visitId: VISIT, slide: { headline: "", steps: [] } })).status, 400);
});

test("no questions from the model is a failure, so the page keeps its templates", async () => {
  _resetSuggestForTests();
  reply = { questions: [] };
  assert.equal((await ask({ visitId: VISIT, slide })).status, 502);
  reply = { questions: ["Why?"] };
});

test("one address is limited", async () => {
  _resetSuggestForTests();
  let last;
  for (let i = 0; i < 41; i++) last = await ask({ visitId: VISIT, slide });
  assert.equal(last.status, 429);
});
