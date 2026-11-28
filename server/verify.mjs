// Visits and the phone code that opens them (docs/CONTRACTS.md "Visits", "Phone code").
import { randomUUID } from "node:crypto";
import { normalisePhone, startVerification, checkCode, cancelVerification } from "./vonage.mjs";

// In memory until visits move to a real store; a restart drops every visit.
const visits = new Map();

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(JSON.stringify(body));
}

function readJson(req, limit = 2_000_000) { // diagramSvg rides along, and F13 drawings can be large
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch { reject(new Error("invalid json")); } });
    req.on("error", reject);
  });
}

async function createVisit(body, res) {
  const { patientName, phone, diagnosis, level, marked, explain, diagramSvg } = body;
  const to = normalisePhone(phone);
  if (!to) return send(res, 400, { error: "phone must be a full international number, e.g. +49 151 2345678" });
  const visitId = randomUUID();
  visits.set(visitId, { visitId, patientName, phone: to, diagnosis, level, marked, explain, diagramSvg, verifyId: null });
  const appUrl = process.env.APP_URL || `http://localhost:${process.env.PORT || 8787}`;
  send(res, 201, { visitId, link: `${appUrl}/v/${visitId}` });
}

async function start(body, res) {
  const v = visits.get(body.visitId);
  if (!v) return send(res, 404, { error: "visit not found" });
  if (v.verifyId) await cancelVerification(v.verifyId);
  v.verifyId = await startVerification(v.phone);
  send(res, 200, { sent: true });
}

async function check(body, res) {
  const v = visits.get(body.visitId);
  const code = String(body.code ?? "");
  if (!v || !v.verifyId || !/^\d{6}$/.test(code)) return send(res, 200, { ok: false });
  const result = await checkCode(v.verifyId, code);
  if (result !== "ok") {
    if (result === "expired") v.verifyId = null;
    return send(res, 200, { ok: false, reason: result });
  }
  v.verifyId = null;
  const { phone, verifyId, ...visit } = v; // the visit leaves the server only after a passed code (docs/CONTRACTS.md)
  send(res, 200, { ok: true, visit });
}

const routes = { "/api/visits": createVisit, "/api/verify/start": start, "/api/verify/check": check };

// Returns false when the path is not one of ours, so server.mjs can carry on routing.
export function handleVisits(req, res, pathname) {
  const route = req.method === "POST" && routes[pathname];
  if (!route) return false;
  readJson(req)
    .then((body) => route(body ?? {}, res))
    .catch((e) => {
      if (/too large|invalid json/.test(e.message)) return send(res, 400, { error: e.message });
      console.error(e.message);
      send(res, 502, { error: "verification service failed" });
    });
  return true;
}
