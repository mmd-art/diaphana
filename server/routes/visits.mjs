// Visits and the patient's phone code (Vonage Verify). Shapes: docs/CONTRACTS.md.
// Visits live in memory; a copy goes to ClickHouse for the doctor's view (events.mjs).
import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { send, readJson } from "../lib/http.mjs";
import { storeVisit } from "./events.mjs";

const vonageUrl = () => `${process.env.VONAGE_BASE_URL || "https://api.nexmo.com"}/v2/verify`;
const vonageAuth = () => (process.env.VONAGE_API_KEY && process.env.VONAGE_API_SECRET)
  ? "Basic " + Buffer.from(`${process.env.VONAGE_API_KEY}:${process.env.VONAGE_API_SECRET}`).toString("base64") : "";
const vonage = (method, requestId, body) => fetch(`${vonageUrl()}/${encodeURIComponent(requestId)}`, {
  method, headers: { Authorization: vonageAuth(), "Content-Type": "application/json" },
  body: body && JSON.stringify(body), signal: AbortSignal.timeout(20_000),
});
const visits = new Map();
const MAX_VISITS = 500, MAX_CODE_TRIES = 5, RESEND_WAIT_MS = 30_000, SETTLE_MS = 10_000;
const COOKIE_SECONDS = 3600;

const cookieName = (visitId) => `diaphana_visit_${visitId}`;
const browserToken = (req, visitId) => {
  const prefix = cookieName(visitId) + "=";
  return req?.headers.cookie?.split(";").map((entry) => entry.trim()).find((entry) => entry.startsWith(prefix))?.slice(prefix.length);
};

function setBrowserToken(req, res, visitId) {
  const token = randomBytes(32).toString("hex");
  const local = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host ?? "");
  res.setHeader("Set-Cookie", `${cookieName(visitId)}=${token}; Path=/api; Max-Age=${COOKIE_SECONDS}; HttpOnly; SameSite=Strict${local && !req.socket.encrypted ? "" : "; Secure"}`);
  return token;
}

// POST /api/visits  { patientName, phone, diagnosis, level, marked }  ->  { visitId }
async function createVisit(req, res) {
  let body;
  try { body = await readJson(req, 600_000); } catch (e) { return send(res, 400, { error: { code: "bad_request", message: e.message } }); }
  const phone = String(body.phone || "").replace(/[\s()+-]/g, "");
  if (!/^[1-9]\d{7,14}$/.test(phone)) return send(res, 400, { error: { code: "bad_phone", message: "Enter the mobile number with its country code." } });
  const text = (v, max) => String(v ?? "").slice(0, max);
  const visit = {
    patientName: text(body.patientName, 80), diagnosis: text(body.diagnosis, 200), level: text(body.level, 12),
    marked: Array.isArray(body.marked) ? body.marked.slice(0, 40).map((m) => text(m, 80)) : [],
  };
  if (visits.size >= MAX_VISITS) visits.delete(visits.keys().next().value);
  const visitId = randomBytes(12).toString("hex");
  const accessPin = body.requirePin === true ? String(randomInt(1_000_000)).padStart(6, "0") : "";
  const gate = accessPin ? { accessPin, pinTries: 0, busy: false, pending: "", session: "", sessionUntil: 0 } : null;
  visits.set(visitId, { visit, phone, requestId: "", verified: false, tries: 0, sentAt: 0, gate });
  storeVisit(visitId, visit);
  send(res, 200, accessPin ? { visitId, accessPin } : { visitId });
}

// POST /api/verify/start  { visitId }  ->  { sent: true }   (Vonage texts the code)
async function verifyStart(req, res) {
  if (!vonageAuth()) return send(res, 503, { error: { code: "no_key", message: "Vonage keys are not set on the server." } });
  let body;
  try { body = await readJson(req); } catch (e) { return send(res, 400, { error: { code: "bad_request", message: e.message } }); }
  const visitId = String(body.visitId || "");
  const entry = visits.get(visitId);
  if (!entry) return send(res, 404, { error: { code: "no_visit", message: "This visit does not exist." } });
  const { gate } = entry;
  if (gate) {
    if (gate.pinTries >= MAX_CODE_TRIES) return send(res, 429, { error: { code: "pin_locked", message: "Too many incorrect PINs. Ask your doctor for a new visit link." } });
    const pin = String(body.accessPin ?? "");
    if (!/^\d{6}$/.test(pin) || !timingSafeEqual(Buffer.from(pin), Buffer.from(gate.accessPin))) {
      gate.pinTries += 1;
      return send(res, 403, { error: { code: "wrong_pin", message: "Enter the six-digit PIN your doctor gave you." } });
    }
    if (gate.busy) return send(res, 409, { error: { code: "verify_busy", message: "Verification is in progress. Try again in a moment." } });
  }
  if (Date.now() - entry.sentAt < RESEND_WAIT_MS) return send(res, 429, { error: { code: "too_soon", message: "A code was just sent. Wait half a minute before sending another." } });
  if (gate) gate.busy = true;
  try {
    // Vonage refuses a second code to the same number while one is open, so a resend cancels the old one first.
    if (entry.requestId) await vonage("DELETE", entry.requestId).catch(() => {});
    const r = await fetch(vonageUrl(), {
      method: "POST",
      headers: { Authorization: vonageAuth(), "Content-Type": "application/json" },
      body: JSON.stringify({ brand: "Body Explained", code_length: 6, locale: "en-gb", workflow: [{ channel: "sms", to: entry.phone }] }),
      signal: AbortSignal.timeout(20_000),
    });
    const json = await r.json().catch(() => ({}));
    if (r.status === 409) return send(res, 409, { error: { code: "code_open", message: "A code for this number is still open. Wait a minute, then send a new one." } });
    if (!r.ok || !json.request_id) return send(res, 502, { error: { code: "vonage_error", message: json.detail || json.title || "The code could not be sent." } });
    entry.requestId = json.request_id; entry.sentAt = Date.now(); entry.tries = 0;
    if (gate) {
      gate.pinTries = 0;
      gate.pending = setBrowserToken(req, res, visitId);
    }
    send(res, 200, { sent: true });
  } catch { send(res, 504, { error: { code: "timeout", message: "The text message service did not answer." } }); }
  finally { if (gate) gate.busy = false; }
}

