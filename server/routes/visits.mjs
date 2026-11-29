// Visits and the patient's phone code (Vonage Verify). Shapes: docs/CONTRACTS.md.
// Visits live in memory; a copy goes to ClickHouse for the doctor's view (events.mjs).
import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { send, readJson } from "../lib/http.mjs";
import { budget, caller } from "./mri_budget.mjs";
import { storeVisit } from "./events.mjs";
import { sampleTakeHomeEnabled, stageAccessFor } from "./takehome.mjs";

const vonageUrl = () => `${process.env.VONAGE_BASE_URL || "https://api.nexmo.com"}/v2/verify`;
const vonageAuth = () => (process.env.VONAGE_API_KEY && process.env.VONAGE_API_SECRET)
  ? "Basic " + Buffer.from(`${process.env.VONAGE_API_KEY}:${process.env.VONAGE_API_SECRET}`).toString("base64") : "";
const vonage = (method, requestId, body) => fetch(`${vonageUrl()}/${encodeURIComponent(requestId)}`, {
  method, headers: { Authorization: vonageAuth(), "Content-Type": "application/json" },
  body: body && JSON.stringify(body), signal: AbortSignal.timeout(20_000),
});
const visits = new Map();
export const forgetVisit = (visitId) => visits.delete(visitId);
const MAX_VISITS = 500, MAX_CODE_TRIES = 5, RESEND_WAIT_MS = 30_000, SETTLE_MS = 10_000;
const COOKIE_SECONDS = 3600;
const visitCreationsOver = budget(40);
const smsSendsOver = budget(24);
const tooManyRequests = (res) => send(res, 429, { error: { code: "verify_rate_limited", message: "Too many verification requests from this network. Try again in a few minutes." } });

// Wrong PINs and wrong SMS codes are also counted for the address they come from, over all visits (captain,
// 2026-11-29): the count of a visit alone lets one address try a few codes on each of many visits. After
// VERIFY_IP_MAX_WRONG wrong tries within VERIFY_IP_WINDOW_MINUTES the address is refused for
// VERIFY_IP_LOCK_MINUTES, a right PIN or code included. The address is the connection's own; behind a proxy
// that is the proxy for everyone, so TRUST_PROXY=1 takes the first address the proxy names instead.
const positive = (value, fallback) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback);
const ipMaxWrong = () => Math.floor(positive(process.env.VERIFY_IP_MAX_WRONG, 15));
const ipWindowMs = () => positive(process.env.VERIFY_IP_WINDOW_MINUTES, 10) * 60_000;
const ipLockMs = () => positive(process.env.VERIFY_IP_LOCK_MINUTES, 15) * 60_000;
const MAX_ADDRESSES = 5000;
const wrongByAddress = new Map();
const addressOf = (req) => {
  const named = process.env.TRUST_PROXY === "1" ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() : "";
  return (named || String(req.socket?.remoteAddress ?? "")).replace(/^::ffff:/, "") || "unknown";
};
/** Minutes this address is still refused for, or 0. */
function lockedFor(req) {
  const seen = wrongByAddress.get(addressOf(req));
  return seen && Date.now() < seen.until ? Math.max(1, Math.ceil((seen.until - Date.now()) / 60_000)) : 0;
}
function countWrong(req) {
  const address = addressOf(req), now = Date.now();
  let seen = wrongByAddress.get(address);
  if (!seen || now - seen.first > ipWindowMs()) {
    wrongByAddress.delete(address);
    if (wrongByAddress.size >= MAX_ADDRESSES) wrongByAddress.delete(wrongByAddress.keys().next().value);
    seen = { count: 0, first: now, until: 0 };
    wrongByAddress.set(address, seen);
  }
  seen.count += 1;
  if (seen.count >= ipMaxWrong()) seen.until = now + ipLockMs();
}
const refuseAddress = (res, minutes, extra = {}) => send(res, 429, { ...extra, error: { code: "address_locked", message: `Too many wrong codes from this network. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"} and try again.` } });

const newGate = (accessPin, sample = false) => ({ accessPin, sample, pinTries: 0, busy: false, pending: "", session: "", sessionUntil: 0 });

function remember(visitId, visit, phone, gate) {
  if (visits.size >= MAX_VISITS) visits.delete(visits.keys().next().value);
  const entry = { visit, phone, requestId: "", verified: false, tries: 0, sentAt: 0, sending: false, gate };
  visits.set(visitId, entry);
  return entry;
}

function visitEntry(visitId) {
  const known = visits.get(visitId);
  if (known) return known;
  const stage = stageAccessFor(visitId);
  if (stage?.mode !== "sample" && stage?.mode !== "sms") return null;
  return remember(visitId, null, stage.phone, newGate(stage.accessPin, stage.mode === "sample"));
}

export function normalizePhone(value) {
  const phone = String(value ?? "").replace(/[\s()+-]/g, "");
  return /^[1-9]\d{7,14}$/.test(phone) ? phone : "";
}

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

