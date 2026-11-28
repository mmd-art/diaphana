import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowRight, LayoutGrid, MessageCircleQuestion } from "lucide-react";
import { partOf } from "../body3d/atlas";
import { sanitizeSvg } from "../live/svg";
import { partsOnDrawing, stepParts, type Explainer } from "./board";
import { SHEET, timelineOf, type Timeline } from "./epic";
import { roughArrow, roughLine, roughLoop, roughRect } from "./rough";
import styles from "./EpicDeck.module.css";

/** Where the deck is: the slide shown, counted from 1 over every explanation in the deck, of how many in all. */
export interface DeckAt { at: number; total: number }

export type EpicDeckProps = {
  /** What to draw, or null while there is nothing yet. */
  explainer: Explainer | null;
  /** The box being told now: it and the ones before it are on the sheet. */
  step: number;
  /** The question being answered, shown while its sheet is not there yet. */
  waitingFor: string | null;
  deck: DeckAt | null;
  /** The knee drawing of the drawing step, as SVG text with its parts named in data-part. */
  drawing: string;
  /** The drawing shows a right knee; a left knee is the same drawing mirrored. */
  mirrored: boolean;
  onGo: (by: number) => void;
  onStep: (step: number) => void;
  /** Past the last slide: on to the ask box. */
  onEnd: () => void;
  /** Opens the overview of every explanation in the deck. */
  onOverview: () => void;
};

/** An explanation of the deck, for the overview: what its card is called. */
export interface DeckSheet { id: number; explainer: Explainer; label: string }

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

