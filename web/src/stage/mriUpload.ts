// A knee scan dropped on the home screen loads there, the body a cloud until the read is back (live/MriSubmit.tsx),
// and the profile opens on what the reader returned (captain, 2026-11-29): its pictures, one row per structure and
// the quiet line that a model read it. Only what the route returns is shown; nothing here reads a scan.
import type { SentScan } from "../live/MriSubmit";
import type { GlassListRow } from "../kit";
import type { MriCase, MriRead } from "./mri";
import type { Finding } from "./visit";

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
