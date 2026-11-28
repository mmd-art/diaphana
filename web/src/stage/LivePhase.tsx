import { DataCard } from "../kit";
import { Enter } from "./Enter";
import type { Patient } from "./profile";
import { Ribbon } from "./Ribbon";
import { TopBar } from "./TopBar";
import { Transcript } from "./Transcript";
import type { Visit } from "./visit";
import styles from "./Stage.module.css";

export type MarkTool = "damaged" | "important" | null;

export type LivePhaseProps = {
  patient: Patient;
  visit: Visit;
  groups: { group: string; count: number; shown: boolean }[];
  onGroup: (group: string) => void;
  /** The marking tool in the doctor's hand: a tap on a structure then marks it. */
  tool: MarkTool;
  onTool: (tool: MarkTool) => void;
  onClearMarks: () => void;
  seconds: number;
  /** 0-1 loudness of the voice. */
  level: number;
  listening: boolean;
  micSupported: boolean;
  micError: string;
  playing: boolean;
  onListen: () => void;
  onStop: () => void;
  onSample: () => void;
  onPrev: () => void;
  onNext: () => void;
};

// The Live phase: the doctor talks, the transcript runs like a chat at the bottom left, and the body flies
// to what is named. The doctor can also mark a structure by hand: pick a tool, tap the structure.
export function LivePhase(p: LivePhaseProps) {
  return (
    <div className={styles.phase}>
      <TopBar patient={p.patient} label="live visit" back={{ label: "Back to profile", onClick: p.onPrev }} primary={{ label: "Finish visit", onClick: p.onNext }} />
      <section className={styles.liveLeft} aria-label="What the doctor named">
        <div className={styles.named}>
          <Enter from="left"><h2 className={styles.columnTitle}>Named in the visit</h2></Enter>
          {p.visit.findings.length === 0 && (
            <Enter from="left" order={1}><DataCard dashed><p className={styles.cardNote}>Nothing yet. It fills in as the doctor talks, or mark a structure by hand.</p></DataCard></Enter>
          )}
          {p.visit.findings.map((f) => (
            <Enter key={f.id} from="left">
              <DataCard>
                <p className={styles.cardTitle}><span className={styles.dot} style={{ background: `var(--mark-${f.kind})` }} />{f.label}</p>
                <p className={styles.cardNote}>{f.note || (f.kind === "damaged" ? "The problem" : "Named in the visit")}</p>
              </DataCard>
            </Enter>
          ))}
          <Enter from="left">
            <DataCard>
              <p className={styles.cardLabel}>Shown in the knee</p>
                <div className={styles.chips}>
                  {p.groups.map((g) => (
                    <button key={g.group} type="button" className={styles.chip} aria-pressed={g.shown} onClick={() => p.onGroup(g.group)}>{g.group}<span>{g.count}</span></button>
                  ))}
                </div>
            </DataCard>
          </Enter>
        </div>
        <Transcript
          bubbles={p.visit.bubbles}
          hint={p.micError || (p.micSupported ? "Press Listen and talk, or play the sample visit." : "This browser has no speech-to-text. Play the sample visit.")}
          seconds={p.seconds}
          listening={p.listening}
          playing={p.playing}
          micSupported={p.micSupported}
          onListen={p.onListen}
          onStop={p.onStop}
          onSample={p.onSample}
        />
      </section>
      <Enter className={styles.liveBar} order={2}>
        <Ribbon level={p.level} />
        <div className={styles.liveRow}>
          <div className={styles.tools} role="toolbar" aria-label="Mark a structure">
            <button type="button" className={styles.tool} aria-pressed={p.tool === "damaged"} onClick={() => p.onTool(p.tool === "damaged" ? null : "damaged")}>
              <span className={styles.dot} style={{ background: "var(--mark-damaged)" }} />Mark damaged
            </button>
            <button type="button" className={styles.tool} aria-pressed={p.tool === "important"} onClick={() => p.onTool(p.tool === "important" ? null : "important")}>
              <span className={styles.dot} style={{ background: "var(--mark-important)" }} />Mark important
            </button>
            <button type="button" className={styles.tool} disabled={p.visit.findings.length === 0} onClick={p.onClearMarks}>Clear</button>
            {p.tool && <span className={styles.toolHint}>Tap a structure of the knee</span>}
          </div>
        </div>
      </Enter>
    </div>
  );
}
