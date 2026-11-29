import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { captionLines } from "./captions";
import { Ribbon } from "./Ribbon";
import type { Bubble } from "./visit";
import styles from "./VoiceBand.module.css";

export type VoiceBandProps = {
  bubbles: readonly Bubble[];
  /** A real failure (the microphone is blocked), or "". Never a hint of what to do (D-031). */
  error: string;
  /** 0-1 loudness of the doctor's voice, for the ribbon. */
  level: number;
  /** The microphone is listening and switched on: only then is the voice line there (captain, 2026-11-29). */
  listening: boolean;
  /** The sentence of the step that is up, in place of the transcript's. Words only: no link stands in it. */
  explanation?: { id: string; text: string };
};

// The voice of the visit across the foot of the stage (captain, 2026-11-28): the voice line, and under it,
// very quietly, the sentence being said, on one line. The visit is straight talking: the microphone runs
// from the moment the live visit opens, so nothing here starts, stops or times it, and nothing stands
// above the line. The line is a picture of a microphone that hears: with the mic off, or none listening, it
// fades out and its room stays, so the sentence under it does not move (captain, 2026-11-29). The sentence is
// words only: a source is never a link inside it.
export function VoiceBand(p: VoiceBandProps) {
  const still = useReducedMotion() ?? false;
  const now = captionLines(p.bubbles, 1)[0]?.bubble;
  const line = p.explanation ? { key: p.explanation.id, text: p.explanation.text }
    : now ? { key: `s${now.id}`, text: now.text } : p.error ? { key: "error", text: p.error } : null;
  return (
    <div className={styles.band}>
      <div className={styles.voice} data-on={p.listening || undefined} aria-hidden="true"><Ribbon doctor={p.listening ? p.level : 0} /></div>
      <div className={styles.caption} role="log" aria-live="polite" aria-label={p.explanation ? "Demo explanation" : "Transcript"}>
        {/* One sentence at a time: the new one fades in where the last one fades out */}
        <AnimatePresence initial={false}>
          {line && (
            <motion.p
              key={line.key}
              className={styles.line}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: still ? 0 : 0.45 }}
            >
              {line.text}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
