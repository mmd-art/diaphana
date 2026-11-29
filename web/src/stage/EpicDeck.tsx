import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowRight, LayoutGrid, Maximize, MessageCircleQuestion, Minus, Plus, Volume2, VolumeX } from "lucide-react";
import { type Explainer } from "./board";
import { SKETCHES, mirrors, sketchTopic, type SketchTopic } from "./whiteboard";
import { SHEET, timelinesOf, type Timeline } from "./epic";
import { MAX_ZOOM, MIN_ZOOM, bound, fitAll, opening, wheelFactor, zoomAt, type Cam } from "./canvasView";
import { roughArrow, roughLine, roughRect } from "./rough";
import { LIGHT, lightProps } from "../kit";
import { SourceChips, type ChipSource, type FoundBy } from "./SourceChips";
import styles from "./EpicDeck.module.css";

/**
 * Where the deck is. Every presentation counts its own slides from 1 (captain, 2026-11-28): `at` of `total`
 * is the slide within the presentation that is up. `n` counts through the whole deck, to tell on from back;
 * `last` is the deck's last slide.
 */
export interface DeckAt { at: number; total: number; n: number; last: boolean }

export type EpicDeckProps = {
  /** What to draw, or null while there is nothing yet. */
  explainer: Explainer | null;
  /** The boxes this slide tells, `from` to `to`, drawn one after another. With one box, the ones before it are on the paper too. */
  from: number;
  to: number;
  /** The presentation the slide belongs to. A new one turns the page; inside one the paper never moves. */
  presentation: string;
  /** The question being answered, shown while its sheet is not there yet. */
  waitingFor: string | null;
  /** The model could not answer `waitingFor`; the sheet says so and offers to ask again (D-042). */
  failed?: boolean;
  onRetry?: () => void;
  deck: DeckAt | null;
  /** Whether the slides show the knee's whiteboard sketches (whiteboard.ts). */
  sketches: boolean;
  /** The sketches show a right knee; a left knee is the same sketch mirrored. */
  mirrored: boolean;
  onGo: (by: number) => void;
  /** The box the slide has come to: the knee follows it. */
  onBox: (box: number) => void;
  /** Past the last slide: on to the ask box. */
  onEnd: () => void;
  /** Opens the overview of every presentation in the deck. */
  onOverview: () => void;
  /** The voice that reads the slides: whether it is off, and the switch. null when there is no voice to switch. */
  voice: { muted: boolean; onMute: (muted: boolean) => void } | null;
  /** The pages the slide's presentation was checked against, and who found them (D-023). None on a small picture of a slide. */
  sources?: readonly ChipSource[];
  foundBy?: FoundBy;
};

/**
 * Every source a presentation has was found by Tavily's search: the summary's and an answer's `sources` are its
 * results by contract (docs/CONTRACTS.md, D-023), and a stand-in list never gets this far (Stage.tsx, groups).
 */
export const FOUND_BY: FoundBy = "tavily";

/** A presentation of the deck, for the overview: what it is called, its slides, and the pages its sentences were checked against, when the server found some (D-023). */
export interface DeckGroup { key: string; label: string; slides: readonly { explainer: Explainer; from: number; to: number }[]; sources: readonly { title: string; url: string; publisher?: string }[] }

/** What the pen is told about a piece: the run it belongs to, and when in that run it is drawn, for how long. */
type Ink = { run: string; at: number; lasts: number };
const ink = (i: Ink, kind: "stroke" | "write" | "trace") => ({ "data-run": i.run, "data-at": i.at.toFixed(2), "data-for": i.lasts.toFixed(2), "data-kind": kind });

/** A stroke the pen draws. */
function Stroke({ d, className, ...i }: Ink & { d: string; className?: string }) {
  return <path className={className ?? styles.ink} d={d} pathLength={1} {...ink(i, "stroke")} />;
}

