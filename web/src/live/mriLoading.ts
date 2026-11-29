// A scan on its way in from the home screen (MriSubmit.tsx): how far the body has built up again while the
// scan loads, and what the upload route says on the way. Nothing here reads a scan or says what is on it:
// the stage only loads the pictures and shows them (captain, 2026-11-29). Pure, so it can be tested.

/** The cloud the body falls back to when a scan starts to load, and the most it builds up to before the scan is there. */
export const CLOUD = 0.12, ALMOST = 0.9;
/** The body takes about this long to fall back to its cloud; the build-up starts after it. */
export const DISSOLVE_SECONDS = 1.6;
/** A scan that is there at once is still shown loading for this long, so the cloud never flashes. */
export const MIN_MS = 2600;
/** Past this the request is given up: the reader's own limit is two minutes (server/routes/mri_read.mjs). */
export const GIVE_UP_MS = 125_000;

/**
 * How far the body has built up `seconds` into a load nobody reports on: it rises towards ALMOST and never
 * reaches it, so there is no full bar that then waits.
 */
export function rebuildAt(seconds: number): number {
  const t = Math.max(0, seconds - DISSOLVE_SECONDS);
  return CLOUD + (ALMOST - CLOUD) * (1 - Math.exp(-t / 9));
}

/** What is known of a load on its way. */
export interface Loading {
  /** How far the body is built up, CLOUD to ALMOST, when the route says where it is; null while only time passes. */
  built: number | null;
  /** The pictures of the scan, as soon as the route has them. */
  images: string[];
  /** "3 of 8", only when the route counts. */
  count: { done: number; of: number } | null;
  /** How many seconds into the load the answer came back; left out while it is still on its way. */
  back?: number;
}
export const NOTHING_YET: Loading = { built: null, images: [], count: null };

/** How far each step of the route's own telling stands (docs/LANES.md section 5: the stream is asked for, not built). */
const AT: Record<string, number> = { received: 0.2, region: 0.3, images: 0.4, loading: 0.5, reading: 0.5, marking: ALMOST };

const pictures = (v: unknown) => (Array.isArray(v) ? v : []).filter((u): u is string => typeof u === "string" && u.startsWith("data:image/png;base64,"));

/**
 * One step the route told, taken into what is known. A step it does not know changes nothing, and the body
 * never goes back: a late or repeated step cannot take built parts away.
 */
export function withStep(now: Loading, step: unknown): Loading {
  const s = (step ?? {}) as Record<string, unknown>;
  const name = typeof s.step === "string" ? s.step : "";
  if (!(name in AT)) return now;
  let built = AT[name], count = now.count;
  if (name === "reading") {
    const done = Number(s.done), of = Number(s.of);
    if (Number.isFinite(done) && Number.isFinite(of) && of > 0 && done >= 0) {
      count = { done: Math.min(done, of), of };
      built = AT.reading + (ALMOST - 0.05 - AT.reading) * (count.done / of);
    }
  }
  const images = name === "images" ? pictures(s.images) : [];
  return { built: Math.max(now.built ?? CLOUD, built), images: images.length ? images : now.images, count };
}

/** What a scan is of, as far as its file tells: the knee reader takes .npy and .pck, the lumbar one the rest (MriSubmit.tsx FORMATS). */
export type ScanKind = "knee" | "spine";
export const scanKind = (name: string): ScanKind => (/\.(npy|pck)$/i.test(name) ? "knee" : "spine");

/** The line moves on from "Loading your scan" after this many seconds; the pictures are shown for REVEAL_MS once the answer is back. */
export const CHECKING_AFTER = 3.2, READ_SECONDS = 1.2, REVEAL_MS = 2600;
/** No more than this many of the scan's pictures stand beside the body. */
export const SHOWN_SLICES = 6;

/** The scan's pictures that stand beside the body: all of them, or SHOWN_SLICES spread evenly over a longer run. */
export function shownSlices(images: readonly string[], most = SHOWN_SLICES): string[] {
  if (images.length <= most) return [...images];
  return Array.from({ length: most }, (_, i) => images[Math.round((i * (images.length - 1)) / (most - 1))]);
}

/**
 * The one line under a load, `seconds` in. A number is only ever one the route gave (its count, its pictures);
 * what is being checked follows from the kind of file, and "Almost there" stands only once the answer is back.
 */
export function statusLine(loading: Loading, seconds: number, kind: ScanKind): string {
  const n = loading.images.length, slices = `${n} ${n === 1 ? "slice" : "slices"}`;
  if (loading.back !== undefined) return n > 0 && seconds - loading.back < READ_SECONDS ? `${slices} read` : "Almost there";
  if (loading.count) return `Reading slice ${loading.count.done} of ${loading.count.of}`;
  if (seconds < CHECKING_AFTER) return "Loading your scan";
  if (n > 0 && seconds < CHECKING_AFTER * 2) return `Reading ${slices}`;
  return kind === "knee" ? "Checking the ligaments" : "Checking the discs";
}

/** How the route answered in the end: its answer as JSON, or its own sentence of what went wrong. */
export type Answer = { ok: true; json: unknown } | { ok: false; message: string; images: string[] };

const message = (json: unknown) => {
  const e = (json as { error?: { message?: unknown } } | null)?.error;
  return typeof e?.message === "string" ? e.message : "";
};

/**
 * Reads the route's answer. A plain JSON answer is the whole of it. A newline-delimited one tells its steps
 * on the way (`onStep`) and ends in a line `{"step":"done", ...the answer}` or `{"step":"error","error":{"message"}}`.
 */
export async function readAnswer(res: Response, onStep: (step: unknown) => void): Promise<Answer> {
  const failed = (json: unknown): Answer => ({ ok: false, message: message(json) || "The scan could not be loaded.", images: pictures((json as { images?: unknown } | null)?.images) });
  if (!/ndjson/i.test(res.headers.get("Content-Type") ?? "") || !res.body) {
    const json = (await res.json().catch(() => null)) as unknown;
    return res.ok && json ? { ok: true, json } : failed(json);
  }
  const reader = res.body.getReader(), text = new TextDecoder();
  let kept = "", last: Answer | null = null;
  const take = (line: string) => {
    if (!line.trim()) return;
    let step: Record<string, unknown>;
    try { step = JSON.parse(line) as Record<string, unknown>; } catch { return; }
    if (step.step === "done") last = { ok: true, json: step.answer ?? step };
    else if (step.step === "error") last = failed(step);
    else onStep(step);
  };
  for (;;) {
    const { done, value } = await reader.read();
    kept += text.decode(value ?? new Uint8Array(), { stream: !done });
    const lines = kept.split("\n");
    kept = done ? "" : lines.pop() ?? "";
    lines.forEach(take);
    if (done) break;
  }
  return last ?? failed(null);
}
