// A knee scan dropped on the home screen is read inside the profile's MRI card (captain, 2026-11-29): the profile
// opens at once, the card shows the read on its way and then what the reader returned. Only the existing route
// is called (POST /api/mri/upload, Vitor's lane) and only what it returns is shown; nothing here reads a scan.
import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { parseSent, type SentScan } from "../live/MriSubmit";
import { GIVE_UP_MS, NOTHING_YET, readAnswer, withStep, type Loading } from "../live/mriLoading";
import type { GlassListRow } from "../kit";
import type { MriCase, MriRead } from "./mri";
import type { Finding } from "./visit";

/** Where a read stands: on its way, its pictures being gone through, done, or not done. */
export type ReadStatus = "reading" | "checking" | "done" | "failed" | "busy";

export interface CardRead {
  status: ReadStatus;
  /** The scan's pictures, once the route has sent them. */
  slices: string[];
  /** How many of them are lit as read. */
  lit: number;
  /** The route's own count, when it tells one: only then is a number of slices claimed while it reads. */
  count: { done: number; of: number } | null;
  scan: SentScan | null;
}

export const IDLE_READ: CardRead = { status: "reading", slices: [], lit: 0, count: null, scan: null };

/** The one status line under the pictures. A count is said only when it is known (captain: never claim a number we don't have). */
export function statusLine(read: CardRead): string {
  switch (read.status) {
    case "reading":
      if (read.count) return `Reading slices · ${read.count.done}/${read.count.of}`;
      return read.slices.length ? `Reading slices · ${read.lit}/${read.slices.length}` : "Reading your scan…";
    case "checking":
      // The knee reader scores the ACL and nothing else (server/routes/mri_read.mjs kneePreRead).
      return read.scan?.pack === "body" ? "Checking the discs…" : "Checking the ACL…";
    case "failed":
      return "Couldn't read this scan";
    case "busy":
      return "Too many scans right now, try again in a minute";
    case "done":
      return "";
  }
}

/** One row per structure the reader returned: its name over the reader's own verdict, its score on the right. */
export function readRows(scan: SentScan): GlassListRow[] {
  return [...scan.items].sort((a, b) => a.rank - b.rank).map((item, i) => ({
    id: item.id,
    label: item.label,
    note: item.note,
    value: item.score === null ? "" : item.score.toFixed(2),
    apart: i > 0,
  }));
}

/** A slice is gone through in this long when the route does not count them itself; then the check, then the report. */
const SLICE_MS = 320, CHECK_MS = 700;

/** Reads a dropped knee scan through POST /api/mri/upload and tells the card where the read stands. */
export function useMriUpload(onDone: (scan: SentScan) => void) {
  const reduced = useReducedMotion() ?? false;
  const [read, setRead] = useState<CardRead | null>(null);
  const file = useRef<File | null>(null);
  const run = useRef<AbortController | null>(null);
  const timers = useRef<number[]>([]);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; }, [onDone]);
  const stop = useCallback(() => {
    run.current?.abort();
    run.current = null;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  }, []);
  useEffect(() => stop, [stop]);

  const send = useCallback(async (f: File) => {
    stop();
    file.current = f;
    const ctrl = new AbortController();
    run.current = ctrl;
    const mine = () => run.current === ctrl;
    let now: Loading = NOTHING_YET;
    setRead(IDLE_READ);
    const giveUp = window.setTimeout(() => ctrl.abort(), GIVE_UP_MS);
    let status = 0;
    let answer: Awaited<ReturnType<typeof readAnswer>>;
    try {
      const res = await fetch(`/api/mri/upload?name=${encodeURIComponent(f.name)}&stream=1`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: f, signal: ctrl.signal });
      status = res.status;
      answer = await readAnswer(res, (step) => {
        now = withStep(now, step);
        if (mine()) setRead((r) => r && { ...r, slices: now.images.length ? now.images : r.slices, count: now.count, lit: now.count?.done ?? r.lit });
      });
    } catch {
      answer = { ok: false, message: "", images: [] };
    }
    window.clearTimeout(giveUp);
    if (!mine()) return;
    const scan = answer.ok ? parseSent(answer.json, f.name) : null;
    if (!scan) {
      run.current = null;
      setRead({ ...IDLE_READ, status: status === 429 ? "busy" : "failed" });
      return;
    }
    const finish = () => {
      if (!mine()) return;
      run.current = null;
      setRead({ status: "done", slices: scan.images, lit: scan.images.length, count: null, scan });
      done.current(scan);
    };
    // Without motion, or when the route counted the slices itself, the report stands at once.
    if (reduced || now.count) return finish();
    // The route sends the pictures with its answer, so they are gone through on a timer (captain, 2026-11-29).
    const n = scan.images.length;
    setRead({ status: "reading", slices: scan.images, lit: 0, count: null, scan });
    for (let i = 1; i <= n; i++) timers.current.push(window.setTimeout(() => mine() && setRead((r) => r && { ...r, lit: i }), i * SLICE_MS));
    timers.current.push(window.setTimeout(() => mine() && setRead((r) => r && { ...r, status: "checking" }), n * SLICE_MS + 120));
    timers.current.push(window.setTimeout(finish, n * SLICE_MS + 120 + CHECK_MS));
  }, [reduced, stop]);

  const retry = useCallback(() => { if (file.current) void send(file.current); }, [send]);
  const clear = useCallback(() => { stop(); file.current = null; setRead(null); }, [stop]);
  return { read, send, retry, clear };
}

/** A sent-in scan as the visit's MRI: its pictures only, no written report. Empty while the read is on its way. */
export function sentMri(images: readonly string[] = []): MriCase {
  return { title: "", slices: images.map((src) => ({ src, plane: "sagittal" })), report: "", reportNote: "", credit: "", licence: "", licenceUrl: "", sample: false, readerSample: "sent" };
}

/** What the body lights: the structures the reader flagged, as the report's damaged ones are (captain, 2026-11-29). */
export function flaggedFindings(scan: SentScan): Finding[] {
  return scan.items.filter((item) => item.flagged).map((item) => ({ id: item.id, pack: item.pack, label: item.label, kind: "damaged" as const, note: item.note }));
}

/** The intake's read of a sample case's report, as rows for the card: the structure and what the report calls it. */
export function reportRows(read: MriRead): GlassListRow[] {
  return read.findings.map((f, i) => ({ id: f.id, label: f.label, note: f.note || (f.kind === "damaged" ? "damaged" : ""), apart: i > 0 }));
}

/** The quiet line at the foot of the card: only where a model did the read. */
export const READ_BY_AI = "Read by AI · the doctor confirms";
