import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { GlassList, Pill, type GlassListRow } from "../kit";
import type { MriCase } from "./mri";
import styles from "./Mri.module.css";

export type MriCardProps = {
  mri: Pick<MriCase, "slices">;
  /** The card's own title; "MRI" on the profile. */
  title?: string;
  /** A small dot for each slice under the large one, instead of the strip of small pictures. */
  dots?: boolean;
  /** A read on its way inside the card (stage/mriUpload.ts): the slices lit so far, the one status line, and a way to try again. */
  reading?: { lit: number; status: string; busy: boolean; onRetry?: () => void };
  /** What the reader returned, one row per structure, under the pictures. */
  rows?: GlassListRow[];
  /** One quiet line at the foot of the card. */
  foot?: string;
};

// The patient's scan, on the Profile phase and for a scan sent in on the home screen (live/MriSubmit.tsx):
// one slice large, the others as a strip under it, or as small dots where the card is small. Dragging or
// hovering across the large slice scrubs through them; the arrow keys do the same. The card shows the
// pictures only: what the report names is shown on the body in 3D, and the scan's credit is in the README (R5).
export function MriCard({ mri, title = "MRI", dots = false, reading, rows = [], foot }: MriCardProps) {
  const [picked, setAt] = useState(0);
  const frame = useRef<HTMLDivElement>(null);
  const count = mri.slices.length;
  // While a read goes through the slices the large one follows it; after, the doctor scrubs.
  const at = reading?.busy && reading.lit > 0 ? reading.lit - 1 : picked;
  const slice = mri.slices[Math.min(at, count - 1)];
  if (!slice && !reading) return null;

  const scrub = (e: PointerEvent<HTMLDivElement>) => {
    // A mouse scrubs on hover; touch and pen only while pressed, so the page can still scroll.
    if (e.pointerType !== "mouse" && e.buttons === 0) return;
    const box = frame.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    const x = Math.min(Math.max((e.clientX - box.left) / box.width, 0), 0.999);
    setAt(Math.floor(x * count));
  };
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") setAt((i) => Math.min(i + 1, count - 1));
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") setAt((i) => Math.max(i - 1, 0));
    else return;
    e.preventDefault();
  };

  return (
    <GlassList title={title} className={styles.card}>
      <div
        ref={frame}
        className={styles.frame}
        role="slider"
        tabIndex={0}
        aria-label="MRI slice"
        aria-valuemin={1}
        aria-valuemax={Math.max(count, 1)}
        aria-valuenow={Math.min(at + 1, Math.max(count, 1))}
        aria-valuetext={slice ? `Slice ${at + 1} of ${count}${slice.plane ? `, ${slice.plane}` : ""}` : "No slices yet"}
        onPointerMove={scrub}
        onPointerDown={scrub}
        onKeyDown={keys}
      >
        {mri.slices.map((s, i) => (
          <img key={s.src} src={s.src} alt="" draggable={false} className={styles.slice} data-shown={i === at} />
        ))}
        {reading?.busy && <span className={styles.sweep} aria-hidden="true" />}
        {slice && (slice.plane || !dots) && <span className={styles.plane}>{slice.plane || "slice"}</span>}
        {slice && <span className={styles.count}>{at + 1} / {count}</span>}
        {slice && !dots && (
          <span className={styles.rail} aria-hidden="true">
            <i style={{ width: `${((at + 1) / count) * 100}%` }} />
          </span>
        )}
      </div>
      <div className={dots ? styles.dots : styles.strip}>
        {mri.slices.map((s, i) => (
          <button key={s.src} type="button" className={dots ? styles.dot : styles.thumb} aria-pressed={i === at} data-unread={reading?.busy ? i >= reading.lit : undefined} aria-label={`Slice ${i + 1}${s.plane ? `, ${s.plane}` : ""}`} onClick={() => setAt(i)}>
            {!dots && <img src={s.src} alt="" draggable={false} />}
          </button>
        ))}
      </div>
      {reading?.status && (
        <div className={styles.status} role="status">
          <span>{reading.status}</span>
          {reading.onRetry && <Pill tone="glass" className={styles.retry} onClick={reading.onRetry}>Try again</Pill>}
        </div>
      )}
      {rows.length > 0 && (
        <div className={styles.rows}>
          {rows.map((row) => (
            <div key={row.id} className={styles.row} data-apart={row.apart || undefined}>
              <span className={styles.label} title={row.label}>
                {row.label}
                {row.note && <span className={styles.note}>{row.note}</span>}
              </span>
              {row.value && <span className={styles.value} title={row.value}>{row.value}</span>}
            </div>
          ))}
        </div>
      )}
      {foot && <p className={styles.foot}>{foot}</p>}
    </GlassList>
  );
}
