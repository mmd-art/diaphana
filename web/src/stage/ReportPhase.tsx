import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { DURATION, EASE_ENTER } from "../kit";
import { AskPalette, type Offer } from "./AskPalette";
import type { Explainer } from "./board";
import { DeckOverview, EpicDeck, FOUND_BY, type DeckAt, type DeckGroup } from "./EpicDeck";
import type { Patient } from "./profile";
import { Ribbon } from "./Ribbon";
import { TopBar } from "./TopBar";
import epic from "./EpicReport.module.css";
import styles from "./Stage.module.css";

/** What the deck shows: the slide (an explanation and the boxes of it the slide tells) and the presentation it belongs to, or the question whose slides are on their way. */
export interface Deck { explainer: Explainer | null; from: number; to: number; presentation: string; waitingFor: string | null; /** The model could not answer `waitingFor`: its slide offers to ask again. */ failed: boolean; at: DeckAt | null }

export type ReportPhaseProps = {
  patient: Patient;
  deck: Deck;
  /** Every presentation of the deck, for the overview, the slide that is up, and whether the overview is open. */
  groups: readonly DeckGroup[];
  current: { group: string; slide: number } | null;
  overview: boolean;
  /** The voice that reads the slides: whether it is speaking, whether it is switched off, and the switch. null when there is none. */
  voice: { speaking: boolean; muted: boolean; onMute: (muted: boolean) => void } | null;
  /** A question is being answered right now. */
  busy: boolean;
  /** What the ask box offers to take. */
  offers: readonly Offer[];
  draft: string;
  /** Whether the slides show the knee's whiteboard sketches. */
  sketches: boolean;
  onOverview: (open: boolean) => void;
  onDraft: (text: string) => void;
  onAsk: (question: string, title?: string) => void;
  /** Asks the question the model could not answer once more. */
  onRetry: () => void;
  onAskVoice: (question: string, signal: AbortSignal) => Promise<string>;
  onVoiceOpen: (open: boolean) => void;
  onGo: (by: number) => void;
  /** To one slide of a presentation, counted from 0: from the overview. */
  onOpenSlide: (group: string, slide: number) => void;
  /** The box the slide that is up has come to. */
  onBox: (box: number) => void;
  onPrev: () => void;
  onClose: () => void;
};

// The take-home is one screen (captain, 2026-11-28): the knee on the left, showing what the slide that is
// up says; on the right one deck that tells the visit as slides, first the problem and then the treatment; at the
// foot one ask box, whose questions add slides to the same deck. No pages, no transcript, no notes and no
// boxes of facts on the screen (captain, 2026-11-28). Every sentence was said in the visit, is a step of the treatment script, or answers a question (R3).
export function ReportPhase(p: ReportPhaseProps) {
  const reduce = useReducedMotion() ?? false;
  const mirrored = p.patient.side === "left" && p.patient.region === "knee";
  const [listening, setListening] = useState(false);
  return (
    <div className={`${styles.phase} ${epic.report}`}>
      {/* Over all slides the way back is the way back to the slide that is up (captain, 2026-11-28); Esc does the same */}
      <TopBar
        patient={p.patient}
        label="take-home report"
        back={p.overview ? { label: p.current ? `Back to slide ${p.current.slide + 1}` : "Back to the slides", onClick: () => p.onOverview(false) } : { label: "Back to visit", onClick: p.onPrev }}
        primary={{ label: "End visit", onClick: p.onClose }}
      />
      <motion.section
        className={epic.deck}
        aria-label="Your visit, as slides"
        initial={reduce ? { opacity: 0 } : { opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0, transition: { duration: reduce ? DURATION.mid : DURATION.slow, ease: EASE_ENTER } }}
        exit={{ opacity: 0, transition: { duration: DURATION.fast, ease: EASE_ENTER } }}
      >
        <AnimatePresence>
          {p.overview && <DeckOverview key="overview" groups={p.groups} current={p.current} sketches={p.sketches} mirrored={mirrored} onOpen={p.onOpenSlide} />}
        </AnimatePresence>
        <div className={epic.slot} data-away={p.overview || undefined} inert={p.overview}>
          <EpicDeck explainer={p.deck.explainer} from={p.deck.from} to={p.deck.to} presentation={p.deck.presentation} waitingFor={p.deck.waitingFor} failed={p.deck.failed} onRetry={p.onRetry} deck={p.deck.at} sketches={p.sketches} mirrored={mirrored} voice={p.voice} sources={p.groups.find((g) => g.key === p.current?.group)?.sources} foundBy={FOUND_BY} onGo={p.onGo} onBox={p.onBox} onOverview={() => p.onOverview(true)} onEnd={() => document.querySelector<HTMLInputElement>(`.${epic.under} input`)?.focus()} />
        </div>
        {/* The voice line runs along the foot only while the patient's microphone listens, behind the ask box (captain, 2026-11-29) */}
        <div className={epic.voice} data-on={(listening && !p.overview) || undefined} aria-hidden="true"><Ribbon doctor={listening ? 0.5 : 0} /></div>
        <div className={epic.under} data-away={p.overview || undefined} inert={p.overview}>
          <AskPalette draft={p.draft} busy={p.busy} offers={p.offers} onDraft={p.onDraft} onAsk={p.onAsk} onAskVoice={p.onAskVoice} onVoiceOpen={p.onVoiceOpen} onListening={setListening} />
        </div>
      </motion.section>
    </div>
  );
}
