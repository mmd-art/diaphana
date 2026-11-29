import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, CornerDownLeft, Mic, Sparkles, Square } from "lucide-react";
import { LIGHT, lightProps } from "../kit";
import styles from "./AskPalette.module.css";
import { micTap, useTakeHomeVoice } from "./useTakeHomeVoice";

/** A question offered under the ask box: what it says there, and what is asked when it is taken. */
export interface Offer { label: string; question: string; /** The model wrote it from the slide that is up. */ ai?: boolean }

export type AskPaletteProps = {
  /** What stands in the ask box; a tap on a structure in 3D writes a question into it. */
  draft: string;
  /** A question is being answered right now. */
  busy: boolean;
  offers: readonly Offer[];
  onDraft: (text: string) => void;
  /** Ask; `title` is what the slides call the question when that is shorter than what is asked. */
  onAsk: (question: string, title?: string) => void;
  onAskVoice: (question: string, signal: AbortSignal) => Promise<string>;
  /** Told whenever a question out loud starts or ends: while it runs, nothing else may speak into the open mic. */
  onVoiceOpen?: (open: boolean) => void;
  /** Told whenever the microphone starts or stops listening to the patient. */
  onListening?: (on: boolean) => void;
};

// The one ask box of the take-home, at the foot of the stage (frontend_references/21: the ask palette). At
// rest it is one line. With the keyboard in it, it opens upwards, so the box itself stays where it is: up
// to three numbered questions to take with the arrow keys or a tap, and the keys that work here. Whatever
// is asked is answered on the slides, never in here.
export function AskPalette({ draft, busy, offers, onDraft, onAsk, onAskVoice, onVoiceOpen, onListening }: AskPaletteProps) {
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  // The offer the arrow keys are on; -1 while the patient's own words are what Enter sends.
  const [chosen, setChosen] = useState(-1);
  const voice = useTakeHomeVoice((question, signal) => {
    onDraft("");
    setChosen(-1);
    return onAskVoice(question, signal);
  });
  const voiceBusy = voice.phase !== "idle";
  const tap = micTap(voice.phase);
  const told = useRef(onVoiceOpen);
  useEffect(() => {
    told.current = onVoiceOpen;
  });
  useEffect(() => {
    told.current?.(voiceBusy);
  }, [voiceBusy]);
  useEffect(() => () => told.current?.(false), []);
  const listens = useRef(onListening);
  useEffect(() => {
    listens.current = onListening;
  });
  const listening = voice.phase === "recording";
  useEffect(() => {
    listens.current?.(listening);
  }, [listening]);
  useEffect(() => () => listens.current?.(false), []);

  const take = (o: Offer) => {
    if (busy || voiceBusy) return;
    onAsk(o.question, o.label);
    onDraft("");
    setChosen(-1);
    field.current?.blur();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || voiceBusy) return;
    if (chosen >= 0 && offers[chosen]) return take(offers[chosen]);
    const q = draft.trim();
    if (!q) return;
    onAsk(q);
    onDraft("");
    field.current?.blur();
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      setChosen(-1);
      field.current?.blur();
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && offers.length) {
      e.preventDefault();
      // The offers stand over the box: up from the box is the last of them, down from the last is the box again.
      const up = e.key === "ArrowUp";
      setChosen((at) => (at < 0 ? (up ? offers.length - 1 : -1) : up ? Math.max(0, at - 1) : at + 1 >= offers.length ? -1 : at + 1));
    }
  };

  return (
    <form
      className={`${styles.palette} ${LIGHT}`}
      {...lightProps}
      data-open={open}
      onSubmit={submit}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        setOpen(false);
        setChosen(-1);
      }}
      onKeyDown={keys}
    >
      <div className={styles.more} inert={!open}>
        <div>
          <p className={styles.hints} aria-hidden="true">
            <span>Choose <kbd><ArrowUp size={11} strokeWidth={2.4} /></kbd><kbd><ArrowDown size={11} strokeWidth={2.4} /></kbd></span>
            <span>Ask <kbd><CornerDownLeft size={11} strokeWidth={2.4} /></kbd></span>
            <span>Close <kbd>Esc</kbd></span>
            {/* The captain's ask: say so when the model wrote the questions, never over the templates (2026-11-29) */}
            {offers.some((o) => o.ai) && <span className={styles.ai}><Sparkles size={10} strokeWidth={2.2} />AI suggested</span>}
          </p>
          <ul id="ask-offers" className={styles.offers} role="listbox" aria-label="Questions to take">
            {offers.map((o, i) => (
              <li key={o.label} id={`ask-offer-${i}`} role="option" aria-selected={chosen === i}>
                {/* The keyboard stays in the box: a tap takes the offer without taking the keyboard away first */}
                <button type="button" tabIndex={-1} disabled={busy || voiceBusy} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setChosen(i)} onClick={() => take(o)}>
                  <span className={styles.number}>[{i + 1}]</span>
                  {o.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className={styles.row}>
        <input
          ref={field}
          onFocus={() => setOpen(true)}
          value={draft}
          onChange={(e) => {
            onDraft(e.target.value);
            setChosen(-1);
          }}
          maxLength={500}
          placeholder="Ask your own question"
          aria-label="Ask your own question"
          aria-expanded={open}
          aria-controls="ask-offers"
          aria-activedescendant={chosen >= 0 ? `ask-offer-${chosen}` : undefined}
          role="combobox"
          aria-autocomplete="none"
          enterKeyHint="send"
          disabled={voiceBusy}
        />
        <button
          type="button"
          className={`${styles.send} ${styles.voice}`}
          aria-label={tap === "send" ? "Stop and send voice question" : tap === "stop" ? "Stop the spoken answer" : "Ask out loud"}
          aria-pressed={voiceBusy}
          disabled={tap === "open" && busy}
          onClick={() => { setOpen(false); setChosen(-1); void voice.toggle(); }}
        >
          {tap === "open" ? <Mic size={17} aria-hidden="true" /> : <Square size={15} aria-hidden="true" />}
        </button>
        <button type="submit" className={styles.send} disabled={busy || voiceBusy || (!draft.trim() && chosen < 0)} aria-label="Ask"><ArrowUp size={16} strokeWidth={2.2} aria-hidden="true" /></button>
      </div>
      {voice.note && <p className={styles.voiceNote} role="status">{voice.note}</p>}
    </form>
  );
}
