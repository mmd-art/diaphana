import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { DURATION, EASE_ENTER, Pill } from "../kit";
import type { Patient } from "./profile";
import { SAMPLE_VISIT_CODE } from "./sample";
import { addressWith, checkTakeHome, startTakeHome } from "./takeHome";
import { TopBar } from "./TopBar";
import { codeDigits } from "./visit";
import open from "./Open.module.css";
import styles from "./Stage.module.css";

// The hand-over with two factors (Amina, 2026-11-29): the doctor's side takes the patient's mobile number and
// shows a visit PIN, the patient opens the visit with that PIN and a code texted to the phone. It is used only
// on a server started with STAGE_TAKEHOME_2FA=1; without that the stage keeps its own hand-over with the one
// fixed code (OpenPhase.tsx; captain, 2026-11-29).
export type VerifiedOpenPhaseProps = {
  patient: Patient;
  visitId: string;
  sample: boolean;
  patientFirst: boolean;
  onBack: (saved: boolean) => void;
  onSamplePreview: () => void;
  onLoad: (signal?: AbortSignal) => Promise<string | null>;
  onSave: (phone: string) => Promise<{ accessPin: string; activityLink?: string | null } | { error: string }>;
};

const spaced = (code: string) => code.replace(/^(\d{3})(\d+)$/, "$1 $2");

