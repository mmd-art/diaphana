import { GlassList, Pill } from "../kit";
import { Enter } from "./Enter";
import { MriCard, type MriCardProps } from "./MriCard";
import type { MriCase } from "./mri";
import type { Patient } from "./profile";
import { TopBar } from "./TopBar";
import styles from "./Stage.module.css";

export type ProfilePhaseProps = {
  patient: Patient;
  /** The patient's scan, once its case file has loaded; null leaves the right side empty. */
  mri: MriCase | null;
  /** The read inside the MRI card and what it returned (stage/mriUpload.ts). */
  card?: Pick<MriCardProps, "reading" | "rows" | "foot">;
  /** The scan is still being read: the visit waits for it. */
  readingMri?: boolean;
  /** The pointer is on one of the problems, or has left them: the stage points at where it hurts. */
  onProblem?: (pointing: boolean) => void;
  onPrev: () => void;
  onNext: () => void;
};

/** A plain row: what it is on the left, its value on the right, a hairline above every row but the first. */
const fact = (row: { label: string; value: string }, i: number) => ({ id: row.label, label: row.label, value: row.value, apart: i > 0 });

// The Profile phase: what the doctor starts the visit with. On the left who the patient is and what they
// came for, a few short rows (captain, 2026-11-28: a panel that stands at an angle reads badly when it is full
// of text); on the right the patient's MRI: its pictures, the read of a scan sent in happening inside the card,
// and what the reader returned (captain, 2026-11-29). The body shows what was found when the visit starts.
export function ProfilePhase({ patient, mri, card, readingMri = false, onProblem, onPrev, onNext }: ProfilePhaseProps) {
  return (
    <div className={styles.phase}>
      <TopBar patient={patient} label="before the visit" back={{ label: "Change patient", onClick: onPrev }} />
      <section className={`${styles.left} hud-left`} data-keeps-clear aria-label="Patient">
        <Enter from="left" order={1}>
          <GlassList title="Patient" lead={patient.name} rows={patient.intake.map(fact)} />
        </Enter>
        <Enter from="left" order={2}>
          <GlassList
            title="Problems"
            counter={String(patient.problems.length)}
            rows={patient.problems.map((p, i) => ({ id: p.id, label: p.title, value: p.detail, apart: i > 0 }))}
            onRowHover={(id) => onProblem?.(id !== null)}
          />
        </Enter>
      </section>
      <section className={`${styles.right} hud-right`} data-keeps-clear aria-label="MRI">
        {mri && (
          <Enter className={styles.fill} from="right" order={1}>
            <MriCard mri={mri} {...card} />
          </Enter>
        )}
      </section>
      <Enter className={styles.bottom} order={3}>
        <Pill tone="white" onClick={onNext} disabled={readingMri}>{readingMri ? "Reading MRI…" : "Start live visit"}</Pill>
      </Enter>
    </div>
  );
}
