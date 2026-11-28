import { useEffect, useRef, useState } from "react";
import { Pill } from "../kit";
import { clock, type Bubble } from "./visit";
import styles from "./Transcript.module.css";

export type TranscriptProps = {
  bubbles: readonly Bubble[];
  /** What stands in the column before the first sentence. */
  hint: string;
  seconds: number;
  listening: boolean;
  playing: boolean;
  micSupported: boolean;
  onListen: () => void;
  onStop: () => void;
  onSample: () => void;
};

/** How close to the end still counts as reading the newest line. */
const NEAR_END = 24;

// The live transcript: a narrow chat that runs downwards, newest sentence at the bottom, with the controls
// that start and stop it right under it.
export function Transcript({ bubbles, hint, seconds, listening, playing, micSupported, onListen, onStop, onSample }: TranscriptProps) {
  const log = useRef<HTMLDivElement>(null);
  // Someone who scrolled up to reread is left there; the chat follows again once they are back at the end.
  const following = useRef(true);
  const [faded, setFaded] = useState(false);
  const running = listening || playing;

  useEffect(() => {
    const el = log.current;
    if (el && following.current) el.scrollTo({ top: el.scrollHeight });
  }, [bubbles.length]);

  const atEnd = (el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END;
  // Only a hand on the list changes whether it follows: the chat's own smooth scroll passes through
  // positions far from the end and must not switch following off.
  const touched = () => {
    requestAnimationFrame(() => {
      if (log.current) following.current = atEnd(log.current);
    });
  };

  return (
    <div className={styles.transcript}>
      <div
        ref={log}
        className={styles.log}
        role="log"
        aria-live="polite"
        aria-label="Transcript"
        data-faded={faded}
        onScroll={(e) => setFaded(e.currentTarget.scrollTop > 0)}
        onWheel={touched}
        onTouchMove={touched}
      >
        {bubbles.length === 0 && <p className={styles.hint}>{hint}</p>}
        {bubbles.map((b) => (
          <div key={b.id} className={styles.line}>
            <span className={styles.label}>Doctor · {clock(b.at)}</span>
            {b.text}
          </div>
        ))}
      </div>
      <div className={styles.controls}>
        {running
          ? <Pill tone="glass" className={styles.control} onClick={onStop}>Stop</Pill>
          : <>
              <Pill tone="glass" className={styles.control} disabled={!micSupported} onClick={onListen}>Listen</Pill>
              <Pill tone="glass" className={styles.control} onClick={onSample}>Play sample</Pill>
            </>}
        <span className={styles.timer}>{running && <span className={styles.liveDot} />}{clock(seconds).padStart(5, "0")}</span>
      </div>
    </div>
  );
}
