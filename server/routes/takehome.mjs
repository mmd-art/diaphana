// Who may write a take-home (captain, 2026-11-29, after the merge of the PIN and SMS hand-over): the visit's
// PIN and its SMS code only read. The first save of a visit makes the server issue a write token of its own,
// handed once to the browser that saved, the doctor's; the server keeps a hash of it, never the token. Every
// later save of that visit needs that token, beside the save key the browser chose itself (saveKeyHash).
// Doctor logins are out of scope: a visit nobody has saved yet can be saved by whoever names it first.
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../lib/env.mjs";
import { send, readJson } from "../lib/http.mjs";
import { forgetLiveVisit } from "./live.mjs";
import { forgetVisit, isUnlocked, normalizePhone } from "./visits.mjs";

const DIR = process.env.TAKEHOME_DIR || path.join(ROOT, "data", "takehome");
const limit = (value, fallback) => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback;
const MAX_ENTRIES = Math.max(1, Math.floor(limit(process.env.TAKEHOME_MAX_ENTRIES, 500)));
const MAX_BYTES = limit(process.env.TAKEHOME_MAX_BYTES, 512_000);
const MAX_AGE_MS = limit(process.env.TAKEHOME_MAX_AGE_DAYS, 30) * 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const validVisit = (id) => typeof id === "string" && id.startsWith("stage-") && UUID.test(id.slice(6));
const fileFor = (id) => path.join(DIR, `${id}.json`);
const SAMPLE_PIN = "123456";
const TOKEN = /^[0-9a-f]{64}$/;
const sha = (value) => createHash("sha256").update(String(value)).digest("hex");
const sameText = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

export const sampleTakeHomeEnabled = () => process.env.STAGE_TAKEHOME_2FA !== "1";

function forget(visitId) {
  rmSync(fileFor(visitId), { force: true });
  forgetLiveVisit(visitId);
  forgetVisit(visitId);
}

function load(visitId) {
  if (!validVisit(visitId)) return null;
  try {
    const file = fileFor(visitId);
    const entry = JSON.parse(readFileSync(file, "utf8"));
    const at = entry?.at ?? statSync(file).mtimeMs;
    if (Date.now() - Number(at) < MAX_AGE_MS) return entry;
    forget(visitId);
  } catch {
    return null;
  }
  return null;
}

function trim() {
  const entries = readdirSync(DIR)
    .filter((name) => name.endsWith(".json") && validVisit(name.slice(0, -5)))
    .flatMap((name) => {
      const visitId = name.slice(0, -5);
      try { return [{ visitId, at: statSync(fileFor(visitId)).mtimeMs }]; } catch { return []; }
    })
    .sort((a, b) => a.at - b.at);
  const excess = Math.max(0, entries.length - MAX_ENTRIES);
  const cutoff = Date.now() - MAX_AGE_MS;
  for (const [index, entry] of entries.entries()) {
    if (index >= excess && entry.at > cutoff) break;
    forget(entry.visitId);
  }
}

export function stageAccessFor(visitId) {
  const entry = load(visitId);
  if (!entry) return null;
  return { mode: entry.mode, accessPin: entry.accessPin, phone: entry.phone };
}

export function ownsTakeHomeActivity(visitId, token) {
  if (sampleTakeHomeEnabled() || !TOKEN.test(token)) return false;
  const entry = load(visitId);
  if (entry?.mode !== "sms" || !TOKEN.test(entry.writeTokenHash ?? "")) return false;
  return sameText(sha(`diaphana:visit-activity:v1:${visitId}:${entry.writeTokenHash}`), token);
}

const bad = (res, message) => send(res, 400, { error: { code: "bad_request", message } });
const locked = (res) => send(res, 403, { error: { code: "locked", message: "Open this visit with the PIN from your doctor first." } });
const saveLocked = (res) => send(res, 403, { error: { code: "locked", message: "Only the doctor's original session can save this visit again." } });

