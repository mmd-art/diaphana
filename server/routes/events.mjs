// Visits and the patient's taps, stored in ClickHouse over its HTTP interface (D-020). Shapes: docs/CONTRACTS.md.
// The patient's app posts taps fire and forget, so POST answers at once and the write runs in the background.
import { readFileSync } from "node:fs";
import { send, readJson } from "../lib/http.mjs";
import { ownsTakeHomeActivity, sampleTakeHomeEnabled, stageAccessFor } from "./takehome.mjs";
import { isUnlocked, ownsVisit } from "./visits.mjs";

const TYPES = new Set(["open", "tap", "why", "simpler", "next", "listen", "back"]);
const VISIT_ID = /^[\w-]{1,64}$/;
const PART_IDS = new Set(["body", "knee"].flatMap((pack) =>
  JSON.parse(readFileSync(new URL(`../../frontend/public/anatomy/${pack}.manifest.json`, import.meta.url), "utf8"))
    .map(({ id }) => id.replaceAll("-", "_"))));
const LEVELS = new Set(["kid", "adult", "senior"]);
const SAMPLE_VISIT = "sample";
// The trial service idles and takes about a minute to wake on the first call.
const TIMEOUT_MS = 90_000;

const configured = () => Boolean(process.env.CLICKHOUSE_URL && process.env.CLICKHOUSE_USER);
const auth = () => ({ "X-ClickHouse-User": process.env.CLICKHOUSE_USER, "X-ClickHouse-Key": process.env.CLICKHOUSE_PASSWORD || "" });
// Strictly increasing, so two taps in the same millisecond keep the order they arrived in.
let lastMs = 0;
const now = () => { lastMs = Math.max(Date.now(), lastMs + 1); return new Date(lastMs).toISOString().replace("T", " ").replace("Z", ""); };

