import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { LayoutGrid } from "lucide-react";
import { DURATION, EASE_ENTER } from "../kit";
import { AskPalette, type Offer } from "./AskPalette";
import type { Explainer } from "./board";
import { DeckOverview, EpicDeck, type DeckAt, type DeckSheet } from "./EpicDeck";
import type { Patient } from "./profile";
import { TopBar } from "./TopBar";
import type { Visit } from "./visit";
import epic from "./EpicReport.module.css";
import styles from "./Stage.module.css";

/** What the deck shows: the explanation and its box, or the question whose slides are on their way. */
export interface Deck { explainer: Explainer | null; step: number; waitingFor: string | null; at: DeckAt | null }

export type ReportPhaseProps = {
  patient: Patient;
  visit: Visit;
  deck: Deck;
  /** The few things to take away, a line each: what you have, what happens next, what to watch for. At most three. */
  facts: readonly { label: string; line: string }[];
  /** Every explanation of the deck, for the overview, the one that is up, and whether the overview is open. */
  sheets: readonly DeckSheet[];
  current: number | null;
  overview: boolean;
  /** A question is being answered right now. */
  busy: boolean;
  /** What the ask box offers to take. */
  offers: readonly Offer[];
  draft: string;
  /** The knee drawing, for the slides. */
  drawing: string;
  onOverview: (open: boolean) => void;
  onOpenSheet: (id: number) => void;
  onDraft: (text: string) => void;
  onAsk: (question: string, title?: string) => void;
  onGo: (by: number) => void;
  onStep: (step: number) => void;
  onPrev: () => void;
  onClose: () => void;
};

// The take-home is one screen (captain, 2026-11-28): the knee on the left, moving with the slide that is
// up; on the right one deck that tells the visit as slides, first the problem and then the treatment; at the
// foot one ask box, whose questions add slides to the same deck. No pages, no transcript, no notes on the
// screen. Every sentence was said in the visit, is a step of the treatment script, or answers a question (R3).
export function ReportPhase(p: ReportPhaseProps) {
  const reduce = useReducedMotion() ?? false;
  const mirrored = p.patient.side === "left" && p.patient.region === "knee";
  return (
    <div className={`${styles.phase} ${epic.report}`}>
      <TopBar patient={p.patient} label="take-home report" back={{ label: "Back to visit", onClick: p.onPrev }} primary={{ label: "End visit", onClick: p.onClose }} />
      <motion.section
        className={epic.deck}
        aria-label="Your visit, as slides"
        initial={reduce ? { opacity: 0 } : { opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0, transition: { duration: reduce ? DURATION.mid : DURATION.slow, ease: EASE_ENTER } }}
        exit={{ opacity: 0, transition: { duration: DURATION.fast, ease: EASE_ENTER } }}
      >
        <button type="button" className={epic.all} aria-pressed={p.overview} onClick={() => p.onOverview(!p.overview)}>
          <LayoutGrid size={14} strokeWidth={2.2} aria-hidden="true" />{p.overview ? "Back to the slide" : "All slides"}<kbd>Esc</kbd>
        </button>
        <AnimatePresence>
          {p.overview && <DeckOverview key="overview" sheets={p.sheets} current={p.current} drawing={p.drawing} mirrored={mirrored} bubbles={p.visit.bubbles} onOpen={p.onOpenSheet} />}
        </AnimatePresence>
        <div className={epic.slot} data-away={p.overview || undefined} inert={p.overview}>
          <EpicDeck explainer={p.deck.explainer} step={p.deck.step} waitingFor={p.deck.waitingFor} deck={p.deck.at} drawing={p.drawing} mirrored={mirrored} bubbles={p.visit.bubbles} onGo={p.onGo} onStep={p.onStep} onEnd={() => document.querySelector<HTMLInputElement>(`.${epic.under} input`)?.focus()} />
        </div>
        <div className={epic.under} data-away={p.overview || undefined} inert={p.overview}>
          <AskPalette draft={p.draft} busy={p.busy} offers={p.offers} onDraft={p.onDraft} onAsk={p.onAsk} />
        </div>
        {/* Under everything, only what matters most: three small boxes, a line each (captain, 2026-11-28) */}
        {p.facts.length > 0 && (
          <dl className={epic.facts} data-away={p.overview || undefined}>
            {p.facts.slice(0, 3).map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.line}</dd></div>)}
          </dl>
        )}
      </motion.section>
    </div>
  );
}