// POST /api/verify/check  { visitId, code }  ->  { ok: true, visit } | { ok: false }
// The visit is never returned before the code has been checked.
async function verifyCheck(req, res) {
  let body;
  try { body = await readJson(req); } catch (e) { return send(res, 400, { error: { code: "bad_request", message: e.message } }); }
  const visitId = String(body.visitId || "");
  const entry = visits.get(visitId);
  const code = String(body.code || "");
  if (!entry || !entry.requestId) return send(res, 409, { ok: false, error: { code: "not_started", message: "No code has been sent for this visit." } });
  const { gate } = entry;
  if (gate && (!gate.pending || browserToken(req, visitId) !== gate.pending)) {
    return send(res, 403, { ok: false, error: { code: "pin_required", message: "Enter your visit PIN in this browser first." } });
  }
  if (gate && gate.busy) return send(res, 409, { ok: false, error: { code: "verify_busy", message: "Verification is in progress. Try again in a moment." } });
  if (!(gate ? /^\d{6}$/ : /^\d{4,10}$/).test(code)) return send(res, 400, { ok: false, error: { code: "bad_code", message: "Enter the numeric code from your text message." } });
  if (!gate && entry.verified) return send(res, 200, { ok: true, visit: entry.visit });
  if (entry.tries >= MAX_CODE_TRIES) return send(res, 429, { ok: false, error: { code: "too_many_tries", message: "Too many wrong codes. Send a new one." } });
  if (gate) gate.busy = true;
  entry.tries += 1;
  try {
    const r = await vonage("POST", entry.requestId, { code });
    if (r.ok) {
      entry.verified = true;
      if (gate) {
        gate.pending = "";
        gate.session = setBrowserToken(req, res, visitId);
        gate.sessionUntil = Date.now() + COOKIE_SECONDS * 1000;
        entry.requestId = "";
      }
      return send(res, 200, { ok: true, visit: entry.visit });
    }
    if (r.status === 400) return send(res, 200, { ok: false });
    // Vonage answers 404 for a request it has just created (measured 28/11: 404 at +0 s, 400 at +3 s), so that is not an expired code.
    if (r.status === 404 && Date.now() - entry.sentAt < SETTLE_MS) { entry.tries -= 1; return send(res, 200, { ok: false }); }
    // 404, 409 and 410: the code timed out, was used, or had too many wrong tries; only a new code helps.
    if ([404, 409, 410].includes(r.status)) {
      entry.requestId = ""; entry.sentAt = 0;
      if (gate) gate.pending = "";
      return send(res, 410, { ok: false, error: { code: "expired", message: gate ? "This code has expired. Request a new text message." : "This code has expired. Ask your doctor to send a new one." } });
    }
    send(res, 502, { ok: false, error: { code: "vonage_error", message: "The code could not be checked." } });
  } catch { send(res, 504, { ok: false, error: { code: "timeout", message: "The code could not be checked." } }); }
  finally { if (gate) gate.busy = false; }
}

// Used by events.mjs: only a patient who passed the code may add to their visit's record.
export function isUnlocked(visitId, req) {
  const entry = visits.get(String(visitId));
  if (!entry?.verified) return false;
  const { gate } = entry;
  return !gate || (Date.now() < gate.sessionUntil && browserToken(req, visitId) === gate.session);
}

export const routes = { "POST /api/visits": createVisit, "POST /api/verify/start": verifyStart, "POST /api/verify/check": verifyCheck };
export const health = () => ({ vonage: Boolean(vonageAuth()) });
