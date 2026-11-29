// Body Explained: one small server with no dependencies.
// It serves the app and keeps the partner keys on the server side. The app is the built React stage in
// web/dist (cd web && npm ci && npm run build); until that exists, the frozen reference in prototype/ stands in.
//   node server/server.mjs        then open http://localhost:8787
// To add an endpoint: put it in its own file under server/routes/ (exporting `routes` and `health`)
// and add that file to MODULES below. Who owns which file: docs/LANES.md.
import { ROOT } from "./lib/env.mjs"; // first: loads .env
import http from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { send } from "./lib/http.mjs";
import * as f13 from "./routes/f13.mjs";
import * as visits from "./routes/visits.mjs";
import * as live from "./routes/live.mjs";
import * as voice from "./routes/voice.mjs";
import * as events from "./routes/events.mjs";
import * as mri from "./routes/mri.mjs";
import * as mriRead from "./routes/mri_read.mjs";
import * as sources from "./routes/sources.mjs";
import * as record from "./routes/record.mjs";
import * as assistant from "./routes/assistant.mjs";
import * as treatments from "./routes/treatments.mjs";
import * as takehome from "./routes/takehome.mjs";

const MODULES = [f13, visits, live, voice, events, mri, sources, record, assistant, mriRead, treatments, takehome];
const ROUTES = Object.assign({}, ...MODULES.map((m) => m.routes));
const health = () => Object.assign({ ok: true }, ...MODULES.map((m) => m.health()));

const PROTOTYPE = path.join(ROOT, "prototype");
const BUILT = path.join(ROOT, "web", "dist");
// Checked per request, so a build made while the server runs is picked up without a restart.
const web = () => (existsSync(path.join(BUILT, "index.html")) ? BUILT : PROTOTYPE);
const MOUNTS = {
  "/anatomy/": path.join(ROOT, "frontend", "public", "anatomy"),
  "/atlas/": path.join(ROOT, "atlas", "dist"),
};
const LEGACY_MOUNTS = {
  "/live/": path.join(ROOT, "web", "src", "live"),
  "/body3d/": path.join(ROOT, "web", "src", "body3d"),
  "/patient/": path.join(ROOT, "web", "src", "patient"),
  "/prototype/": PROTOTYPE,
};
const legacyPages = process.env.ENABLE_LEGACY_PAGES === "1";
if (legacyPages) Object.assign(MOUNTS, LEGACY_MOUNTS);
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "127.0.0.1";
const TYPES = { ".html": "text/html; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png", ".glb": "model/gltf-binary", ".woff2": "font/woff2", ".woff": "font/woff", ".md": "text/plain; charset=utf-8" };

async function staticFile(req, res, pathname) {
  const page = pathname + "/";
  if (!legacyPages && Object.keys(LEGACY_MOUNTS).some((prefix) => pathname === prefix.slice(0, -1) || pathname.startsWith(prefix))) {
    return send(res, 404, "Not found", "text/plain");
  }
  if (Object.hasOwn(MOUNTS, page) && page !== "/anatomy/") {
    res.writeHead(302, { Location: page });
    return res.end();
  }
  const mount = Object.keys(MOUNTS).find((m) => pathname.startsWith(m));
  const base = mount ? MOUNTS[mount] : web();
  const sub = mount ? pathname.slice(mount.length - 1) : pathname;
  let rel;
  try { rel = sub === "/" ? "index.html" : decodeURIComponent(sub).replace(/^\/+/, ""); }
  catch { return send(res, 400, "Bad request", "text/plain"); }
  const file = path.resolve(base, rel);
  if (file !== base && !file.startsWith(base + path.sep)) return send(res, 403, "Forbidden", "text/plain");
  try { return send(res, 200, await readFile(file), TYPES[path.extname(file)] || "application/octet-stream"); }
  catch { /* not in this folder */ }
  // The built app has files of its own under a mounted path: its body points are /atlas/body.json and /atlas/body.bin,
  // next to the atlas viewer at /atlas/. Without this the stage says "the 3D body did not load" whenever the server serves it.
  if (mount) {
    const app = web(), own = path.resolve(app, mount.slice(1), rel);
    if (own.startsWith(app + path.sep)) {
      try { return send(res, 200, await readFile(own), TYPES[path.extname(own)] || "application/octet-stream"); } catch { /* not there either */ }
    }
  }
  send(res, 404, "Not found", "text/plain");
}

async function route(req, res) {
  const { pathname } = new URL(req.url, "http://localhost");
  if (req.method === "GET" && pathname === "/api/health") return send(res, 200, health());
  const handler = ROUTES[`${req.method} ${pathname}`];
  if (handler) return handler(req, res);
  if (req.method === "GET") return staticFile(req, res, pathname);
  send(res, 405, "Method not allowed", "text/plain");
}

// One bad request must not take the demo down: an unhandled rejection here would end the whole process
http.createServer((req, res) => {
  route(req, res).catch((e) => {
    console.error(`${req.method} ${req.url}: ${e.message}`);
    if (!res.headersSent) send(res, 500, "Server error", "text/plain");
    else res.destroy();
  });
}).listen(PORT, HOST, () => {
  const h = health();
  const keys = Object.keys(h).filter((k) => k !== "ok").map((k) => `${k} ${h[k] ? "ready" : "no key"}`).join(", ");
  console.log(`Body Explained is running at http://${HOST === "127.0.0.1" ? "localhost" : HOST}:${PORT}  (${keys})`);
});
