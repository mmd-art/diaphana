// A scan sent in from the home screen, handed on to the stage so the visit can start from it (D-027). A tiny store
// of its own, so the stage needs one line to listen and the upload component one line to hand over.
import type { SentScan } from "./MriSubmit";

type Listener = (scan: SentScan) => void;
const listeners = new Set<Listener>();

/** The stage subscribes; the returned function unsubscribes. */
export function onConsultation(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** true when something took the scan: without a listener the caller keeps its own view. */
export function startConsultation(scan: SentScan): boolean {
  listeners.forEach((l) => l(scan));
  return listeners.size > 0;
}

/** The sample visits offered under the home screen's drop zone, for a demo without a scan at hand. */
export type Example = "knee" | "spine";
const exampleListeners = new Set<(which: Example) => void>();

/** The stage subscribes; the returned function unsubscribes. */
export function onExample(listener: (which: Example) => void): () => void {
  exampleListeners.add(listener);
  return () => { exampleListeners.delete(listener); };
}

export function startExample(which: Example): void {
  exampleListeners.forEach((l) => l(which));
}

/** The formats the readers take (server/routes/mri_read.mjs): asked before sending, so a wrong file costs no wait. */
export const isScanFile = (name: string) => /\.(mha|nii|nii\.gz|npy|pck)$/i.test(name);
