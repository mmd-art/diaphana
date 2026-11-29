import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { routes } from "../routes/voice.mjs";

test("speak without a Gradium key returns the missing-key response", async () => {
  const previous = process.env.GRADIUM_API_KEY;
  delete process.env.GRADIUM_API_KEY;
  const app = http.createServer(routes["POST /api/speak"]);
  await new Promise((resolve) => app.listen(0, resolve));
  try {
    const response = await fetch(`http://localhost:${app.address().port}/api/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Sample speech" }),
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "no_key");
  } finally {
    await new Promise((resolve) => app.close(resolve));
    if (previous === undefined) delete process.env.GRADIUM_API_KEY;
    else process.env.GRADIUM_API_KEY = previous;
  }
});

test("voice quotas stop paid calls and keep transcription and read-aloud independent", async (t) => {
  const previous = process.env.GRADIUM_API_KEY;
  process.env.GRADIUM_API_KEY = "fixture";
  const clientFetch = globalThis.fetch;
  const providerCalls = t.mock.method(globalThis, "fetch", async () => new Response("fixture"));
  const app = http.createServer((req, res) => routes[`POST ${req.url}`](req, res));
  await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${app.address().port}`;
  try {
    for (const [route, limit, body] of [
      ["/api/transcribe", 240, Buffer.alloc(4800)],
      ["/api/speak", 120, JSON.stringify({ text: "Sample speech" })],
    ]) {
      const request = () => clientFetch(url + route, { method: "POST", body });
      for (let i = 0; i < limit; i++) {
        const response = await request();
        assert.equal(response.status, 200);
        await response.arrayBuffer();
      }
      const calls = providerCalls.mock.callCount();
      const response = await request();
      assert.equal(response.status, 429);
      assert.equal((await response.json()).error.code, "too_many_voice_requests");
      assert.equal(providerCalls.mock.callCount(), calls);
    }
  } finally {
    await new Promise((resolve) => app.close(resolve));
    if (previous === undefined) delete process.env.GRADIUM_API_KEY;
    else process.env.GRADIUM_API_KEY = previous;
  }
});