export function VerifiedOpenPhase({ patient, visitId, sample, patientFirst, onBack, onSamplePreview, onLoad, onSave }: VerifiedOpenPhaseProps) {
  const reduce = useReducedMotion() ?? false;
  const [side, setSide] = useState<"doctor" | "pin" | "sms">(patientFirst ? "pin" : "doctor");
  const [phone, setPhone] = useState("");
  const [accessPin, setAccessPin] = useState("");
  const [activityLink, setActivityLink] = useState<string | null>(null);
  const [submittedPin, setSubmittedPin] = useState("");
  const [typed, setTyped] = useState("");
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const [sampleSharing, setSampleSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const focusCode = useCallback((field: HTMLInputElement | null) => {
    field?.focus({ preventScroll: true });
  }, []);
  const address = new URL(addressWith(window.location.href, visitId), window.location.href).href;
  const doctor = side === "doctor";
  const sms = side === "sms";

  useEffect(() => {
    if (!patientFirst) return;
    const controller = new AbortController();
    void onLoad(controller.signal);
    return () => controller.abort();
  }, [onLoad, patientFirst]);

  useEffect(() => {
    if (!sample || patientFirst) return;
    const controller = new AbortController();
    void fetch("/api/health", { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((health) => {
        if (!controller.signal.aborted) setSampleSharing(health?.sampleTakeHome === true);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [patientFirst, sample]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    const saved = await onSave(phone);
    if ("error" in saved) setMessage(saved.error);
    else {
      setAccessPin(saved.accessPin);
      setActivityLink(saved.activityLink ?? null);
    }
    setBusy(false);
  };

  const sendSms = async (pin: string) => {
    const sent = await startTakeHome(visitId, pin);
    if ("error" in sent) return sent.error;
    if ("opened" in sent) return onLoad();
    setSubmittedPin(pin);
    setTyped("");
    setSide("sms");
    return null;
  };

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || typed.length !== 6) return;
    setBusy(true);
    setMessage("");
    if (sms) {
      const checked = await checkTakeHome(visitId, typed);
      if ("error" in checked) {
        setMessage(checked.error);
        if (checked.code === "pin_required" || checked.code === "not_started") {
          setTyped("");
          setSide("pin");
        }
      } else setMessage((await onLoad()) ?? "");
    } else setMessage((await sendSms(typed)) ?? "");
    setBusy(false);
  };

  const resend = async () => {
    if (busy) return;
    setBusy(true);
    setMessage((await sendSms(submittedPin)) ?? "");
    setBusy(false);
  };

  const preview = async () => {
    if (busy) return;
    setMessage("");
    if (!sample) return setSide("pin");
    if (!accessPin) return onSamplePreview();
    setBusy(true);
    setMessage((await sendSms(accessPin)) ?? "");
    setBusy(false);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
    } catch {
      setMessage("Select the visit link to copy it.");
    }
  };

  const swap = {
    initial: reduce ? { opacity: 0 } : { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0, transition: { duration: DURATION.slow, ease: EASE_ENTER } },
    exit: { opacity: 0, transition: { duration: DURATION.fast, ease: EASE_ENTER } },
  };
  const label = sms ? "SMS code" : "Visit PIN";
  return (
    <div className={styles.phase}>
      <TopBar patient={patient} label={doctor ? "visit finished" : "open your visit"} back={{ label: patientFirst || accessPin ? "Home" : "Back to visit", onClick: () => onBack(!!accessPin) }} />
      <section className={open.slot} data-keeps-clear aria-label={doctor ? "Visit handover" : "Open your visit"}>
        <AnimatePresence mode="wait" initial={false}>
          {doctor ? (
            <motion.form key="doctor" className={open.sheet} onSubmit={save} {...swap}>
              <h2 className={open.title}>{sample ? "Sample visit" : "Share the take-home"}</h2>
              {accessPin || sample ? (
                <>
                  {(!sample || sampleSharing) && (
                    <>
                      <p className={open.text}>{sample ? "Sample PIN for this demo." : "Give the patient this PIN in person. The link asks for it before sending a text to their phone."}</p>
                      <p className={open.code} aria-label={sample ? "Sample PIN" : "Visit PIN"}>{spaced(accessPin || SAMPLE_VISIT_CODE)}</p>
                    </>
                  )}
                  {accessPin ? (
                    <>
                      <input className={open.input} aria-label="Patient visit link" value={address} readOnly onFocus={(event) => event.currentTarget.select()} />
                      <Pill className={open.action} onClick={() => void copyLink()}>{copied ? "Link copied" : "Copy patient link"}</Pill>
                      {activityLink && <a className={open.text} href={activityLink} target="_blank" rel="noopener">View visit activity</a>}
                    </>
                  ) : sampleSharing && <Pill className={open.action} type="submit" disabled={busy}>{busy ? "Saving..." : "Create sample link"}</Pill>}
                  <Pill tone="glass" className={open.action} disabled={busy} onClick={() => void preview()}>{sample ? "Open sample here" : "Open here as patient"}</Pill>
                </>
              ) : (
                <>
                  <p className={open.text}>Enter the patient’s mobile number with its country code.</p>
                  <input className={open.input} type="tel" autoComplete="tel" aria-label="Patient mobile number" value={phone} onChange={(event) => setPhone(event.target.value)} />
                  <Pill className={open.action} type="submit" disabled={busy || !phone.trim()}>{busy ? "Saving..." : "Create patient link"}</Pill>
                </>
              )}
              <p className={open.wrong} role="alert">{message}</p>
            </motion.form>
          ) : (
            <motion.form key="patient" className={open.sheet} onSubmit={verify} {...swap}>
              <h2 className={open.title}>{sms ? "Check your text messages" : "Open your visit"}</h2>
              <p className={open.text}>{sms ? "Enter the 6-digit code sent to your phone." : "Enter the 6-digit PIN your doctor gave you."}</p>
              <div className={open.row}>
                <input
                  key={label}
                  ref={focusCode}
                  className={open.input}
                  value={spaced(typed)}
                  onChange={(event) => {
                    setTyped(codeDigits(event.target.value));
                    setMessage("");
                  }}
                  inputMode="numeric"
                  autoComplete={sms ? "one-time-code" : "off"}
                  placeholder="000 000"
                  aria-label={label}
                  aria-invalid={!!message}
                />
                <Pill type="submit" disabled={typed.length !== 6 || busy}>{sms ? "Open" : "Continue"}</Pill>
              </div>
              {sms && <Pill tone="glass" className={open.action} disabled={busy} onClick={() => void resend()}>Resend SMS</Pill>}
              <p className={open.wrong} role="alert">{message}</p>
            </motion.form>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}
