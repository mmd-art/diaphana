import type { Presentation, Slide } from "./board";

// A question asked in the take-home is a detour from the visit's own slides (captain, 2026-11-29): the summary
// slide it was asked from is remembered, and the answer's slides lead back to it, not on through the deck.

/** The summary slide a question was asked from: its turn and the box that was up. */
export interface Home { turn: number; box: number }

type Turnish = { id: number };

const presentationOf = <T extends Turnish>(all: readonly Presentation<T>[], slide: Slide<T>) => all.find((p) => p.slides.includes(slide));

/** The summary slide to come back to when a question is asked from `slide`; the one already kept when it is not a summary slide. */
export function homeFor<T extends Turnish>(all: readonly Presentation<T>[], slide: Slide<T> | undefined, box: number, kept: Home | null): Home | null {
  if (!slide || !presentationOf(all, slide)?.main) return kept;
  return { turn: slide.turn.id, box: Math.min(Math.max(box, slide.from), slide.to) };
}

/** The slide of the summary that `home` stands on, read anew from the deck so a grown deck still finds it. */
export function homeSlide<T extends Turnish>(all: readonly Presentation<T>[], home: Home | null): Slide<T> | null {
  if (!home) return null;
  return all.find((p) => p.main)?.slides.find((s) => s.turn.id === home.turn && home.box >= s.from && home.box <= s.to) ?? null;
}

/** Whether a step by `by` from `slide` leaves an answer at its edge, and so goes home instead. */
export function leadsHome<T extends Turnish>(all: readonly Presentation<T>[], slide: Slide<T> | undefined, by: number, home: Home | null): boolean {
  const p = slide && presentationOf(all, slide);
  if (!slide || !p || p.main || !homeSlide(all, home)) return false;
  const i = p.slides.indexOf(slide);
  return by > 0 ? i === p.slides.length - 1 : i === 0;
}

/** Where Back (-1) or Next (+1) goes from `slide`: home from an answer's edge, otherwise the deck's next or previous slide. */
export function stepFrom<T extends Turnish>(all: readonly Presentation<T>[], slide: Slide<T> | undefined, by: number, home: Home | null): { slide: Slide<T>; home: boolean } | null {
  if (!slide) return null;
  if (leadsHome(all, slide, by, home)) return { slide: homeSlide(all, home)!, home: true };
  const flat = all.flatMap((p) => p.slides);
  const other = flat[flat.indexOf(slide) + by];
  return other ? { slide: other, home: false } : null;
}