async function query(sql, { body, params = {} } = {}) {
  const url = new URL(process.env.CLICKHOUSE_URL);
  url.searchParams.set("query", sql);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(`param_${k}`, v);
  const r = await fetch(url, { method: "POST", headers: auth(), body, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await r.text();
  if (!r.ok) throw Object.assign(new Error(`ClickHouse answered ${r.status}: ${text.slice(0, 200)}`), { status: r.status });
  return text;
}

let ready;
function ensureReady() {
  ready ??= (async () => {
    const r = await fetch(new URL("/ping", process.env.CLICKHOUSE_URL), { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) throw new Error(`ClickHouse ping answered ${r.status}`);
    await query(`CREATE TABLE IF NOT EXISTS visits (visit_id String, created_at DateTime64(3, 'UTC'),
      diagnosis String, level LowCardinality(String), marked Array(String)) ENGINE = MergeTree ORDER BY visit_id`);
    await query(`CREATE TABLE IF NOT EXISTS visit_events (visit_id String, at DateTime64(3, 'UTC'),
      type LowCardinality(String), detail String) ENGINE = MergeTree ORDER BY (visit_id, at)`);
  })().catch((e) => { ready = undefined; throw e; });
  return ready;
}

// Rows wait in a buffer and go out as one INSERT per table. When ClickHouse is unreachable or busy the rows
// stay for the next try, up to MAX_PENDING, so an outage costs the oldest taps instead of the server's memory.
// Any other refusal drops the batch: retrying a row ClickHouse rejects would block every row after it.
const MAX_PENDING = 5_000;
const pending = { visits: [], visit_events: [] };
let flushing = null;
let retryTimer = null;
const RETRY_MS = Number(process.env.CLICKHOUSE_RETRY_MS) || 5_000;

function write(table, row) {
  if (pending.visits.length + pending.visit_events.length >= MAX_PENDING) {
    const victim = pending.visit_events.length ? "visit_events" : "visits";
    pending[victim].shift();
    console.error(`ClickHouse: ${MAX_PENDING} rows waiting, dropped the oldest ${victim} row`);
  }
  pending[table].push(row);
  return flush();
}

const retryable = (e) => !e.status || [502, 503, 504].includes(e.status);

function flush() {
  flushing ??= drain().finally(() => { flushing = null; });
  return flushing;
}

async function drain() {
  try {
    while (pending.visits.length || pending.visit_events.length) {
      await ensureReady();
      for (const table of Object.keys(pending)) {
        const rows = pending[table].splice(0);
        if (!rows.length) continue;
        try {
          await query(`INSERT INTO ${table} FORMAT JSONEachRow`, { body: rows.map((r) => JSON.stringify(r)).join("\n") });
        } catch (e) {
          if (!retryable(e)) { console.error(`ClickHouse: dropped ${rows.length} ${table} rows: ${e.message}`); continue; }
          const room = MAX_PENDING - pending.visits.length - pending.visit_events.length;
          if (room > 0) pending[table].unshift(...rows.slice(-room));
          throw e;
        }
      }
    }
  } catch (e) {
    console.error(`ClickHouse: ${pending.visits.length + pending.visit_events.length} rows wait for the next write: ${e.message}`);
    // The last tap of a visit may have no write after it, so try again on our own.
    retryTimer ??= setTimeout(() => { retryTimer = null; flush(); }, RETRY_MS).unref();
  }
}

// Called by visits.mjs when the doctor sends a visit. The phone number and the patient's name stay out.
export function storeVisit(visitId, visit) {
  if (!configured()) return Promise.resolve();
  return write("visits", { visit_id: visitId, created_at: now(), diagnosis: visit.diagnosis, level: visit.level, marked: visit.marked });
}

function eventDetail(type, detail) {
  if (typeof detail !== "string") return "";
  if (type === "tap" && PART_IDS.has(detail.replaceAll("-", "_"))) return detail;
  if (type === "simpler" && LEVELS.has(detail)) return detail;
  return "";
}

// POST /api/events  { visitId, type, detail }  ->  202 { ok: true }
async function postEvent(req, res) {
  if (!configured()) return send(res, 503, { error: { code: "no_key", message: "ClickHouse is not set up on the server." } });
  let body;
  try { body = await readJson(req); } catch (e) { return send(res, 400, { error: { code: "bad_request", message: e.message } }); }
  body ??= {};
  const visitId = String(body.visitId || "");
  if (!VISIT_ID.test(visitId)) return send(res, 400, { error: { code: "bad_visit", message: "visitId is missing or malformed." } });
  if (!TYPES.has(body.type)) return send(res, 400, { error: { code: "bad_type", message: `type is one of ${[...TYPES].join(", ")}.` } });
  if (visitId !== SAMPLE_VISIT && !isUnlocked(visitId, req)) return send(res, 403, { error: { code: "locked", message: "Open the visit with the code from the text message first." } });
  const detail = eventDetail(body.type, body.detail);
  if (visitId.startsWith("stage-")) {
    if (sampleTakeHomeEnabled() || stageAccessFor(visitId)?.mode !== "sms") {
      return send(res, 403, { error: { code: "activity_disabled", message: "Visit activity is available for SMS take-homes." } });
    }
    if (body.type !== "open" && (body.type !== "tap" || !detail)) {
      return send(res, 400, { error: { code: "bad_event", message: "Visit activity records opens and known anatomy taps." } });
    }
  }
  write("visit_events", { visit_id: visitId, at: now(), type: body.type, detail });
  send(res, 202, { ok: true });
}

// GET /api/events?visitId=  ->  [{ type, detail, at }] in time order, for the doctor
async function listEvents(req, res) {
  if (!configured()) return send(res, 503, { error: { code: "no_key", message: "ClickHouse is not set up on the server." } });
  const visitId = new URL(req.url, "http://localhost").searchParams.get("visitId") || "";
  if (!VISIT_ID.test(visitId)) return send(res, 400, { error: { code: "bad_visit", message: "visitId is missing or malformed." } });
  const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token || !(ownsVisit(visitId, token) || ownsTakeHomeActivity(visitId, token))) {
    return send(res, 403, { error: { code: "locked", message: "The doctor's visit token is required." } });
  }
  try {
    await flush();
    await ensureReady();
    const text = await query(
      "SELECT type, detail, toUnixTimestamp64Milli(at) AS ms FROM visit_events WHERE visit_id = {v:String} ORDER BY at DESC LIMIT 200 FORMAT JSON",
      { params: { v: visitId } });
    send(res, 200, JSON.parse(text).data.reverse().map((e) => ({ type: e.type, detail: eventDetail(e.type, e.detail), at: new Date(Number(e.ms)).toISOString() })));
  } catch (e) {
    const timeout = e.name === "TimeoutError";
    send(res, timeout ? 504 : 502, { error: { code: timeout ? "timeout" : "clickhouse_error", message: "The visit's events could not be read." } });
  }
}

// Wake the idle service as soon as the server starts, so the demo's first tap does not wait.
if (configured()) ensureReady().catch((e) => console.error(`ClickHouse: warm-up failed: ${e.message}`));

export const routes = { "POST /api/events": postEvent, "GET /api/events": listEvents };
export const health = () => ({ clickhouse: configured() });