/** A sentence in handwriting: the pen writes it letter by letter. Words stay whole when the line breaks. */
function Written({ text, ...i }: Ink & { text: string }) {
  return (
    <span className={styles.written} aria-label={text} {...ink(i, "write")}>
      {text.split(" ").map((word, n) => (
        <span key={n} aria-hidden="true">
          <span className={styles.word}>{[...word].map((c, k) => <i key={k}>{c}</i>)}</span>{" "}
        </span>
      ))}
    </span>
  );
}

/** A hand-drawn frame as big as the element it lies in, whatever its text wraps to. */
function Frame({ seed, children, className, current, long, ...i }: Ink & { seed: number; children: ReactNode; className: string; current?: boolean; long?: "m" | "l" }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Layout sizes, so the tilt and the scale the sheet is shown at do not change what is measured.
    const observer = new ResizeObserver(() => setSize({ w: el.offsetWidth, h: el.offsetHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className={className} data-current={current || undefined} data-long={long}>
      {size && (
        <svg className={styles.frame} width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden="true">
          <Stroke d={roughRect(size.w, size.h, seed)} {...i} />
        </svg>
      )}
      {children}
    </div>
  );
}

/** The slide's whiteboard sketch, wiped in from the top like a drawing on the slide's clock. */
function SketchPicture({ topic, mirrored, run, at }: { topic: SketchTopic; mirrored: boolean; run: string; at: number }) {
  return (
    <figure className={styles.knee}>
      <img className={styles.picture} src={SKETCHES[topic]} alt="" aria-hidden="true" draggable={false} data-mirrored={mirrored && mirrors(topic)} data-run={run} data-at={at.toFixed(2)} data-for="1.10" data-kind="reveal" />
    </figure>
  );
}


const ease = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);

/**
 * The drawing's clock. One per slide; every piece of the sheet says when in it it is drawn (data-at, data-for).
 * No pen is shown: the ink appears by itself (captain, 2026-11-28). A piece of an earlier slide is simply there.
 * Driven from one place so that "the slide is finished" is a fact (Next waits for it), the patient can skip
 * to the finished slide, and a headless check can seek to any moment (`window.__deck`). `marks` are the
 * moments the slide's later boxes begin: `onMark` is told how many of them have been reached.
 */
function useClock(root: RefObject<HTMLElement | null>, runs: readonly string[], end: number, waits: number, reduce: boolean, onDrawn: () => void, marks: readonly number[], onMark: (reached: number) => void) {
  const done = useRef(onDrawn), mark = useRef(onMark);
  useEffect(() => {
    done.current = onDrawn;
    mark.current = onMark;
  });
  const skip = useRef<() => void>(() => undefined);
  useLayoutEffect(() => {
    const sheet = root.current;
    if (!sheet) return;
    const allowed = new Set(runs);
    let t = -waits * PACE, last = performance.now(), raf = 0, finished = false, held = false, reached = 0;
    const finish = (el: HTMLElement | SVGElement) => {
      el.dataset.done = "";
      el.style.strokeDashoffset = "";
      el.style.fillOpacity = "";
      el.style.clipPath = "";
    };
    const paint = () => {
      for (const el of Array.from(sheet.querySelectorAll<HTMLElement | SVGElement>("[data-at]:not([data-done])"))) {
        if (reduce || !allowed.has(el.dataset.run ?? "")) {
          finish(el);
          continue;
        }
        const at = Number(el.dataset.at), p = Math.min(1, Math.max(0, (t - at) / Math.max(0.01, Number(el.dataset.for))));
        const kind = el.dataset.kind;
        if (kind === "write") {
          const units = el.querySelectorAll<HTMLElement>("i");
          const upTo = Math.ceil(p * units.length);
          for (let i = Number(el.dataset.n ?? 0); i < upTo; i++) units[i].dataset.on = "";
          el.dataset.n = String(upTo);
        } else if (kind === "reveal") {
          el.style.clipPath = `inset(0 0 ${(100 * (1 - ease(p))).toFixed(1)}% 0)`;
        } else if (kind === "trace") {
          el.style.strokeDashoffset = String(1.06 * (1 - Math.min(1, p / 0.7)));
          el.style.fillOpacity = String(Math.max(0, (p - 0.5) / 0.5));
        } else {
          el.style.strokeDashoffset = String(1.06 * (1 - ease(p)));
        }
        if (p >= 1) finish(el);
      }
      const now = marks.filter((m) => t >= m).length;
      if (now !== reached) {
        reached = now;
        mark.current(now);
      }
      if (!finished && t >= end) {
        finished = true;
        done.current();
      }
    };
    const tick = (now: number) => {
      // A frame counts for at most 50 ms: a tab that was away does not come back to a finished slide.
      const dt = held ? 0 : Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt * PACE;
      paint();
      raf = requestAnimationFrame(tick);
    };
    skip.current = () => {
      t = end + 1;
    };
    // A slide that is not drawn is finished from its first frame on.
    if (reduce) t = end;
    raf = requestAnimationFrame(tick);
    // Lets a headless check hold the clock at any moment of a slide, and read where it is.
    const hook = { seek: (s: number) => { held = true; t = s; paint(); }, play: () => { held = false; }, get t() { return t; }, end };
    (window as unknown as { __deck?: typeof hook }).__deck = hook;
    return () => cancelAnimationFrame(raf);
    // One clock per slide: the runs, the marks and the end are the slide's, read when it comes up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce]);
  return skip;
}

type SheetProps = Omit<EpicDeckProps, "explainer" | "waitingFor" | "presentation" | "failed" | "onRetry"> & { explainer: Explainer; /** The explanation is new on the paper: the whole sheet is drawn, from the question down. */ intro: boolean; /** The paper itself has just come: the drawing waits for it. */ fresh: boolean; way: Way; /** A small still picture of the slide, for the overview. */ thumb?: boolean };

/** Which way the deck is going: 1 on, -1 back. A slide gone back to is not drawn again. */
type Way = 1 | -1;
// Inside a presentation the paper never moves and nothing is animated: the slide before is gone at once and
// the new one is drawn in its place. Only a new presentation, a question that is asked, turns the page: the
// paper eases out to the left and fades, the next comes in from the right, turned on its far edge. Back is
// the same, reversed (captain, 2026-11-28).
const TURN = {
  enter: (way: Way) => ({ opacity: 0, x: way * 150, rotateY: way * -16, z: -40 }),
  center: { opacity: 1, x: 0, rotateY: 0, z: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] as const, delay: 0.1 } },
  exit: (way: Way) => ({ opacity: 0, x: way * -70, rotateY: way * 6, z: -20, transition: { duration: 0.35, ease: [0, 0, 0.2, 1] as const } }),
};
const FADE = { enter: { opacity: 0 }, center: { opacity: 1, transition: { duration: 0.2 } }, exit: { opacity: 0, transition: { duration: 0.14 } } };
/** The drawing waits this long for a new paper to arrive. */
const ARRIVES = 0.5;
/** The slide's clock runs this many times faster than its times were written for: the drawing was too slow to watch (captain, 2026-11-28). */
const PACE = 2;
/** A slide of several boxes writes smaller the more it has to say, so every box is there in full. */
const fitOf = (letters: number) => (letters > 360 ? "l" : letters > 270 ? "m" : undefined);

// One slide. With one box it shows its explanation up to that box and draws what is new: the arrow, the box
// and its sentence, and last the red loop round what the sentence is about. With several it draws them one
// after another, each in full, and says which one it has come to, so the knee can follow. A slide gone back
// to is simply there, finished.
function Sheet({ explainer, from, to, deck, sketches, mirrored, onGo, onBox, onEnd, onOverview, voice, way, sources, foundBy = null, ...came }: SheetProps) {
  const reduce = useReducedMotion() ?? false;
  const present = useIsPresent();
  const root = useRef<HTMLElement>(null);
  const steps = explainer.steps;
  // What the slide shows is settled when it comes up: on its paper's way out it must not change.
  const [{ first, last, intro, still, fresh }] = useState(() => {
    const end = Math.min(Math.max(0, to), steps.length - 1);
    return { first: Math.min(Math.max(0, from), end), last: end, intro: came.intro, still: way < 0, fresh: came.fresh };
  });
  const many = last > first;
  // One box: the paper holds it and the three before it, so a long explanation does not run off it.
  const shownFrom = many ? first : Math.max(0, last - 3);
  const told = Array.from({ length: last - first + 1 }, (_, k) => first + k);
  // The sketch a box shows is the one its own words are about, and none when they are about none (captain,
  // 2026-11-29). Time is given to a box only where its picture changes.
  const topicOf = (i: number): SketchTopic | null => (sketches && i >= 0 ? sketchTopic(steps[i].text) : null);
  const tls = timelinesOf(told.map((i) => ({ sentence: steps[i].text, arrow: i > shownFrom, circled: !!topicOf(i) && (i === first || topicOf(i) !== topicOf(i - 1)) })), explainer.headline, intro);
  // A box that was on the paper before is not drawn again: its times are never asked for.
  const tlOf = (i: number): Timeline => tls[Math.max(0, i - first)];
  const whole = tls[0];
  // The box the slide has come to: the red one, and the one whose words choose the sketch.
  const [now, setNow] = useState(still ? last : first);
  const [drawn, setDrawn] = useState(false);
  const skip = useClock(root, [...(intro ? ["intro"] : []), ...told.map((i) => `s${i}`)], tls[tls.length - 1].end, fresh ? ARRIVES : 0, reduce || still, () => setDrawn(true), tls.slice(1).map((tl) => tl.arrow ?? tl.frame), (reached) => {
    setNow(first + reached);
    // A paper on its way out has nothing more to say to the knee.
    if (present && !came.thumb) onBox(first + reached);
  });
  // The arrow key first finishes the slide being drawn; the next press goes on (Stage listens for that one).
  useEffect(() => {
    if (drawn || !present || came.thumb) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowRight" || (e.target as HTMLElement).closest("input, textarea, [role='tablist']")) return;
      e.stopImmediatePropagation();
      skip.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [drawn, skip, present, came.thumb]);
  const topic = topicOf(now);
  // The box whose picture is up: the one it changed at, whose clock it is wiped in on.
  let drawnAt = now;
  while (drawnAt > first && topicOf(drawnAt - 1) === topic) drawnAt--;
  const letters = told.reduce((n, i) => n + steps[i].text.length, 0);
  // The pages stand on a slide whose words a model wrote with them before it: an answer, or the visit's
  // summary. A step of the treatment script has its own claims and is not theirs (R3).
  const read = !came.thumb && (explainer.source === "answer" || explainer.source === "summary") ? sources ?? [] : [];
  return (
    <article
      ref={root}
      className={`${styles.sheet} ${LIGHT}`}
      data-light="tint"
      {...lightProps}
      style={{ width: SHEET.width, height: SHEET.height }}
      aria-label={`Slide: ${explainer.headline}`}
      onClick={() => !drawn && skip.current()}
    >
      <div className={styles.sketch} data-alone={!topic}>
        <header className={styles.top}>
          <Frame className={styles.tag} seed={1} run="intro" at={0.2} lasts={0.35}><Written text={explainer.title} run="intro" at={0.3} lasts={0.35} /></Frame>
          <p className={styles.meta}>
            {deck && <span className={styles.count} aria-label={`Slide ${deck.at} of ${deck.total}`}>{deck.at} / {deck.total}</span>}
            {/* The voice that reads the slides is switched off and on here: an icon, no word (captain, 2026-11-28) */}
            {deck && voice && <button type="button" className={styles.all} aria-label={voice.muted ? "Turn the voice on" : "Turn the voice off"} aria-pressed={voice.muted} onClick={(e) => { e.stopPropagation(); voice.onMute(!voice.muted); }}>{voice.muted ? <VolumeX size={15} strokeWidth={2.1} aria-hidden="true" /> : <Volume2 size={15} strokeWidth={2.1} aria-hidden="true" />}</button>}
            {/* The way to every slide at once is on the paper itself, in its corner (captain, 2026-11-28); Esc does the same */}
            {deck && <button type="button" className={styles.all} aria-label="All slides" onClick={(e) => { e.stopPropagation(); onOverview(); }}><LayoutGrid size={15} strokeWidth={2.1} aria-hidden="true" /></button>}
          </p>
        </header>
        <h2 className={styles.headline}>
          <Written text={explainer.headline} run="intro" at={whole.head} lasts={whole.headFor} />
          <span className={styles.underline}>
            <svg viewBox="0 0 220 6" preserveAspectRatio="none" aria-hidden="true"><Stroke d={roughLine(220, 2)} run="intro" at={whole.under} lasts={0.3} /></svg>
          </span>
        </h2>
        <div className={styles.columns}>
          <ol className={styles.steps} data-many={many || undefined} data-fit={many ? fitOf(letters) : undefined} data-dense={(!many && last - shownFrom >= 3) || undefined} aria-live="polite">
            {steps.slice(shownFrom, last + 1).map((s, n) => [s, shownFrom + n] as const).map(([s, i]) => (
              <li key={i} className={styles.step}>
                {i > shownFrom && <span className={styles.arrow}><svg width="20" height="18" viewBox="0 0 20 18" aria-hidden="true"><Stroke d={roughArrow(18, 20 + i)} run={`s${i}`} at={tlOf(i).arrow ?? 0} lasts={0.25} /></svg></span>}
                <Frame className={styles.box} seed={30 + i} run={`s${i}`} at={tlOf(i).frame} lasts={0.45} current={i === now} long={s.text.length > 150 ? "l" : s.text.length > 84 ? "m" : undefined}>
                  <Written text={s.text} run={`s${i}`} at={tlOf(i).text} lasts={tlOf(i).textFor} />
                </Frame>
              </li>
            ))}
            {explainer.askDoctor && last === steps.length - 1 && <li className={styles.doctor}><Written text="Ask your doctor at your next visit." run={`s${last}`} at={tlOf(last).end} lasts={0.5} /></li>}
          </ol>
          {topic && <SketchPicture key={topic} topic={topic} mirrored={mirrored} run={`s${drawnAt}`} at={tlOf(drawnAt).sketch ?? tlOf(drawnAt).loop} />}
        </div>
        <footer className={styles.foot}>
          {/* Where to read on, on the slide itself, once it is drawn (captain, 2026-11-29) */}
          <div className={styles.read} data-on={drawn || undefined}><SourceChips sources={read} foundBy={foundBy} label="Sources for this slide" /></div>
          {deck && (
            <div className={styles.nav}>
              <button type="button" className={styles.round} aria-label="Back" disabled={deck.n <= 1} onClick={(e) => { e.stopPropagation(); onGo(-1); }}><ArrowLeft size={17} strokeWidth={2.2} aria-hidden="true" /></button>
              {/* Next is not there while the slide is being drawn: it comes when the slide is finished */}
              <AnimatePresence>
                {drawn && (
                  <motion.button
                    key={deck.last ? "ask" : "next"}
                    type="button"
                    className={styles.next}
                    initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.7, x: -8 }}
                    animate={{ opacity: 1, scale: 1, x: 0, transition: { type: "spring", duration: 0.45, bounce: 0.35 } }}
                    exit={{ opacity: 0, transition: { duration: 0.1 } }}
                    onClick={(e) => { e.stopPropagation(); if (deck.last) onEnd(); else onGo(1); }}
                  >
                    {deck.last ? <>Ask a question <MessageCircleQuestion size={17} strokeWidth={2.1} aria-hidden="true" /></> : <>Next <ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" /></>}
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          )}
        </footer>
      </div>
    </article>
  );
}

// The take-home's deck as a presentation: one large sheet of dotted paper standing in the
// scene beside the knee, turned a little towards it: one clean card, nothing under it (captain, 2026-11-28).
// It turns a touch with the pointer and breathes.
export function EpicDeck({ explainer, waitingFor, presentation, failed, onRetry, ...p }: EpicDeckProps) {
  const reduce = useReducedMotion() ?? false;
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = slot.current;
    if (!el) return;
    const fit = () => el.style.setProperty("--k", String(el.clientWidth / SHEET.width));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // The sheet turns a little after the pointer, as a thing in the room would.
  useEffect(() => {
    const el = slot.current;
    if (!el || reduce) return;
    let raf = 0;
    const on = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.setProperty("--px", ((e.clientX / window.innerWidth) * 2 - 1).toFixed(3));
        el.style.setProperty("--py", ((e.clientY / window.innerHeight) * 2 - 1).toFixed(3));
      });
    };
    window.addEventListener("pointermove", on);
    return () => {
      window.removeEventListener("pointermove", on);
      cancelAnimationFrame(raf);
    };
  }, [reduce]);
  // A presentation has one paper, and every slide of it is drawn on that paper. A question asked brings a
  // paper of its own, which its answer is then drawn on. Which way a paper comes from, and whether a slide's
  // explanation is new on it, is read from the slide that was up before.
  const id = explainer ? `${explainer.key}:${p.from}-${p.to}` : waitingFor ? "waiting" : "empty";
  const n = explainer ? p.deck?.n ?? 0 : Number.MAX_SAFE_INTEGER;
  const [was, setWas] = useState({ id, key: explainer?.key ?? "", n, of: presentation, paper: explainer ? presentation : id, papers: 0 });
  const [turn, setTurn] = useState<{ way: Way; intro: boolean; fresh: boolean }>({ way: 1, intro: true, fresh: true });
  if (id !== was.id) {
    const stays = !!explainer && (was.id === "waiting" || was.of === presentation);
    const paper = stays ? was.paper : explainer ? presentation : `${id}-${was.papers + 1}`;
    setTurn({ way: n >= was.n ? 1 : -1, intro: explainer?.key !== was.key, fresh: paper !== was.paper });
    setWas({ id, key: explainer?.key ?? "", n, of: presentation, paper, papers: was.papers + (stays ? 0 : 1) });
  }
  return (
    <div ref={slot} className={styles.slot} data-keeps-clear>
      <div className={styles.float}>
        <div className={styles.tilt}>
          <div className={styles.scaler}>
            <AnimatePresence initial={false} custom={turn.way}>
              <motion.div key={was.paper} className={styles.paper} style={{ width: SHEET.width, height: SHEET.height }} custom={turn.way} variants={reduce ? FADE : TURN} initial="enter" animate="center" exit="exit">
                {explainer ? (
                  <Sheet key={id} explainer={explainer} way={turn.way} intro={turn.intro} fresh={turn.fresh} {...p} />
                ) : waitingFor ? (
                  <article className={styles.sheet} style={{ width: SHEET.width, height: SHEET.height }} aria-label="Slides" data-making={!failed || undefined}>
                    {/* The answer's own slide is up at once: the question as its title, and the boxes it will fill
                        breathing under a soft light, so it is plain the answer is being made right now (D-042) */}
                    <div className={styles.sketch}>
                      <header className={styles.top}><div className={styles.tag} data-plain><span>{waitingFor}</span></div></header>
                      {failed ? (
                        <>
                          <p className={styles.waiting} role="status">Couldn't answer right now</p>
                          <button type="button" className={`${styles.next} ${styles.retry}`} onClick={onRetry}>Try again</button>
                        </>
                      ) : (
                        <>
                          <p className={styles.waiting} role="status">Drawing your answer<span aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></p>
                          <svg className={styles.scribble} viewBox="0 0 220 6" preserveAspectRatio="none" aria-hidden="true"><path className={styles.pencil} d={roughLine(220, 5)} pathLength={1} /></svg>
                          <div className={styles.ghosts} aria-hidden="true">
                            {[0, 1, 2].map((i) => <span key={i} className={styles.ghost} style={{ "--i": i } as CSSProperties} />)}
                          </div>
                        </>
                      )}
                    </div>
                  </article>
                ) : (
                  <article className={styles.sheet} style={{ width: SHEET.width, height: SHEET.height }} aria-label="Slides"><div className={styles.sketch} /></article>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}

/** How wide a slide of the overview is drawn on its canvas, and how many stand in a row: the canvas zooms, so the size is fixed. */
const THUMB = 220;
const PER_ROW = 5;

// The whole deck at a glance (captain, 2026-11-28; frontend_references/21's overview): every presentation a
// row under its name, its slides small and finished and numbered from 1, the one that is up marked. It lies
// on a canvas that is moved like a board (captain, 2026-11-29): dragged or swiped with two fingers to pan,
// pinched, ctrl and the wheel, the buttons or + and - to zoom round the pointer, 0 or the button to see all of
// it again. It stays under the top bar and takes every pointer and wheel over it, so nothing reaches the
// knee behind. A slide taken, without a drag, is the deck opened at it.
export function DeckOverview({ groups, current, sketches, mirrored, onOpen }: { groups: readonly DeckGroup[]; /** The slide that is up. */ current: { group: string; slide: number } | null; sketches: boolean; mirrored: boolean; onOpen: (group: string, slide: number) => void }) {
  const reduce = useReducedMotion() ?? false;
  const nothing = () => undefined;
  const view = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLOListElement>(null);
  const [cam, setCamState] = useState<Cam | null>(null);
  // A move by a button or a key glides; a drag, a pinch and the wheel follow the hand at once.
  const [glide, setGlide] = useState(false);
  const camRef = useRef<Cam | null>(null);
  const sizes = () => {
    const v = view.current, w = world.current;
    return v && w ? { view: { w: v.clientWidth, h: v.clientHeight }, world: { w: w.offsetWidth, h: w.offsetHeight } } : null;
  };
  const move = (next: (c: Cam, s: NonNullable<ReturnType<typeof sizes>>) => Cam, smooth: boolean) => {
    const s = sizes();
    const c = camRef.current;
    if (!s || !c) return;
    const placed = bound(next(c, s), s.view, s.world);
    camRef.current = placed;
    setGlide(smooth && !reduce);
    setCamState(placed);
  };
  const centre = () => {
    const v = view.current;
    return v ? [v.clientWidth / 2, v.clientHeight / 2] as const : ([0, 0] as const);
  };
  const zoomBy = (factor: number) => move((c) => zoomAt(c, factor, ...centre()), true);
  const fit = () => move((_, s) => fitAll(s.view, s.world), true);
  // Placed as soon as the canvas has its size, and kept in bounds when the window changes.
  useLayoutEffect(() => {
    const el = view.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const s = sizes();
      if (!s) return;
      const placed = camRef.current ? bound(camRef.current, s.view, s.world) : opening(s.view, s.world);
      camRef.current = placed;
      setCamState(placed);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // The wheel is the canvas's own: a pinch on the trackpad or ctrl with the wheel zooms, two fingers pan.
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) move((c) => zoomAt(c, wheelFactor(e.deltaY * unit), e.clientX - r.left, e.clientY - r.top), false);
      else move((c) => ({ ...c, x: c.x - (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit, y: c.y - (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit }), false);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      const step = 90;
      const pans: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      if (e.key === "+" || e.key === "=") zoomBy(1.25);
      else if (e.key === "-" || e.key === "_") zoomBy(0.8);
      else if (e.key === "0") fit();
      else if (pans[e.key]) move((c) => ({ ...c, x: c.x + pans[e.key][0], y: c.y + pans[e.key][1] }), true);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  // Pointers on the canvas: one drags it, two pinch it. A press that moves more than a few pixels is a drag,
  // and the click it ends in opens nothing.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  const [dragging, setDragging] = useState(false);
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (pointers.current.size === 0) dragged.current = false;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const was = pointers.current.get(e.pointerId);
    if (!was) return;
    const all = [...pointers.current.entries()];
    if (all.length >= 2) {
      const [a, b] = all.map(([id, p]) => (id === e.pointerId ? { x: e.clientX, y: e.clientY } : p));
      const [pa, pb] = all.map(([, p]) => p);
      const r = e.currentTarget.getBoundingClientRect();
      const before = Math.hypot(pa.x - pb.x, pa.y - pb.y), after = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
      const midWas = { x: (pa.x + pb.x) / 2 - r.left, y: (pa.y + pb.y) / 2 - r.top };
      if (before > 0) move((c) => { const z = zoomAt(c, after / before, midWas.x, midWas.y); return { ...z, x: z.x + mid.x - midWas.x, y: z.y + mid.y - midWas.y }; }, false);
      dragged.current = true;
    } else {
      const dx = e.clientX - was.x, dy = e.clientY - was.y;
      if (!dragged.current && Math.hypot(dx, dy) < 5) return;
      if (!dragged.current) {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
      }
      dragged.current = true;
      move((c) => ({ ...c, x: c.x + dx, y: c.y + dy }), false);
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) setDragging(false);
  };
  // The rows come out of where the deck stood, to the right of the middle, and go back there.
  const out = (i: number) => (reduce ? { opacity: 0 } : { opacity: 0, scale: 1.25, x: 220, y: -10 + i * 20 });
  return (
    <motion.div
      ref={view}
      className={styles.canvas}
      data-dragging={dragging || undefined}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.3 } }}
      exit={{ opacity: 0, transition: { duration: 0.3 } }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClickCapture={(e) => {
        if (!dragged.current) return;
        e.preventDefault();
        e.stopPropagation();
        dragged.current = false;
      }}
    >
      <motion.ol
        ref={world}
        className={styles.overview}
        data-glide={glide || undefined}
        style={{ "--thumb": `${THUMB}px`, "--thumb-scale": THUMB / SHEET.width, "--per-row": PER_ROW, transform: cam ? `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})` : undefined, visibility: cam ? undefined : "hidden" } as CSSProperties}
        aria-label="All slides"
        initial="away"
        animate="spread"
        exit="away"
      >
        {groups.map((group, i) => (
          <motion.li
            key={group.key}
            className={styles.chapter}
            custom={i}
            variants={{ away: out(i), spread: { opacity: 1, scale: 1, x: 0, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: reduce ? 0 : i * 0.04 } } }}
          >
            <h3 className={styles.chapterName}>{group.label}</h3>
            <ol className={styles.slips}>
              {group.slides.map((slide, k) => (
                <li key={k} className={`${styles.slip} ${LIGHT}`} data-light="tint" data-current={(current?.group === group.key && current.slide === k) || undefined} {...lightProps}>
                  <div className={styles.thumb} aria-hidden="true" inert>
                    <div className={styles.thumbScale}>
                      <Sheet thumb explainer={slide.explainer} from={slide.from} to={slide.to} deck={null} sketches={sketches} mirrored={mirrored} way={-1} intro={false} fresh={false} voice={null} onGo={nothing} onBox={nothing} onEnd={nothing} onOverview={nothing} />
                    </div>
                  </div>
                  <span className={styles.slipNumber} aria-hidden="true">{k + 1}</span>
                  <button type="button" className={styles.slipHit} aria-label={`Open slide ${k + 1} of ${group.label}`} aria-current={(current?.group === group.key && current.slide === k) || undefined} onClick={() => onOpen(group.key, k)} />
                </li>
              ))}
            </ol>
            {/* Where to read on: the same chips as on the slides, under the presentation they belong to (captain, 2026-11-29) */}
            <SourceChips className={styles.sources} sources={group.sources} foundBy={FOUND_BY} label={`Sources for ${group.label}`} />
          </motion.li>
        ))}
      </motion.ol>
      <div className={styles.zoom} onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" aria-label="Zoom out" onClick={() => zoomBy(0.8)} disabled={!!cam && cam.k <= MIN_ZOOM}><Minus size={16} strokeWidth={2.2} aria-hidden="true" /></button>
        <span className={styles.zoomValue} aria-live="polite">{cam ? Math.round(cam.k * 100) : 100}%</span>
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1.25)} disabled={!!cam && cam.k >= MAX_ZOOM}><Plus size={16} strokeWidth={2.2} aria-hidden="true" /></button>
        <button type="button" aria-label="Show all slides" onClick={fit}><Maximize size={15} strokeWidth={2.2} aria-hidden="true" /></button>
      </div>
    </motion.div>
  );
}