async function save(req, res) {
  if (Number(req.headers["content-length"] || 0) > MAX_BYTES) {
    return send(res, 413, { error: { code: "too_large", message: "The take-home is too large." } });
  }
  let body;
  try { body = await readJson(req, MAX_BYTES); } catch (error) { return bad(res, error.message); }
  const { visitId, saveKey, takeHome } = body ?? {};
  if (!validVisit(visitId)) return bad(res, "Visit ID is missing.");
  if (typeof saveKey !== "string" || !UUID.test(saveKey)) return bad(res, "Visit save key is missing.");
  if (!takeHome?.visit || !Array.isArray(takeHome.turns)) return bad(res, "Take-home is missing.");
  const mode = body.sample === true ? "sample" : "sms";
  if (mode === "sample" && !sampleTakeHomeEnabled()) {
    return send(res, 403, { error: { code: "sample_disabled", message: "Shared sample visits are disabled on this server." } });
  }
  if (mode === "sms" && sampleTakeHomeEnabled()) {
    return send(res, 403, { error: { code: "sms_disabled", message: "This server can share sample visits only." } });
  }
  const phone = mode === "sample" ? "" : normalizePhone(body.phone);
  if (mode === "sms" && !phone) return bad(res, "Enter the mobile number with its country code.");

  const saveKeyHash = createHash("sha256").update(saveKey).digest("hex");
  const before = load(visitId);
  if (before && (before.saveKeyHash !== saveKeyHash || before.mode !== mode || before.phone !== phone)) return saveLocked(res);
  // A visit that is already kept is written again only with the write token the server issued for it. A
  // visit kept before there were tokens has none, and stays as it is.
  const given = String(body.writeToken ?? "");
  if (before && !(TOKEN.test(given) && TOKEN.test(String(before.writeTokenHash ?? "")) && sameText(sha(given), before.writeTokenHash))) return saveLocked(res);
  const writeToken = before ? "" : randomBytes(32).toString("hex");
  const writeTokenHash = before ? before.writeTokenHash : sha(writeToken);
  const draw = randomInt(999_999);
  const accessPin = before?.accessPin ?? (mode === "sample" ? SAMPLE_PIN : String(draw + Number(draw >= Number(SAMPLE_PIN))).padStart(6, "0"));
  try {
    mkdirSync(DIR, { recursive: true, mode: 0o700 });
    const file = fileFor(visitId);
    const payload = JSON.stringify({ mode, phone, saveKeyHash, writeTokenHash, accessPin, takeHome, at: Date.now() });
    if (before) {
      const pending = `${file}.${randomUUID()}.tmp`;
      try {
        writeFileSync(pending, payload, { flag: "wx", mode: 0o600 });
        renameSync(pending, file);
      } finally {
        rmSync(pending, { force: true });
      }
    } else {
      writeFileSync(file, payload, { flag: "wx", mode: 0o600 });
    }
    trim();
  } catch (error) {
    if (error.code === "EEXIST") return saveLocked(res);
    return send(res, 500, { error: { code: "save_failed", message: "The visit could not be saved. Try again." } });
  }
  // The token leaves the server once, with the save that made the visit.
  send(res, 200, writeToken ? { accessPin, writeToken } : { accessPin });
}

async function open(req, res) {
  let body;
  try { body = await readJson(req, 2_000); } catch (error) { return bad(res, error.message); }
  const visitId = body?.visitId;
  if (!validVisit(visitId)) return bad(res, "Visit ID is missing.");
  const entry = load(visitId);
  if (!entry) return send(res, 404, { error: { code: "no_visit", message: "Your doctor has not finished this visit yet." } });
  if (!isUnlocked(visitId, req)) return locked(res);
  send(res, 200, { takeHome: entry.takeHome });
}

export const routes = { "POST /api/takehome": save, "POST /api/takehome/open": open };
export const health = () => ({ sampleTakeHome: sampleTakeHomeEnabled() });
