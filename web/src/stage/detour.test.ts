import { describe, expect, it } from "vitest";
import type { Presentation, Slide } from "./board";
import { homeFor, homeSlide, leadsHome, stepFrom } from "./detour";

type T = { id: number };
const visit: T = { id: -1 }, brace: T = { id: 7 }, sport: T = { id: 9 };
const boxes = (turn: T, n: number): Slide<T>[] => Array.from({ length: n }, (_, i) => ({ turn, from: i, to: i }));
const main: Presentation<T> = { key: "main", main: true, slides: boxes(visit, 5) };
const braceP: Presentation<T> = { key: "brace", main: false, slides: boxes(brace, 2) };
const sportP: Presentation<T> = { key: "sport", main: false, slides: boxes(sport, 3) };
const deck = [main, braceP, sportP];

describe("a question as a detour from the summary", () => {
  it("remembers the summary slide it was asked from", () => {
    expect(homeFor(deck, main.slides[2], 2, null)).toEqual({ turn: -1, box: 2 });
  });

  it("keeps the summary slide when the next question is asked from an answer", () => {
    const home = { turn: -1, box: 2 };
    expect(homeFor(deck, braceP.slides[1], 1, home)).toBe(home);
    expect(homeFor(deck, undefined, 0, home)).toBe(home);
  });

  it("goes from the answer's last slide back to that summary slide, not on through the deck", () => {
    const home = homeFor(deck, main.slides[2], 2, null);
    expect(stepFrom(deck, braceP.slides[0], 1, home)).toEqual({ slide: braceP.slides[1], home: false });
    expect(stepFrom(deck, braceP.slides[1], 1, home)).toEqual({ slide: main.slides[2], home: true });
  });

  it("brings every answer of several questions back to the same summary slide", () => {
    let home = homeFor(deck, main.slides[2], 2, null);
    home = homeFor(deck, braceP.slides[1], 1, home);
    expect(stepFrom(deck, sportP.slides[2], 1, home)?.slide).toBe(main.slides[2]);
  });

  it("goes back to the summary slide from the answer's first slide too", () => {
    const home = { turn: -1, box: 2 };
    expect(stepFrom(deck, braceP.slides[0], -1, home)).toEqual({ slide: main.slides[2], home: true });
    expect(leadsHome(deck, braceP.slides[1], -1, home)).toBe(false);
  });

  it("steps through the deck as before when nothing was asked from the summary", () => {
    expect(stepFrom(deck, braceP.slides[1], 1, null)).toEqual({ slide: sportP.slides[0], home: false });
    expect(stepFrom(deck, main.slides[4], 1, { turn: -1, box: 2 })).toEqual({ slide: braceP.slides[0], home: false });
    expect(stepFrom(deck, sportP.slides[2], 1, null)).toBeNull();
  });

  it("finds the summary slide again in a deck whose slides were merged", () => {
    const merged: Presentation<T> = { key: "main", main: true, slides: [{ turn: visit, from: 0, to: 1 }, { turn: visit, from: 2, to: 4 }] };
    expect(homeSlide([merged, braceP], { turn: -1, box: 3 })).toBe(merged.slides[1]);
  });
});
