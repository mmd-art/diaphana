// Sending a scan in is how a visit starts on the home screen (D-027, CONTRACTS.md "AI pre-read of a scan"): the
// scan is dropped anywhere on the page, or chosen by a click on the drop zone; the sample visits are two small
// glass buttons under it, with no sentence beside them (Vitor, 2026-11-29; D-031). A scan loads here for as long
// as the read runs: the body a cloud a slice of light goes up and down through, leaning to where the scan is of,
// over one line that says what is going on, and the scan's pictures beside it once they are there (mriLoading.ts); then a
// knee opens the profile on what the reader returned and a lumbar scan the spine's visit (captain, 2026-11-29). A
// read that did not go through says so on the same line, with a way to try again; an example opens at once.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useReducedMotion } from "motion/react";
import { CircleAlert, Upload } from "lucide-react";
import { Glass, Pill } from "../kit";
import { SYSTEM_LOOK, partOf, regionFor, type PackId, type Region } from "../body3d/atlas";
import { lumbarContext } from "../body3d/spine/entry";
import { KNEE_SOFT } from "../stage/kneeLook";
import type { ReportMark } from "./report";
import { sweepAt } from "../body3d/particles";
import { ALMOST, CLOUD, GIVE_UP_MS, MIN_MS, NOTHING_YET, REVEAL_MS, readAnswer, rebuildAt, scanKind, shownSlices, statusLine, withStep, type Answer, type Loading, type ScanKind } from "./mriLoading";
import { isScanFile, startConsultation, startExample, type Example } from "./sentScan";
import styles from "./MriSubmit.module.css";