function unlock(req, res, visitId, entry) {
  entry.verified = true;
  if (!entry.gate) return;
  entry.gate.pending = "";
  entry.gate.session = setBrowserToken(req, res, visitId);
  entry.gate.sessionUntil = Date.now() + COOKIE_SECONDS * 1000;
  entry.requestId = "";
}

export function visitCookie(req, visitId) {
  const token = browserToken(req, visitId);
  return /^[a-f0-9]{64}$/.test(token ?? "") ? `${cookieName(visitId)}=${token}` : "";
}

// POST /api/visits  { patientName, phone, diagnosis, level, marked }  ->  { visitId }
async function createVisit(req, res) {
  let body;
  try { body = await readJson(req, 600_000); } catch (e) { return send(res, 400, { error: { code: "bad_request", message: e.message } }); }
  const phone = normalizePhone(body.phone);
  if (!phone) return send(res, 400, { error: { code: "bad_phone", message: "Enter the mobile number with its country code." } });
  if (visitCreationsOver(caller(req))) return tooManyRequests(res);
  const text = (v, max) => String(v ?? "").slice(0, max);
  const visit = {
    patientName: text(body.patientName, 80), diagnosis: text(body.diagnosis, 200), level: text(body.level, 12),
    marked: Array.isArray(body.marked) ? body.marked.slice(0, 40).map((m) => text(m, 80)) : [],
  };
  const visitId = randomBytes(12).toString("hex");
  const accessPin = body.requirePin === true ? String(randomInt(1_000_000)).padStart(6, "0") : "";
  remember(visitId, visit, phone, accessPin ? newGate(accessPin) : null);
  storeVisit(visitId, visit);
  send(res, 200, accessPin ? { visitId, accessPin } : { visitId });
}

// POST /api/verify/start  { visitId }  ->  { sent: true }   (Vonage texts the code)
async function verifyStart(req, res) {
  let body;
  try { body = await readJson(req); } catch (e) { return send(res, 400, { error: { code: "bad_request", message: e.message } }); }
  const visitId = String(body.visitId || "");
  const entry = visitEntry(visitId);
  if (!entry) return send(res, 404, { error: { code: "no_visit", message: "This visit does not exist." } });
  const { gate } = entry;
  const minutes = gate ? lockedFor(req) : 0;
  if (minutes) return refuseAddress(res, minutes);
  if (gate) {
    if (gate.sample && !sampleTakeHomeEnabled()) {
      return send(res, 403, { error: { code: "sample_disabled", message: "Shared sample visits are disabled on this server." } });
    }
    if (gate.pinTries >= MAX_CODE_TRIES) return send(res, 429, { error: { code: "pin_locked", message: "Too many incorrect PINs. Ask your doctor for a new visit link." } });
    const pin = String(body.accessPin ?? "");
    if (!/^\d{6}$/.test(pin) || !timingSafeEqual(Buffer.from(pin), Buffer.from(gate.accessPin))) {
      gate.pinTries += 1;
      countWrong(req);
      return send(res, 403, { error: { code: "wrong_pin", message: "Enter the six-digit PIN your doctor gave you." } });
    }
    if (gate.busy) return send(res, 409, { error: { code: "verify_busy", message: "Verification is in progress. Try again in a moment." } });
    if (gate.sample) {
      gate.pinTries = 0;
      unlock(req, res, visitId, entry);
      return send(res, 200, { opened: true });
    }
  }
  if (!vonageAuth()) return send(res, 503, { error: { code: "no_key", message: "Vonage keys are not set on the server." } });
  if (Date.now() - entry.sentAt < RESEND_WAIT_MS) return send(res, 429, { error: { code: "too_soon", message: "A code was just sent. Wait half a minute before sending another." } });
  if (entry.sending) return send(res, 409, { error: { code: "verify_busy", message: "Verification is in progress. Try again in a moment." } });
  if (smsSendsOver(caller(req))) return tooManyRequests(res);
  entry.sending = true;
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
  finally { entry.sending = false; if (gate) gate.busy = false; }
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
  const minutes = lockedFor(req);
  if (minutes) return refuseAddress(res, minutes, { ok: false });
  if (!gate && entry.verified) return send(res, 200, { ok: true, visit: entry.visit });
  if (entry.tries >= MAX_CODE_TRIES) return send(res, 429, { ok: false, error: { code: "too_many_tries", message: "Too many wrong codes. Send a new one." } });
  if (gate) gate.busy = true;
  entry.tries += 1;
  try {
    const r = await vonage("POST", entry.requestId, { code });
    if (r.ok) {
      unlock(req, res, visitId, entry);
      return send(res, 200, entry.visit ? { ok: true, visit: entry.visit } : { ok: true });
    }
    if (r.status === 400) {
      countWrong(req);
      return send(res, 200, { ok: false });
    }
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
  if (gate?.sample && !sampleTakeHomeEnabled()) return false;
  return !gate || (Date.now() < gate.sessionUntil && browserToken(req, visitId) === gate.session);
}

export const routes = { "POST /api/visits": createVisit, "POST /api/verify/start": verifyStart, "POST /api/verify/check": verifyCheck };
export const health = () => ({ vonage: Boolean(vonageAuth()) });
