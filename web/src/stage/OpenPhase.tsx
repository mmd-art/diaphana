import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Pill } from "../kit";
import type { Patient } from "./profile";
import { TopBar } from "./TopBar";
import { codeDigits, codeOpens } from "./visit";
import open from "./Open.module.css";
import styles from "./Stage.module.css";
import { DURATION, EASE_ENTER } from "../kit";

export type OpenPhaseProps = {
  patient: Patient;
  /** The visit's six-digit code. */
  code: string;
  /** The code is the demo's fixed one, not one texted to a phone; the cards say so. */
  sample: boolean;
  patientUrl?: string;
  patientFirst?: boolean;
  onPrev: () => void;
  /** The right code was entered. */
  onOpen: () => void;
};

/** "123 456": two groups read aloud and typed more easily than six digits in a row. */
const spaced = (code: string) => code.replace(/^(\d{3})(\d+)$/, "$1 $2");

// The hand-over between the visit and the take-home, on the same stage: first the doctor's side shows the
// visit's code, then the patient opens the visit with it (the idea of the patient page, web/src/patient/).
// A wrong code says so quietly and opens nothing.
export function OpenPhase({ patient, code, sample, patientUrl, patientFirst, onPrev, onOpen }: OpenPhaseProps) {
  const reduce = useReducedMotion() ?? false;
  const [side, setSide] = useState<"doctor" | "patient">(patientFirst ? "patient" : "doctor");
  // The demo's code is already in the box, so a demo is one press; it is still checked like any other.
  const [typed, setTyped] = useState(sample ? code : "");
  const [wrong, setWrong] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (side === "patient") field.current?.focus({ preventScroll: true });
  }, [side]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (codeOpens(typed, code)) onOpen();
    else setWrong(true);
  };
  const swap = {
    initial: reduce ? { opacity: 0 } : { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0, transition: { duration: DURATION.slow, ease: EASE_ENTER } },
    exit: { opacity: 0, transition: { duration: DURATION.fast, ease: EASE_ENTER } },
  };
  return (
    <div className={styles.phase}>
      <TopBar patient={patient} label={side === "doctor" ? "visit finished" : "open your visit"} back={{ label: "Back to visit", onClick: onPrev }} />
      <section className={open.slot} data-keeps-clear aria-label={side === "doctor" ? "Visit code" : "Open your visit"}>
        <AnimatePresence mode="wait" initial={false}>
          {side === "doctor" ? (
            <motion.div key="doctor" className={open.sheet} {...swap}>
              <p className={open.eyebrow}><span>Visit finished</span></p>
              <h2 className={open.title}>Visit code</h2>
              <p className={open.code} aria-label={`Visit code ${code.split("").join(" ")}`}>{spaced(code)}</p>
              <p className={open.text}>Give this code to {patient.name}. It opens the visit to take home: the summary, what you said, and the {patient.region} in 3D.</p>
              {patientUrl && <div><label>Patient replay link<input className={open.input} aria-label="Patient replay link" readOnly value={patientUrl} onFocus={e => e.target.select()} /></label><a href={patientUrl}>Open patient replay</a></div>}
              <Pill tone="white" className={open.action} onClick={() => setSide("patient")}>Hand over to {patient.name}</Pill>
            </motion.div>
          ) : (
            <motion.form key="patient" className={open.sheet} onSubmit={submit} {...swap}>
              <p className={open.eyebrow}><span>{patient.name}</span></p>
              <h2 className={open.title}>Open your visit</h2>
              <p className={open.text}>Enter the 6-digit code from your doctor.</p>
              <div className={open.row}>
                <input
                  ref={field}
                  className={open.input}
                  value={spaced(typed)}
                  onChange={(e) => {
                    setTyped(codeDigits(e.target.value));
                    setWrong(false);
                  }}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="000 000"
                  aria-label="Visit code"
                  aria-invalid={wrong}
                  aria-describedby={wrong ? "visit-code-wrong" : undefined}
                />
                <Pill tone="white" type="submit" disabled={typed.length < 6}>Open</Pill>
              </div>
              <p id="visit-code-wrong" className={open.wrong} role="alert">{wrong && "That code is not right. Check it with your doctor and try again."}</p>
            </motion.form>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}