/** The knee drawing, traced by the pen shape by shape, and a red loop drawn round the part in question. */
function KneeSketch({ drawing, mirrored, names, label, tl, at }: { drawing: string; mirrored: boolean; names: readonly string[]; label: string; tl: Timeline; at: number }) {
  const host = useRef<HTMLDivElement>(null);
  const node = useRef<SVGSVGElement | null>(null);
  const asked = names.join("|");
  // The drawing is traced once, with the sheet; these are the times of the slide it came up on.
  const [traced] = useState(() => ({ at: tl.sketch ?? 0, lasts: tl.sketchFor }));
  useLayoutEffect(() => {
    const el = host.current;
    const svg = sanitizeSvg(drawing);
    if (!el || !svg) return;
    svg.setAttribute("aria-hidden", "true");
    const shapes = Array.from(svg.querySelectorAll<SVGGeometryElement>("[data-part] path, [data-part] ellipse, [data-part] circle, [data-part] rect, [data-part] polygon, [data-part] line, [data-part] polyline"));
    shapes.forEach((shape, i) => {
      shape.setAttribute("pathLength", "1");
      shape.classList.add(styles.traced);
      shape.dataset.run = "intro";
      shape.dataset.kind = "trace";
      shape.dataset.at = (traced.at + (i / Math.max(1, shapes.length)) * traced.lasts * 0.75).toFixed(2);
      shape.dataset.for = Math.max(0.35, traced.lasts * 0.25).toFixed(2);
    });
    el.replaceChildren(svg);
    node.current = svg;
    // Framed on its parts, so the joint fills the room it has and the labels' margin is left out.
    const boxes = Array.from(svg.querySelectorAll<SVGGraphicsElement>("[data-part]")).map((g) => g.getBBox()).filter((b) => b.width && b.height);
    if (boxes.length) {
      const left = Math.min(...boxes.map((b) => b.x)), top = Math.min(...boxes.map((b) => b.y));
      const right = Math.max(...boxes.map((b) => b.x + b.width)), bottom = Math.max(...boxes.map((b) => b.y + b.height));
      const pad = 14;
      svg.setAttribute("viewBox", `${left - pad} ${top - pad} ${right - left + 2 * pad} ${bottom - top + 2 * pad}`);
    }
    return () => {
      node.current = null;
    };
  }, [drawing, traced]);
  // The loop: drawn again on every slide, last of all.
  useLayoutEffect(() => {
    const svg = node.current;
    if (!svg) return;
    const wanted = new Set(asked.split("|"));
    const boxes = Array.from(svg.querySelectorAll<SVGGraphicsElement>("[data-part]")).filter((g) => wanted.has(g.getAttribute("data-part") ?? "")).map((g) => g.getBBox()).filter((b) => b.width && b.height);
    if (!boxes.length) return;
    const left = Math.min(...boxes.map((b) => b.x)), top = Math.min(...boxes.map((b) => b.y));
    const right = Math.max(...boxes.map((b) => b.x + b.width)), bottom = Math.max(...boxes.map((b) => b.y + b.height));
    const loop = document.createElementNS("http://www.w3.org/2000/svg", "path");
    // A loop a little wider than the part, and never so thin that a slim ligament is hidden under the line.
    loop.setAttribute("d", roughLoop((left + right) / 2, (top + bottom) / 2, Math.max((right - left) * 0.75, 20), Math.max((bottom - top) * 0.68, 20), 11 + at));
    loop.setAttribute("pathLength", "1");
    loop.setAttribute("class", styles.loop);
    loop.dataset.run = `s${at}`;
    loop.dataset.kind = "stroke";
    loop.dataset.red = "";
    loop.dataset.at = tl.loop.toFixed(2);
    loop.dataset.for = "0.65";
    svg.appendChild(loop);
    return () => loop.remove();
    // The loop's time is the slide's: read when the slide comes up, not when the clock is corrected after it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing, asked, at]);
  return (
    <figure className={styles.knee}>
      <div ref={host} className={styles.kneeDrawing} data-mirrored={mirrored} />
      <figcaption key={at} className={styles.kneeLabel}><Written text={label} run={`s${at}`} at={tl.label} lasts={0.4} /></figcaption>
    </figure>
  );
}


const ease = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);

/**
 * The drawing's clock. One per slide; every piece of the sheet says when in it it is drawn (data-at, data-for).
 * No pen is shown: the ink appears by itself (captain, 2026-11-28). A piece of an earlier slide is simply there.
 * Driven from one place so that "the slide is finished" is a fact (Next waits for it), the patient can skip
 * to the finished slide, and a headless check can seek to any moment (`window.__deck`).
 */
function useClock(root: RefObject<HTMLElement | null>, runs: readonly string[], end: number, reduce: boolean, onDrawn: () => void) {
  const done = useRef(onDrawn);
  useEffect(() => {
    done.current = onDrawn;
  });
  const skip = useRef<() => void>(() => undefined);
  useLayoutEffect(() => {
    const sheet = root.current;
    if (!sheet) return;
    const allowed = new Set(runs);
    let t = -ARRIVES * PACE, last = performance.now(), raf = 0, finished = false, held = false;
    const finish = (el: HTMLElement | SVGElement) => {
      el.dataset.done = "";
      el.style.strokeDashoffset = "";
      el.style.fillOpacity = "";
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
        } else if (kind === "trace") {
          el.style.strokeDashoffset = String(1.06 * (1 - Math.min(1, p / 0.7)));
          el.style.fillOpacity = String(Math.max(0, (p - 0.5) / 0.5));
        } else {
          el.style.strokeDashoffset = String(1.06 * (1 - ease(p)));
        }
        if (p >= 1) finish(el);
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
    if (reduce) {
      t = end;
      paint();
    }
    raf = requestAnimationFrame(tick);
    // Lets a headless check hold the clock at any moment of a slide, and read where it is.
    const hook = { seek: (s: number) => { held = true; t = s; paint(); }, play: () => { held = false; }, get t() { return t; }, end };
    (window as unknown as { __deck?: typeof hook }).__deck = hook;
    return () => cancelAnimationFrame(raf);
    // One clock per paper: the runs and the end are the slide's, read when it comes up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce]);
  return skip;
}

type SheetProps = Omit<EpicDeckProps, "explainer" | "waitingFor"> & { explainer: Explainer; /** The explanation is new on the deck: the whole sheet is drawn, from the question down. */ intro: boolean; way: Way; /** The box told before this one, for the dot that moves on. */ from: number; /** A small still picture of the slide, for the overview. */ thumb?: boolean };

/** Which way the deck is going: 1 on, -1 back. A paper leaves and comes by it. */
type Way = 1 | -1;
// A page is turned (captain, 2026-11-28): the finished paper eases out a little to the left and fades, the
// next one comes in from the right, turned on its far edge, and only then the pen starts. Back is the same, reversed.
const TURN = {
  enter: (way: Way) => ({ opacity: 0, x: way * 150, rotateY: way * -16, z: -40 }),
  center: { opacity: 1, x: 0, rotateY: 0, z: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] as const, delay: 0.1 } },
  exit: (way: Way) => ({ opacity: 0, x: way * -70, rotateY: way * 6, z: -20, transition: { duration: 0.35, ease: [0, 0, 0.2, 1] as const } }),
};
const FADE = { enter: { opacity: 0 }, center: { opacity: 1, transition: { duration: 0.2 } }, exit: { opacity: 0, transition: { duration: 0.14 } } };
/** The drawing waits this long for the paper to arrive. */
const ARRIVES = 0.5;
/** The slide's clock runs this many times faster than its times were written for: the drawing was too slow to watch (captain, 2026-11-28). */
const PACE = 2;

// One paper of the deck: a slide. It shows its explanation up to one box; the pen draws what is new on it:
// the arrow, the box and its sentence, and last the red loop round what the sentence is about. The
// narration quotes the doctor. A slide gone back to is simply there, finished.
function Sheet({ explainer, step, deck, drawing, mirrored, onGo, onStep, onEnd, onOverview, way, ...came }: SheetProps) {
  const reduce = useReducedMotion() ?? false;
  const root = useRef<HTMLElement>(null);
  const onDrawing = useMemo(() => partsOnDrawing(drawing), [drawing]);
  const steps = explainer.steps;
  // What the paper shows is settled when it comes up: on its way out it must not change.
  const [{ at, intro, from, still }] = useState(() => ({ at: Math.min(step, steps.length - 1), intro: came.intro, from: came.from, still: way < 0 }));
  const [drawn, setDrawn] = useState(false);
  const circled = stepParts(explainer, at).find((id) => onDrawing.has(id)) ?? explainer.partIds.find((id) => onDrawing.has(id));
  const tl = timelineOf(steps[at].text, explainer.headline, { intro, arrow: at > 0, sketch: intro, circled: !!circled });
  const whole = tl;
  const skip = useClock(root, intro ? ["intro", `s${at}`] : [`s${at}`], tl.end, reduce || still, () => setDrawn(true));
  // The arrow key first finishes the slide being drawn; the next press goes on (Stage listens for that one).
  useEffect(() => {
    if (drawn) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowRight" || (e.target as HTMLElement).closest("input, textarea, [role='tablist']")) return;
      e.stopImmediatePropagation();
      skip.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [drawn, skip]);
  const last = !!deck && deck.at >= deck.total;
  const now = { run: `s${at}` };
  return (
    <motion.article
      ref={root}
      className={styles.sheet}
      style={{ width: SHEET.width, height: SHEET.height }}
      aria-label={`Slide: ${explainer.headline}`}
      onClick={() => !drawn && skip.current()}
      custom={way}
      variants={reduce ? FADE : TURN}
      initial={came.thumb ? false : "enter"}
      animate="center"
      exit="exit"
    >
      <div className={styles.sketch} data-alone={!circled}>
        <header className={styles.top}>
          <Frame className={styles.tag} seed={1} run="intro" at={0.2} lasts={0.35}><Written text={explainer.title} run="intro" at={0.3} lasts={0.35} /></Frame>
          <p className={styles.meta}>
            {deck && <span className={styles.count} aria-label={`Slide ${deck.at} of ${deck.total}`}>{deck.at} / {deck.total}</span>}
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
          <ol className={styles.steps} data-dense={at >= 3 || undefined} aria-live="polite">
            {steps.slice(0, at + 1).map((s, i) => (
              <li key={i} className={styles.step}>
                {i > 0 && <span className={styles.arrow}><svg width="20" height="18" viewBox="0 0 20 18" aria-hidden="true"><Stroke d={roughArrow(18, 20 + i)} run={`s${i}`} at={tl.arrow ?? 0} lasts={0.25} /></svg></span>}
                <Frame className={styles.box} seed={30 + i} run={`s${i}`} at={tl.frame} lasts={0.45} current={i === at} long={s.text.length > 150 ? "l" : s.text.length > 84 ? "m" : undefined}>
                  <Written text={s.text} run={`s${i}`} at={tl.text} lasts={tl.textFor} />
                </Frame>
              </li>
            ))}
            {explainer.askDoctor && <li className={styles.doctor}><Written text="Ask your doctor at your next visit." {...now} at={tl.end} lasts={0.5} /></li>}
          </ol>
          {circled && <KneeSketch drawing={drawing} mirrored={mirrored} names={onDrawing.get(circled) ?? []} label={partOf("knee", circled)?.label ?? partOf("body", circled)?.label ?? circled} tl={tl} at={at} />}
        </div>
        <footer className={styles.foot}>
          <span className={styles.gap} />
          {deck && (
            <div className={styles.nav}>
              <div className={styles.dots} role="group" aria-label="Steps of this explanation">
                {steps.map((_, i) => <button key={i} type="button" aria-label={`Step ${i + 1}`} aria-current={i === at ? "step" : undefined} onClick={(e) => { e.stopPropagation(); onStep(i); }} />)}
                {/* The lit dot moves on from the box told before, so the eye is taken along */}
                <motion.i className={styles.dotNow} aria-hidden="true" initial={{ x: (reduce ? at : from) * 16 }} animate={{ x: at * 16, transition: { type: "spring", duration: 0.5, bounce: 0.25, delay: 0.25 } }} />
              </div>
              <button type="button" className={styles.round} aria-label="Back" disabled={deck.at <= 1} onClick={(e) => { e.stopPropagation(); onGo(-1); }}><ArrowLeft size={17} strokeWidth={2.2} aria-hidden="true" /></button>
              {/* Next is not there while the pen is: it comes when the slide is finished */}
              <AnimatePresence>
                {drawn && (
                  <motion.button
                    key={last ? "ask" : "next"}
                    type="button"
                    className={styles.next}
                    initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.7, x: -8 }}
                    animate={{ opacity: 1, scale: 1, x: 0, transition: { type: "spring", duration: 0.45, bounce: 0.35 } }}
                    exit={{ opacity: 0, transition: { duration: 0.1 } }}
                    onClick={(e) => { e.stopPropagation(); if (last) onEnd(); else onGo(1); }}
                  >
                    {last ? <>Ask a question <MessageCircleQuestion size={17} strokeWidth={2.1} aria-hidden="true" /></> : <>Next <ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" /></>}
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          )}
        </footer>
      </div>
    </motion.article>
  );
}

// The take-home's deck as a presentation: one large sheet of dotted paper standing in the
// scene beside the knee, turned a little towards it: one clean card, nothing under it (captain, 2026-11-28).
// It turns a touch with the pointer and breathes.
export function EpicDeck({ explainer, waitingFor, ...p }: EpicDeckProps) {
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
  const plain = { variants: reduce ? FADE : TURN, initial: "enter", animate: "center", exit: "exit" };
  // Every slide is a paper of its own. Which way it comes from, and whether its explanation is new on the
  // deck, is read from the slide that was up before it.
  const id = explainer ? `${explainer.key}:${p.step}` : waitingFor ? "waiting" : "empty";
  const n = explainer ? p.deck?.at ?? 0 : Number.MAX_SAFE_INTEGER;
  const [was, setWas] = useState({ id, key: explainer?.key ?? "", n, step: p.step });
  const [turn, setTurn] = useState<{ way: Way; intro: boolean; from: number }>({ way: 1, intro: true, from: p.step });
  if (id !== was.id) {
    const same = explainer?.key === was.key;
    setTurn({ way: n >= was.n ? 1 : -1, intro: !same, from: same ? was.step : p.step });
    setWas({ id, key: explainer?.key ?? "", n, step: p.step });
  }
  return (
    <div ref={slot} className={styles.slot} data-keeps-clear>
      <div className={styles.float}>
        <div className={styles.tilt}>
          <div className={styles.scaler}>
            <AnimatePresence initial={false} custom={turn.way}>
              {explainer ? (
                <Sheet key={id} explainer={explainer} way={turn.way} intro={turn.intro} from={turn.from} {...p} />
              ) : waitingFor ? (
                <motion.article key="waiting" className={styles.sheet} style={{ width: SHEET.width, height: SHEET.height }} aria-label="Slides" custom={turn.way} {...plain}>
                  <div className={styles.sketch}>
                    <header className={styles.top}><div className={styles.tag} data-plain><span>{waitingFor}</span></div></header>
                    <p className={styles.waiting} role="status">Sketching your answer<span aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></p>
                    <svg className={styles.scribble} viewBox="0 0 220 6" preserveAspectRatio="none" aria-hidden="true"><path className={styles.pencil} d={roughLine(220, 5)} pathLength={1} /></svg>
                  </div>
                </motion.article>
              ) : (
                <motion.article key="empty" className={styles.sheet} style={{ width: SHEET.width, height: SHEET.height }} aria-label="Slides" custom={turn.way} {...plain}>
                  <div className={styles.sketch} />
                </motion.article>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}

// The whole deck at a glance (captain, 2026-11-28; frontend_references/21's overview): one card for each
// explanation, its finished last slide small, and under it a dark label saying what it is. A card taken is
// the deck opened at that explanation.
export function DeckOverview({ sheets, current, drawing, mirrored, onOpen }: { sheets: readonly DeckSheet[]; current: number | null; drawing: string; mirrored: boolean; onOpen: (id: number) => void }) {
  const reduce = useReducedMotion() ?? false;
  const nothing = () => undefined;
  // The cards come out of where the deck stood, to the right of the middle, and go back there.
  const from = (i: number) => (reduce ? { opacity: 0 } : { opacity: 0, scale: 1.7, x: 300 - i * 60, y: -10 });
  return (
    <motion.ol className={styles.overview} aria-label="All slides" initial="away" animate="spread" exit="away">
      {sheets.map((sheet, i) => (
        <motion.li
          key={sheet.id}
          className={styles.slip}
          data-current={sheet.id === current || undefined}
          custom={i}
          variants={{ away: from(i), spread: { opacity: 1, scale: 1, x: 0, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: reduce ? 0 : i * 0.04 } } }}
        >
          <div className={styles.thumb} aria-hidden="true" inert>
            <div className={styles.thumbScale}>
              <Sheet thumb explainer={sheet.explainer} step={sheet.explainer.steps.length - 1} deck={null} drawing={drawing} mirrored={mirrored} way={-1} intro={false} from={0} onGo={nothing} onStep={nothing} onEnd={nothing} onOverview={nothing} />
            </div>
          </div>
          <span className={styles.slipLabel}>{sheet.label}</span>
          <button type="button" className={styles.slipHit} aria-label={`Open: ${sheet.label}`} onClick={() => onOpen(sheet.id)} />
        </motion.li>
      ))}
    </motion.ol>
  );
}