type Kind = "damaged" | "important";
export interface SentItem { id: string; pack: PackId; label: string; note: string; rank: number; flagged: boolean; score: number | null }
export interface SentScan { name: string; region: string; pack: PackId; items: SentItem[]; context: string[]; images: string[] }
/** What the body is asked to show for a scan: a subset of StageBody's own props, each left as the stage has it when not set. */
export interface SentView {
  region?: Region | null; zoomed?: boolean; atHome?: boolean;
  marks?: Record<string, Kind>; bodyMarks?: Record<string, Kind>; bodyContext?: string[]; keep?: string[];
  look?: { pack: PackId; id: string } | null;
  anchors?: { key: string; pack: PackId; id: string; content: ReactNode }[];
  hiddenGroups?: readonly string[];
  /** The quiet glass knee of the take-home: glass bones with nothing marked (StageBody `calm`). */
  calm?: boolean;
  /** While the scan loads: how far the body is built up from its cloud (StageBody `assemble`). */
  assemble?: number | null;
  /** While the scan is read: the slice of light and where the body leans to (StageBody `scan`). */
  scan?: { since: number; focus?: readonly number[] | null; parts?: readonly string[] } | null;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Reads the route's answer defensively: an id the anatomy pack does not have is dropped, so nothing made up is ever marked. */
export function parseSent(json: unknown, fallbackName = ""): SentScan | null {
  const j = (json ?? {}) as Record<string, unknown>;
  const pack: PackId | null = j.pack === "knee" ? "knee" : j.pack === "body" ? "body" : null;
  if (!pack || j.source !== "model") return null;
  const rows = Array.isArray(j.preRead) ? (j.preRead as Record<string, unknown>[]) : [];
  const items = rows.flatMap((p, i) => {
    const part = partOf(pack, str(p?.id));
    return part ? [{ id: part.id, pack, label: str(p.label) || part.label, note: str(p.note), rank: typeof p.rank === "number" ? p.rank : i + 1, flagged: p.flagged === true, score: typeof p.score === "number" && Number.isFinite(p.score) ? p.score : null }] : [];
  });
  const ids = (v: unknown) => (Array.isArray(v) ? v : []).filter((id): id is string => typeof id === "string" && !!partOf(pack, id));
  const images = (Array.isArray(j.images) ? j.images : []).filter((u): u is string => typeof u === "string" && u.startsWith("data:image/png;base64,"));
  return { name: str(j.name) || fallbackName, region: str(j.region), pack, items, context: ids(j.context), images };
}

/**
 * What the body shows behind the pictures, with the structures a tapped sentence of the report is about lit
 * (`lit`, none when nothing is tapped). A knee: the camera goes to the knee, in the glass look the visit and
 * the take-home have for it (D-040; captain, 2026-11-29), the joint alone, its bones glass; what is lit is
 * looked at. The lumbar spine: the body as it stands until something is lit, then the lit discs among the
 * lumbar spine, which the scene frames.
 */
export function litView(pack: PackId, lit: readonly ReportMark[] = []): SentView {
  // A bone lit solid would hide the joint it holds, and the pack has no smaller part for a place on a bone
  // (a condyle, a plateau): a bone a sentence names is looked at, never lit (stage/kneeAction.ts has the same rule).
  const marks = Object.fromEntries(lit.filter((m) => partOf(m.pack, m.id)?.group !== "bone").map((m) => [m.id, m.kind]));
  if (pack === "knee") {
    // A knee's side is not known from its pictures. The left one, because the visit it opens is the left knee's
    // (web/src/stage/sample.ts): the knee must not change sides when the consultation starts.
    return { region: regionFor("left", "knee"), zoomed: true, atHome: false, marks, look: lit[0] ? { pack: "knee", id: lit[0].id } : null, anchors: [], hiddenGroups: [...SYSTEM_LOOK.hidden, ...KNEE_SOFT], calm: true };
  }
  return lit.length
    ? { region: null, zoomed: false, atHome: false, marks: {}, bodyMarks: marks, bodyContext: lumbarContext, look: null, anchors: [] }
    : { region: null, zoomed: false, atHome: false, marks: {}, look: null, anchors: [] };
}

/** What the body shows behind a scan's pictures before anything is tapped: nothing marked and nothing named. */
export const viewOf = (sent: SentScan): SentView => litView(sent.pack);

const onSpinePage = () => new URLSearchParams(window.location.search).get("demo") === "spine";

/** The body's opening takes about this long on a page that opens straight on an example. */
const OPENING_MS = 2600;

const FORMATS = "Send a lumbar spine scan as .mha, .nii or .nii.gz, or a knee scan as .npy or .pck.";

/** The drop zone at rest, with a file held over the page, and after a scan that could not be loaded. */
type State = "idle" | "over" | "error";
const TITLE: Record<State, string> = { idle: "Drop the MRI here", over: "Let go to load it", error: "That did not work" };
const ICON = { size: 20, strokeWidth: 1.7, "aria-hidden": true } as const;

// What stands on the page while a scan is read: the scan's pictures in a column beside the body, the one the
// slice of light is level with standing out, and the one line. The column is filled from the bottom, as the
// slice starts at the feet. Reduced motion has the line alone.
function Reading({ loading, since, kind, reduced }: { loading: Loading; since: number; kind: ScanKind; reduced: boolean }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setSeconds((performance.now() - since) / 1000), 120);
    return () => window.clearInterval(id);
  }, [since]);
  const slices = shownSlices(loading.images);
  const lit = Math.min(slices.length - 1, Math.floor(sweepAt(seconds) * slices.length));
  const line = statusLine(loading, seconds, kind);
  return (
    <>
      {!reduced && slices.length > 0 && (
        <div className={styles.slices} aria-hidden="true">
          {slices.map((src, i) => <img key={i} src={src} alt="" draggable={false} data-lit={i === lit} style={{ animationDelay: `${i * 150}ms` }} />)}
        </div>
      )}
      <div className={styles.send}>
        <div className={styles.slot}>
          <Glass className={styles.status} role="status"><span key={line} className={styles.line}>{line}</span></Glass>
        </div>
      </div>
    </>
  );
}

const wait = (ms: number) => new Promise<void>((done) => window.setTimeout(done, Math.max(0, ms)));

