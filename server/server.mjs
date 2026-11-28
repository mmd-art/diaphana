// Body Explained: one small server with no dependencies.
// It serves the app from prototype/ and keeps the partner keys on the server side.
//   node server/server.mjs        then open http://localhost:8787
// Keys are read from .env in the repository root (see .env.example). They are never sent to the browser or logged.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handleVisits } from "./verify.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB = path.join(ROOT, "prototype");
const envFile = path.join(ROOT, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && m[2] && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "127.0.0.1";
const F13_URL = "https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1/chat/completions";
const f13Key = () => process.env.F13_API_KEY || process.env.ESPRESSO_API_KEY || "";
const TYPES = { ".html": "text/html; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };

function send(res, status, body, type = "application/json") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readJson(req, limit = 20_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch { reject(new Error("invalid json")); } });
    req.on("error", reject);
  });
}

// POST /api/diagram  { request, labels?, language?, photo? }  ->  { svg, seconds }
async function diagram(req, res) {
  if (!f13Key()) return send(res, 503, { error: { code: "no_key", message: "F13_API_KEY is not set on the server." } });
  let body;
  try { body = await readJson(req); } catch (e) { return send(res, 400, { error: { code: "bad_request", message: e.message } }); }
  const request = typeof body.request === "string" ? body.request.trim() : "";
  if (!request || request.length > 8000) return send(res, 400, { error: { code: "bad_request", message: "request must be 1 to 8000 characters." } });
  const payload = { model: "espresso", messages: [{ role: "user", content: request }] };
  if (body.labels === true) payload.labels = true;
  if (body.photo === true) payload.photo = true;
  if (typeof body.language === "string" && /^[A-Za-z-]{2,8}$/.test(body.language)) payload.language = body.language;
  const started = Date.now();
  try {
    const r = await fetch(F13_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${f13Key()}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(300_000),
    });
    const json = await r.json();
    const seconds = Number(((Date.now() - started) / 1000).toFixed(1));
    if (!r.ok) return send(res, r.status, { error: { code: json?.error?.code || "f13_error", message: json?.error?.message || "F13 could not draw this." }, seconds });
    const out = { svg: json.choices?.[0]?.message?.content || "", seconds };
    if (json.generated_image?.image?.b64_json) out.photo = "data:image/png;base64," + json.generated_image.image.b64_json;
    return send(res, 200, out);
  } catch (e) {
    return send(res, 504, { error: { code: "timeout", message: "F13 did not answer in time." } });
  }
}

async function staticFile(req, res, pathname) {
  const rel = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
  const file = path.resolve(WEB, rel);
  if (file !== WEB && !file.startsWith(WEB + path.sep)) return send(res, 403, "Forbidden", "text/plain");
  try { send(res, 200, await readFile(file), TYPES[path.extname(file)] || "application/octet-stream"); }
  catch { send(res, 404, "Not found", "text/plain"); }
}

http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  if (req.method === "GET" && pathname === "/api/health") return send(res, 200, { ok: true, f13: Boolean(f13Key()), vonage: Boolean(process.env.VONAGE_API_KEY && process.env.VONAGE_API_SECRET) });
  if (req.method === "POST" && pathname === "/api/diagram") return diagram(req, res);
  if (handleVisits(req, res, pathname)) return;
  if (req.method === "GET") return staticFile(req, res, pathname);
  send(res, 405, "Method not allowed", "text/plain");
}).listen(PORT, HOST, () => console.log(`Body Explained is running at http://${HOST === "127.0.0.1" ? "localhost" : HOST}:${PORT}  (F13 key ${f13Key() ? "found" : "missing"})`));
