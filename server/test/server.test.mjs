import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
let child, base;

// Every key named in .env is set empty, so env.mjs leaves it unset and the server makes no paid warm-up calls
function blankKeys() {
  const env = { ...process.env };
  const file = path.join(ROOT, ".env");
  if (existsSync(file)) for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (m) env[m[1]] = "";
  }
  return env;
}

const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });

function raw(port, line) {
  return new Promise((ok) => {
    const sock = net.connect(port, "127.0.0.1", () => sock.write(`${line}\r\nHost: x\r\nConnection: close\r\n\r\n`));
    let data = "";
    sock.on("data", (d) => (data += d)).on("close", () => ok(data.split("\r\n")[0])).on("error", () => ok(""));
  });
}

before(async () => {
  const port = await freePort();
  child = spawn(process.execPath, [path.join(ROOT, "server", "server.mjs")], { env: { ...blankKeys(), F13_OPERATOR_TOKEN: "", ENABLE_LEGACY_PAGES: "", PORT: String(port), HOST: "127.0.0.1" }, stdio: "ignore" });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${base}/api/health`)).ok) return; } catch {}
    await new Promise((ok) => setTimeout(ok, 100));
  }
  throw new Error("server did not start");
});

after(() => child.kill());

test("the main server disables new F13 drawings without an operator credential", async () => {
  const res = await fetch(`${base}/api/diagram`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ request: "a knee" }),
  });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, "diagram_disabled");
});

test("a malformed escape in the path is a 400 and the server keeps answering (AI pentest finding)", async () => {
  assert.equal((await fetch(`${base}/%E0%A4%A`)).status, 400);
  assert.equal((await fetch(`${base}/atlas/%ZZ`)).status, 400);
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
});

test("a request URL that cannot be parsed is a 500, not a crash", async () => {
  assert.match(await raw(new URL(base).port, "GET http://[ HTTP/1.1"), /^HTTP\/1\.1 500/);
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
});

test("an encoded path traversal is still refused", async () => {
  assert.equal((await fetch(`${base}/%2e%2e%2f%2e%2e%2fpackage.json`)).status, 403);
});

test("the main server hides standalone legacy pages by default", async () => {
  for (const path of ["/live", "/body3d/", "/patient/", "/prototype/index.html"]) {
    assert.equal((await fetch(base + path, { redirect: "manual" })).status, 404);
  }
  assert.equal((await fetch(base + "/", { redirect: "manual" })).status, 200);
});