export function MriSubmit({ onView }: { onView: (view: SentView | null) => void }) {
  const reduced = useReducedMotion() ?? false;
  // A page opened straight on an example shows nothing of the home screen's zone while the body arrives.
  const [opening, setOpening] = useState(() => new URLSearchParams(window.location.search).has("example"));
  const [note, setNote] = useState("");
  const [over, setOver] = useState(false);
  // What is known of the scan on its way, or null when none is.
  const [loading, setLoading] = useState<Loading | null>(null);
  // When the load began (performance.now(), the clock the body's slice of light runs on) and what the file is of.
  const [read, setRead] = useState<{ since: number; kind: ScanKind }>({ since: 0, kind: "knee" });
  // A read that did not go through: what to say on the loading line, and the file to send again.
  const [failed, setFailed] = useState<{ message: string; file: File } | null>(null);
  const run = useRef<AbortController | null>(null);
  // The home screen's own words and menu step aside while a scan loads here (MriSubmit.module.css).
  const standing = !!loading || !!failed || opening;
  useEffect(() => {
    if (!standing) return;
    document.body.dataset.mriSent = "true";
    return () => { delete document.body.dataset.mriSent; };
  }, [standing]);
  // An example opens its visit's profile at once, its report already in the MRI card (captain, 2026-11-29): the
  // other example is that page, opened by its address.
  const openExample = useCallback((which: Example) => {
    if ((which === "spine") !== onSpinePage()) return window.location.assign(which === "spine" ? "/?demo=spine&start=1" : "/?start=1");
    setOpening(false);
    setNote("");
    startExample(which);
  }, []);
  useEffect(() => {
    if (!opening) return;
    // Taken out of the address, so a reload comes back to the home screen.
    const query = new URLSearchParams(window.location.search);
    query.delete("example");
    window.history.replaceState(null, "", `${window.location.pathname}${query.size ? `?${query}` : ""}`);
    const id = window.setTimeout(() => openExample(onSpinePage() ? "spine" : "knee"), OPENING_MS);
    return () => window.clearTimeout(id);
  }, [opening, openExample]);
  const cloud = loading !== null && !reduced;
  useEffect(() => {
    if (!cloud) return;
    document.body.dataset.mriLoading = "true";
    return () => { delete document.body.dataset.mriLoading; };
  }, [cloud]);
  useEffect(() => () => {
    run.current?.abort();
    run.current = null;
    onView(null);
  }, [onView]);

  const pick = useCallback(async (file: File) => {
    // Never a second scan while one loads; and a file the readers do not take costs no wait.
    if (run.current) return;
    if (!isScanFile(file.name)) return setNote(FORMATS);
    const ctrl = new AbortController();
    run.current = ctrl;
    const mine = () => run.current === ctrl;
    const started = performance.now();
    let now: Loading = NOTHING_YET, shown = -1;
    const kind = scanKind(file.name);
    // A knee's side is not known from its file: the left one, as the visit it opens is (litView).
    const scan = reduced ? null : { since: started, ...(kind === "knee" ? { focus: regionFor("left", "knee")?.focus ?? null } : { parts: lumbarContext }) };
    setRead({ since: started, kind });
    setNote("");
    setFailed(null);
    setLoading(now);
    // The body is held as a cloud that builds up from the feet: by the route's own steps when it tells them,
    // and otherwise by the time that has passed, which never brings it to the whole body. Reduced motion
    // keeps the body as it is and shows the line alone.
    const build = () => {
      const built = now.built ?? rebuildAt((performance.now() - started) / 1000);
      if (reduced || Math.abs(built - shown) < 0.004) return;
      shown = built;
      onView({ assemble: built, scan });
    };
    if (!reduced) onView({ assemble: CLOUD, scan });
    const beat = window.setInterval(build, 100);
    const giveUp = window.setTimeout(() => ctrl.abort(), GIVE_UP_MS);
    let answer: Answer;
    let busy = false;
    try {
      const res = await fetch(`/api/mri/upload?name=${encodeURIComponent(file.name)}&stream=1`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file, signal: ctrl.signal });
      busy = res.status === 429;
      answer = await readAnswer(res, (step) => {
        now = withStep(now, step);
        if (mine()) setLoading(now);
      });
    } catch {
      answer = { ok: false, message: ctrl.signal.aborted ? "The scan took too long to load. Send it again." : "The server could not be reached.", images: [] };
    }
    window.clearTimeout(giveUp);
    // A scan that is there at once still loads for a moment: the cloud is seen, it does not flash.
    if (!reduced) await wait(MIN_MS - (performance.now() - started));
    const sent = mine() && answer.ok ? parseSent(answer.json, file.name) : null;
    // The answer is back: its pictures come to stand beside the body, one after another, before the visit opens.
    if (sent && sent.images.length > 0 && !reduced) {
      now = { ...now, built: ALMOST, images: sent.images, back: (performance.now() - started) / 1000 };
      setLoading(now);
      await wait(REVEAL_MS);
    }
    window.clearInterval(beat);
    if (!mine()) return;
    run.current = null;
    if (!sent) {
      // The body forms again as it was, and the loading line says what went wrong, with a way to send it again.
      setLoading(null);
      onView(null);
      setFailed({ message: busy ? "Too many scans right now, try again in a minute" : "Couldn't read this scan", file });
      return;
    }
    // Straight on to the visit: the lumbar spine has a visit of its own on the stage, opened by its address.
    if (sent.pack === "body") return window.location.assign("/?demo=spine&start=1");
    setLoading(null);
    onView(null);
    startConsultation(sent);
  }, [onView, reduced]);
  // The whole page takes the drop, so nobody has to aim; and a file let go beside the zone is never opened by the browser.
  const idle = !loading && !failed && !opening;
  useEffect(() => {
    if (!idle) return;
    let depth = 0;
    const files = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
    const enter = (e: DragEvent) => { if (files(e)) { e.preventDefault(); depth += 1; setOver(true); } };
    const move = (e: DragEvent) => { if (files(e)) e.preventDefault(); };
    const leave = (e: DragEvent) => { if (files(e)) { depth = Math.max(0, depth - 1); if (!depth) setOver(false); } };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault(); depth = 0; setOver(false);
      const f = e.dataTransfer?.files[0];
      if (f) void pick(f);
    };
    window.addEventListener("dragenter", enter); window.addEventListener("dragover", move);
    window.addEventListener("dragleave", leave); window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter); window.removeEventListener("dragover", move);
      window.removeEventListener("dragleave", leave); window.removeEventListener("drop", drop);
    };
  }, [idle, pick]);

  const state: State = over ? "over" : note ? "error" : "idle";

  return createPortal(
    opening ? null : failed ? (
      <div className={styles.send}>
        <div className={styles.slot}>
          <Glass className={styles.status} role="status">
            {failed.message}
            <Pill tone="glass" className={styles.retry} onClick={() => void pick(failed.file)}>Try again</Pill>
            <Pill tone="glass" className={styles.retry} onClick={() => setFailed(null)}>Back</Pill>
          </Glass>
        </div>
      </div>
    ) : loading ? (
      <Reading loading={loading} since={read.since} kind={read.kind} reduced={reduced} />
    ) : (
      <div className={styles.send}>
        {over && <div className={styles.veil} aria-hidden="true" />}
        <div className={`${styles.slot} hud-right`}>
          <label className={styles.zone} data-state={state}>
            <span className={styles.well} role="status">
              <span className={styles.badge}>{state === "error" ? <CircleAlert {...ICON} /> : <Upload {...ICON} />}</span>
              <strong>{TITLE[state]}</strong>
              {state !== "idle" && <span className={styles.sub}>{state === "error" ? note : "Anywhere on the page"}</span>}
              {state !== "over" && <span className={styles.cta}>{state === "error" ? "Choose another file" : "Choose a file"}</span>}
            </span>
            <input type="file" accept=".mha,.nii,.gz,.npy,.pck" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pick(f); }} />
          </label>
          <div className={styles.runs}>
            <p className={styles.caption}>Last runs</p>
            <div className={styles.examples}>
              <Pill tone="glass" className={styles.example} aria-label="Knee example" onClick={() => openExample("knee")}>Knee</Pill>
              <Pill tone="glass" className={styles.example} aria-label="Lower back example" onClick={() => openExample("spine")}>Lower back</Pill>
            </div>
          </div>
        </div>
      </div>
    ),
    document.body,
  );
}
