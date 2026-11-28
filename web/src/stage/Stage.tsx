import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent, type CSSProperties } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Glass } from "../kit";
import { ATLAS, KNEE_IDS, SYSTEM_LOOK, partOf, regionFor } from "../body3d/atlas";
import type { KneeMode } from "../body3d/kneeDrag/drag";
import { StageBody, type Anchor, type MarkKind, type Part, type Picked, type StageBodyHandle } from "../body3d/StageBody";
import { useSpeech } from "../live/useSpeech";
import { useMicLevel } from "./useMicLevel";
import { answerFor, routeFindings, type RouteFindings } from "./api";
import { actionFor, capBoard, capDeck, boardOfAnswer, boardOfSample, boardOfVisit, stepParts, type Explainer } from "./board";
import type { Deck } from "./ReportPhase";
import { HomeLight } from "./HomeLight";
import { DragKnee } from "./DragKnee";
import { LivePhase, type AnimState, type LivePart } from "./LivePhase";
import { loadMriCase, readMri, type MriCase, type MriRead } from "./mri";
import { INITIAL, reduce, regionOpen } from "./machine";
import { OpenPhase } from "./OpenPhase";
import { ProfilePhase } from "./ProfilePhase";
import { ReportPhase } from "./ReportPhase";
import { SAMPLE_PATIENT, SAMPLE_QUESTIONS, SAMPLE_SCRIPT, SAMPLE_VISIT, SAMPLE_VISIT_CODE, isSampleVisit, sampleExplanation } from "./sample";
import { StageApiContext, createTapHub, type StageApi } from "./stageApi";
import { digestOf, segmentsOf } from "./summary";
import { pictureOf, treatmentFor, treatmentFromText, type Choice, type Played, type Step } from "./treatment";
import { ACL, BETWEEN_SECONDS, angleFor, liftedFor, matchShot, talksOfTheKnee, problemAnimation, treatmentToPlay, triggerFromText, type Shot, type Trigger } from "./liveAnimation";
import { fractureBoard, namesLeftShaft, readReplay, replayUrl, tibiaFinding, tibiaPatient } from "../body3d/tibia/entry";
import { useTibiaReplay } from "../body3d/tibia/replay";
import { tibiaDrawing } from "../body3d/tibia/drawing";
import { STEPS as tibiaSteps } from "../body3d/tibia/script";
import { entryFor } from "./library";
import { motionSeconds } from "../body3d/motions";
import { useSummary } from "./useSummary";
import { VisitMenu } from "./VisitMenu";
import { VoiceBand } from "./VoiceBand";
import { EMPTY_VISIT, findingsOf, mergeFindings, sampleAnswer, samplePlan, suggestionsFor, transcriptOf, whatIs, type Asked, type Finding, type Visit } from "./visit";
import home from "./Home.module.css";
import styles from "./Stage.module.css";
// The F13 knee drawing the team drew on 28 Nov, read from samples/ so there is one copy (vite.config.ts allows '..').
import kneeDrawing from "../../../samples/knee-labelled.svg?raw";

/** The sample visit plays a little faster than it was spoken, so a demo does not wait. */
/** A part of the live visit walked through: its script, the shots made of it, the one up, and a count that changes with every move. */
type Walk = { part: LivePart; steps: Step[]; shots: Shot[]; at: number; n: number };
const SAMPLE_PACE = 0.55;
/** A flight to a board takes this long: unhurried, and over before the pen has finished (docs/FRONTEND.md 4, camera 900-1800 ms). */
const GLIDE_SECONDS = 1.2;
/** The take-home shows the knee joint and nothing else (captain, 2026-11-28): its bones, cartilage, menisci and ligaments, by the knee pack's own groups. */
const JOINT = ATLAS.knee.filter((p) => ["bone", "cartilage", "meniscus", "ligament"].includes(p.group)).map((p) => p.id);
/** How much of the picture's height and free width the knee takes in the take-home: it is the picture there. */
const KNEE_FILL = { tall: 0.86, wide: 0.92 };
/** The deck's own two explanations: the visit, and the treatment. Questions count up from 1. */
const VISIT_TURN = 0, TREATMENT_TURN = -1;
/**
 * The treatment the sample visit's doctor shows (captain, 2026-11-28): the reconstruction, with its tunnels,
 * graft, screw and button. Only the sample visit has it without a choice on the stage: for a real visit the
 * app never picks a treatment the doctor did not (D-028).
 */
const DEMO_TREATMENT: Choice = { treatment: "acl-reconstruction", variant: "hamstring", heard: null };
/** Below this width the stage is one column and nothing stands beside the body. */
const NARROW = 900;
/**
 * How far the picture moves left in the take-home, as a share of the stage's width: into the middle of what
 * the deck leaves free.
 */
function reportShift(width: number): number {
  // The paper's width as EpicReport.module.css sizes it: 56% of the row, or what the height allows.
  const paper = Math.min(0.56 * (width - 2 * 56), ((Math.max(window.innerHeight, 680) - 170 - 96) * 760) / 540);
  return -(paper + 56) / (2 * width);
}
/** The sample visit's sentences as the transcript holds them. */
const SAMPLE_BUBBLES = SAMPLE_SCRIPT.map((line, id) => ({ id, ...line }));
/** One explanation in the deck: the visit's own, a topic of it, or an answer to a question. */
interface Turn { id: number; kind: "visit" | "treatment" | "topic" | "asked"; explainer: Explainer }

// The whole product is this one stage (docs/FRONTEND.md 2): the field and the body stay, the phase changes
// what stands around them. No routes, no links.
export function Stage() {
  const [launch] = useState(() => readReplay(new URLSearchParams(window.location.search)));
  const [state, dispatch] = useReducer(reduce, launch ? { ...INITIAL, phase: launch.index >= 0 ? "open" : "live" } : INITIAL);
  const [shaftNamed, setShaftNamed] = useState(false);
  const [handOverStep, setHandOverStep] = useState(Math.max(0, launch?.index ?? 0));
  const fracture = !!launch || shaftNamed;
  const patientCopy = useRef(launch?.index ?? -1);
  const [visit, setVisit] = useState<Visit>(EMPTY_VISIT);
  const [route, setRoute] = useState<RouteFindings | null>(null);
  // One id per stage session, so the server can ground answers in what it was told about this visit.
  const [visitId] = useState(() => `stage-${crypto.randomUUID()}`);
  const [playing, setPlaying] = useState(false);
  // The groups the user has switched off. Only the switches change this: a finding never does.
  const [hiddenGroups, setHiddenGroups] = useState<string[]>(SYSTEM_LOOK.hidden);
  const [picked, setPicked] = useState<Part | null>(null);
  const [hover, setHover] = useState<Part | null>(null);
  const [apart, setApart] = useState(0);
  const [nudge, setNudge] = useState(false);
  // What a phase can ask of the body directly (stageApi.ts): movements, pulling apart, taps on a structure.
  const bodyRef = useRef<StageBodyHandle>(null);
  const [taps] = useState(createTapHub);
  const api = useMemo<StageApi>(() => ({ playMotion: (name) => bodyRef.current?.playMotion(name), setExplode: setApart, setCompare: (id, look) => bodyRef.current?.setCompare(id, look), isolate: (ids, options) => bodyRef.current?.isolate(ids, options?.fadeOthers ?? true), setCameraView: (ids, angle) => bodyRef.current?.setCameraView(ids, angle), onPartTap: taps.listen }), [taps]);
  // The take-home chat: what was asked and tapped, the question on its way, and what stands in the ask box.
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  // The slide the deck shows: which turn it draws (null with `waiting` while an answer is on its way), and
  // which of its boxes is the newest on it.
  const [board, setBoard] = useState<{ turn: number | null; explainer: Explainer | null; waiting: string | null; step: number } | null>(null);
  // The damaged structure shown as a healthy one looks, instead of as it is: only a box of a board asks for it.
  const [healthy, setHealthy] = useState(false);
  // Where the camera was sent for the slide, and the structures the knee shows alone for it.
  const [focus, setFocus] = useState<{ parts: Picked[]; key: number; seconds: number; beside?: number; fill?: { tall: number; wide: number } } | null>(null);
  const [spot, setSpot] = useState<string[]>([]);
  const [width, setWidth] = useState(() => window.innerWidth);
  // Counts the report's sessions, so an answer that comes back after the patient has left is dropped.
  const session = useRef(0);
  const serial = useRef(0);
  // The home screen plays its opening once; after a visit it is simply there again.
  const [returned, setReturned] = useState(false);
  const [mri, setMri] = useState<MriCase | null>(null);
  const [mriRead, setMriRead] = useState<MriRead | null>(null);
  // What happens next (D-028 chapter 3): the treatment the doctor named (or the one shown when none was),
  // its steps from the server, and the animated step that is up.
  const [choice, setChoice] = useState<Choice | null>(null);
  // The live visit's two parts (D-030): the problem, then the treatment. Each plays its animation once on
  // the doctor's word and can be played again; the knee can always be dragged and clicked.
  const [part, setPart] = useState<LivePart>("problem");
  const partRef = useRef<LivePart>("problem");
  const [anim, setAnim] = useState<AnimState>("idle");
  // The problem as Vitor's chapters tell it (liveAnimation.ts): their steps, and the one that is playing.
  // A part's walk-through (captain, 2026-11-28): its script's steps as shots, and the shot that is up. A step
  // moves on when the doctor's words meet the next one, or on a tap.
  const [walk, setWalkState] = useState<Walk | null>(null);
  const walkRef = useRef<Walk | null>(null);
  const setWalk = (w: Walk | null) => {
    walkRef.current = w;
    setWalkState(w);
  };
  // The live visit stays on the whole see-through person while the doctor greets and talks in general, and
  // moves in once the talk reaches the knee: its words, a knee finding, a click on it, or a part started.
  const [kneeOpen, setKneeOpen] = useState(false);
  const animRef = useRef<AnimState>("idle");
  // Where the slider holds the knee drag, or null when it is free (KneeScrub.tsx).
  const [scrubT, setScrubT] = useState<number | null>(null);
  useEffect(() => {
    animRef.current = anim;
  }, [anim]);
  const triggerRef = useRef<Trigger | null>(null);
  // Knee structures the doctor has taken away to show what is behind them (captain, 2026-11-28).
  const [hiddenParts, setHiddenParts] = useState<string[]>([]);
  const [showMove, setShowMove] = useState(0);
  const animTimers = useRef<number[]>([]);
  // The part the doctor clicked: every sentence said from then on is pinned to it (D-025).
  const [current, setCurrent] = useState<string | null>(null);
  const currentRef = useRef<string | null>(null);
  const pinTo = (id: string | null) => {
    currentRef.current = id;
    setCurrent(id);
  };
  const patient = launch ? (launch.generic ? { ...tibiaPatient, name: "Your visit" } : tibiaPatient) : shaftNamed ? { ...SAMPLE_PATIENT, region: "shin", caseLabel: "Left shin" } : SAMPLE_PATIENT;
  const speech = useSpeech("en-US");
  const level = useMicLevel(speech.listening);
  const { phase } = state;
  const running = speech.listening || playing;

  // The visit clock runs while someone is talking; every sentence is stamped with it.
  const clockRef = useRef(0);
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      clockRef.current += 0.25;
    }, 250);
    return () => window.clearInterval(id);
  }, [running]);

  // The treatment that is up, also where a sentence that has just been said can read it.
  const choiceRef = useRef<Choice | null>(null);
  const pick = useCallback((next: Choice | null) => {
    choiceRef.current = next;
    setChoice(next);
  }, []);
  const say = useCallback((text: string, at?: number) => {
    const pinned = currentRef.current;
    setVisit((v) => ({ ...v, bubbles: [...v.bubbles, { id: v.bubbles.length, at: at ?? clockRef.current, text, ...(pinned ? { parts: [pinned] } : {}) }] }));
    // A sentence that names a treatment starts it, as if the doctor had pressed its button: the steps load,
    // begin at the first and move on by themselves. Plain rules, read once per sentence (treatment.ts).
    // Naming the treatment that is already up again does not start its steps over.
    triggerRef.current = triggerFromText(text) ?? triggerRef.current;
    if (talksOfTheKnee(text)) setKneeOpen(true);
    if (namesLeftShaft(text)) { setShaftNamed(true); setKneeOpen(true); }
    if (launch || namesLeftShaft(text) || shaftNamed) {
      const w = walkRef.current;
      if (w && animRef.current === "playing") {
        const next = matchShot(text, w.steps, w.shots, w.at);
        if (next !== null) liveRef.current.goTo(next);
      }
      return;
    }
    const up = choiceRef.current;
    const heardOf = treatmentFromText(text, up);
    const named = heardOf && treatmentToPlay(heardOf);
    if (named && (named.treatment !== up?.treatment || named.variant !== up?.variant)) {
      pick(named);
      // A graft named while the treatment is up plays that graft's steps from the start.
      if (partRef.current === "treatment") liveRef.current.startTreatment();
      return;
    }
    // A sentence that meets the next step's own words moves the walk-through on (liveAnimation.ts).
    const w = walkRef.current;
    if (w && w.part === partRef.current && animRef.current === "playing") {
      const next = matchShot(text, w.steps, w.shots, w.at);
      if (next !== null) liveRef.current.goTo(next);
    }
  }, [pick, launch, shaftNamed]);

  // Finished phrases from the microphone become transcript sentences.
  const heard = useRef(0);
  useEffect(() => {
    for (; heard.current < speech.segments.length; heard.current++) say(speech.segments[heard.current]);
  }, [speech.segments, say]);


  // A pinch on a trackpad arrives as ctrl + wheel. Over the body it zooms the camera; anywhere else it
  // would zoom the whole page and push the stage off its edges, so the page itself never zooms.
  useEffect(() => {
    const keep = (e: WheelEvent) => {
      if (e.ctrlKey) e.preventDefault();
    };
    window.addEventListener("wheel", keep, { passive: false });
    return () => window.removeEventListener("wheel", keep);
  }, []);

  // The sample visit: the script's sentences, one after another, once (docs/FRONTEND.md "Stage demo" fallback).
  const timers = useRef<number[]>([]);
  const stopSample = useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setPlaying(false);
  }, []);
  const playSample = () => {
    stopSample();
    clockRef.current = 0;
    setVisit(EMPTY_VISIT);
    setTurns([]);
    setRoute(null);
    pick(null);
    setPlaying(true);
    const plan = samplePlan(fracture ? tibiaSteps.map((s,i) => ({ at: 2+i*5, text: s.text })) : SAMPLE_SCRIPT, SAMPLE_PACE);
    timers.current = [
      ...plan.lines.map((line) => window.setTimeout(() => say(line.text, line.at), line.afterMs)),
      window.setTimeout(() => setPlaying(false), plan.endMs),
    ];
  };
  useEffect(() => stopSample, [stopSample]);

  // The patient's scan is a static sample file: loaded once, shown on the profile as soon as it is there.
  useEffect(() => {
    const ctrl = new AbortController();
    if (fracture) return;
    void loadMriCase(undefined, ctrl.signal).then((c) => {
      if (!ctrl.signal.aborted) setMri(c && c.slices.length ? c : null);
    });
    return () => ctrl.abort();
  }, [fracture]);
  // The scan is read in the background as soon as it is there: no button. By the time the visit starts the
  // 3D already knows what the report names.
  useEffect(() => {
    if (!mri) return;
    const ctrl = new AbortController();
    void readMri(mri, patient.side, patient.region === "knee", ctrl.signal)
      .then((r) => {
        if (!ctrl.signal.aborted) setMriRead(r);
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [mri, patient.side, patient.region]);

  // What the doctor has said so far is read by the plain rules at once; the transcript route, when it
  // answers (a few seconds later), has the last word on the marks and adds the plain-word facts.
  // The sample visit is a whole take-home on its own (sample.ts): played to the end, stopped on the way or
  // not played at all, the take-home tells all of it, so a demo never opens on an empty page.
  const sampleOn = useMemo(() => !fracture && isSampleVisit(visit.bubbles), [fracture, visit.bubbles]);
  const said = useMemo(() => (phase === "report" && sampleOn ? SAMPLE_BUBBLES : visit.bubbles), [phase, sampleOn, visit.bubbles]);
  const transcript = transcriptOf(said);
  // A whole-body answer of the route comes back as findings of the body pack (D-026).
  const findings = useMemo(() => findingsOf(transcript, route?.marks, route?.pack === "body" ? "body" : "knee"), [transcript, route]);
  useEffect(() => {
    if (!transcript || phase !== "live" || fracture) return;
    const ctrl = new AbortController();
    const id = window.setTimeout(() => {
      void routeFindings(visitId, transcript, `${patient.side}-${patient.region}`, ctrl.signal).then((r) => {
        if (!r || ctrl.signal.aborted) return;
        setRoute(r);
        setVisit((v) => ({ ...v, facts: r.facts }));
      });
    }, 600);
    return () => {
      window.clearTimeout(id);
      ctrl.abort();
    };
  }, [transcript, phase, visitId, patient.side, patient.region, fracture]);
  // The report's first message is the server's summary of the visit, asked for when the report opens.
  const segments = useMemo(() => segmentsOf(said), [said]);
  const { summary } = useSummary(phase === "report" && !fracture, { visitId, transcript, region: `${patient.side}-${patient.region}`, segments });
  useEffect(() => {
    const on = () => setWidth(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const shownVisit = useMemo<Visit>(() => ({ ...visit, bubbles: said, findings: fracture ? [tibiaFinding] : mergeFindings(mriRead?.findings ?? [], findings) }), [visit, said, mriRead, findings, fracture]);


  // From the profile on, the case's region matters: the body turns into an x-ray around the knee. The live
  // visit also flies the camera in at once; what the doctor names is then marked inside the knee.
  // The transcript route may answer for the whole body instead of the case's region, when the doctor's words
  // point somewhere else (D-026): its marks are then on the body pack and there is no region to open.
  const elsewhere = useMemo<Finding[]>(() => (phase === "live" || phase === "open" || phase === "report" ? findings.filter((f) => f.pack === "body") : []), [findings, phase]);
  const onBody = !fracture && elsewhere.length > 0;
  // Only the menu shows the whole solid person. From the profile on the region is what matters: the body is
  // a see-through x-ray round it and the detailed pack stands solid in its place.
  const region = fracture || phase === "menu" || onBody ? null : regionFor(patient.side, patient.region);
  // Never the whole body in the take-home: it is in on the knee from the first moment.
  const zoomed = !!region && regionOpen(phase, false) && (phase !== "live" || kneeOpen || findings.some((f) => f.pack === "knee"));
  // The 3D starts from what the MRI report names; from the live visit on, what the doctor says is added to
  // it and has the last word on a structure both name. Marks elsewhere on the body stand alone.
  const onProfile = phase === "profile";
  const shownFindings = useMemo(() => (phase === "menu" ? [] : onProfile ? (mriRead?.findings ?? []) : onBody ? elsewhere : mergeFindings(mriRead?.findings ?? [], findings)), [phase, onProfile, onBody, elsewhere, mriRead, findings]);
  // The step that is up, and what the stage's knee shows for it: the shapes drawn so far, what is lit, where the camera looks.
  const shot = walk && walk.part === part && phase === "live" && !!region && !onBody ? walk.shots[walk.at] ?? null : null;
  const picture = useMemo(() => (walk && shot?.view === "stage" ? pictureOf(walk.steps, shot.index) : null), [walk, shot]);
  // The problem to show, from what the visit calls damaged (the transcript route's marks and the MRI).
  const damagedIds = useMemo(() => shownFindings.filter((f) => f.pack === "knee" && f.kind === "damaged").map((f) => f.id), [shownFindings]);
  const problem = useMemo(() => problemAnimation(damagedIds), [damagedIds]);
  // What this visit explains, from the library (D-037): the patient's region, their findings and the doctor's words.
  const entry = useMemo(() => entryFor({ region: patient.region, said: transcript, findings: fracture ? [tibiaFinding.id] : damagedIds }), [patient.region, transcript, damagedIds, fracture]);
  // The treatment in the take-home's deck (captain, 2026-11-28). The steps are the treatment script's own
  // (GET /api/treatments, D-029), a slide each; the deck takes the first, which says why, and the ones that
  // put something into the knee: the tunnels, the graft, the screw and the button. Nothing is written here.
  // It is the treatment the doctor chose in the visit; only the sample visit, whose doctor shows the
  // reconstruction (sample.ts), has one without a choice. A real visit that named none gets no such slides.
  const told = fracture ? null : choice ?? (sampleOn ? DEMO_TREATMENT : null);
  const [scripted, setScript] = useState<{ of: Choice; steps: Played | null } | null>(null);
  useEffect(() => {
    if (phase !== "report" || !told) return;
    const ctrl = new AbortController();
    void treatmentFor(told, ctrl.signal).then((p) => {
      if (!ctrl.signal.aborted) setScript({ of: told, steps: p });
    });
    return () => ctrl.abort();
  }, [phase, told]);
  const script = scripted?.of === told ? scripted.steps : null;
  const plan = useMemo(() => {
    if (!script) return null;
    const builds = script.steps.map((s, i) => (s.actions.some((a) => a.do === "add_pin" || a.do === "add_tube") ? i : -1)).filter((i) => i >= 0);
    const picks = (builds.length ? [...new Set([0, ...builds])] : script.steps.map((_, i) => i)).slice(0, 4);
    const boxes = picks.map((i) => ({ text: script.steps[i].text, partIds: script.steps[i].partIds }));
    const explainer: Explainer = { key: `treatment-${script.id}`, title: "What happens next", headline: script.title, steps: boxes, partIds: [...new Set(boxes.flatMap((b) => b.partIds))], source: "answer", askDoctor: false };
    return { picks, explainer };
  }, [script]);
  // What the knee shows for a treatment slide: everything the script has drawn and taken away up to that step.
  const reportPicture = useMemo(() => (phase === "report" && board?.turn === TREATMENT_TURN && script && plan ? pictureOf(script.steps, plan.picks[Math.min(board.step, plan.picks.length - 1)]) : null), [phase, board, script, plan]);
  const shownPicture = picture ?? reportPicture;
  // What a treatment step is about is lit in the colour of a part worth pointing at; the doctor's own mark on it stays.
  // The part the doctor clicked is red, like a damaged one: it is what the talk is about.
  const marks = useMemo(() => ({ ...Object.fromEntries((shownPicture?.lit ?? []).map((id) => [id, "important"] as [string, MarkKind])), ...Object.fromEntries(shownFindings.filter((f) => f.pack === "knee").map((f) => [f.id, f.kind] as [string, MarkKind])), ...(phase === "live" && current ? { [current]: "damaged" as MarkKind } : {}) }), [shownFindings, shownPicture, phase, current]);
  const fractureAt = phase === "report" ? (board?.turn === TREATMENT_TURN ? 2 : 0) + Math.min(1, board?.step ?? 0)
    : phase === "open" ? handOverStep : (part === "treatment" ? 2 : 0) + Math.min(1, walk?.at ?? 0);
  const tibiaActive = fracture && (phase === "report" || phase === "live" && (kneeOpen || walk !== null));
  const tibia = useTibiaReplay(fracture, fractureAt);
  const drawing = useMemo(() => tibia.model ? tibiaDrawing(tibia.model, fractureAt) : "", [tibia.model, fractureAt]);
  // After handover the address itself is the patient's sample link. The browser can share it directly.
  useEffect(() => {
    if (!fracture) return;
    if (phase === "open" || phase === "report") {
      history.replaceState(null, "", replayUrl(fractureAt, !!launch && !launch.generic));
    } else if (phase === "live" && new URLSearchParams(location.search).has("replay")) {
      const url = new URL(location.href);
      url.searchParams.delete("replay");
      history.replaceState(null, "", url);
    }
  }, [fracture, phase, fractureAt, launch]);
  const bodyMarks = useMemo(() => Object.fromEntries(elsewhere.map((f) => [f.id, f.kind] as [string, MarkKind])), [elsewhere]);
  // While the menu's "Case" row is focused, the case shows on the body: a ring on the knee it is about
  // (D-017), and nothing else. Of the bones the region names, the kneecap is the one that sits on the joint.
  const caseBone = phase === "menu" && state.menuRow === "case" ? regionFor(patient.side, patient.region)?.bodyParts.find((id) => id.endsWith("_patella")) : undefined;
  const caseAnchor: Anchor[] = caseBone
    ? [{ key: "case", pack: "body", id: caseBone, content: <i className={home.kneeRing} aria-hidden="true" /> }]
    : [];
  // A label stands beside each mark, except beside the deck: the slide names what it is about.
  const anchors: Anchor[] = fracture && tibiaActive && phase === "live" ? [{ key: "shaft", id: fractureAt === 3 ? "locking_screw" : fractureAt === 2 ? "tibial_nail" : "left_tibia", pack: "body", content: <div className={styles.markerLabel}><strong>{tibiaSteps[fractureAt].name}</strong><i className={styles.leader} aria-hidden="true"/></div> }] : phase === "report"
    ? []
    : zoomed || onBody
    ? shownFindings.map((f) => ({
        key: f.id, pack: f.pack, id: f.id,
        content: (
          <div className={styles.markerLabel} data-kind={f.kind}>
            <strong>{f.label}</strong>
            {/* Without a model the route's note is only the name the doctor used, which the label already says. */}
            <span>{onProfile ? (f.kind === "damaged" ? "From your MRI report" : "Named in your MRI report") : (f.note.toLowerCase() !== f.label.toLowerCase() && f.note) || (f.kind === "damaged" ? "The problem" : "Named in the visit")}</span>
            <i className={styles.leader} aria-hidden="true" />
          </div>
        ),
      }))
    : caseAnchor;
  // The route says which structures to keep around the marks; they stay even when their group is hidden.
  const keep = onProfile ? mriRead?.context : route?.pack === "body" ? undefined : route?.context;
  // The camera frames what was marked last, unless the user has asked to look at something else.
  const lastMarked = shownFindings.length ? shownFindings[shownFindings.length - 1].id : null;
  // While a treatment plays the camera follows its steps, not the last mark.
  // Between the animations the knee follows the talk again (captain, 2026-11-28).
  const autoLook: Picked | null = zoomed && lastMarked && !onBody && (!picture || anim !== "playing") ? { pack: "knee", id: lastMarked } : null;

  // Each step turns the camera to what it is about from its best side, or plays its movement, which frames
  // the knee itself. A step that only points at a structure shows it alone, the rest of the joint as glass.
  const lookKey = picture ? picture.look.join(" ") : null, stepMotion = picture?.motion ?? null;
  const stepAngle = walk && shot ? angleFor(walk.steps[shot.index]) : undefined;
  const pointsOnly = !!picture && picture.implants.length === 0 && !stepMotion;
  useEffect(() => {
    // Only the live visit's own isolation is undone here; the take-home's deck sets its own.
    if (lookKey === null) {
      if (phase === "live") bodyRef.current?.isolate(null);
      return;
    }
    const ids = lookKey ? lookKey.split(" ") : [];
    bodyRef.current?.isolate(pointsOnly && ids.length ? ids : null, false);
    if (stepMotion) bodyRef.current?.playMotion(stepMotion);
    else bodyRef.current?.setCameraView(ids, stepAngle);
  }, [lookKey, stepMotion, stepAngle, pointsOnly, walk?.n, phase]);
  // What stands in front of the structure talked about lifts off while it is (liveAnimation.ts).
  const lifted = useMemo(() => (phase === "live" ? liftedFor([...(picture?.look ?? []), current]) : []), [phase, picture, current]);
  // The live visit opens on the see-through body zooming in to the knee (captain, 2026-11-28); the knee drag
  // stands only for a step that shows the shin, torn and giving way or held by the new ligament.
  const dragOn = shot?.view === "drag";
  const kneeMode: KneeMode = shot?.mode ?? (part === "problem" ? "torn" : "graft");
  const clearTimers = () => {
    animTimers.current.forEach((t) => window.clearTimeout(t));
    animTimers.current = [];
  };
  // Shows shot `i` of the walk-through. The last one is where the part ends: the buttons to go on come back,
  // and the knee stays as it is, to drag and to talk over.
  const goTo = (i: number) => {
    const w = walkRef.current;
    const next = w?.shots[i];
    if (!w || !next) return;
    if (next.view === "drag") {
      if (next.mode === "torn" && !currentRef.current) pinTo(ACL);
      setShowMove((n) => n + 1);
    }
    setScrubT(null);
    setWalk({ ...w, at: i, n: w.n + 1 });
    setAnim(i >= w.shots.length - 1 ? "done" : "playing");
  };
  const begin = (part: LivePart, steps: Step[], shots: Shot[]) => {
    if (shots.length === 0) return setAnim("done");
    walkRef.current = { part, steps, shots, at: 0, n: 0 };
    goTo(0);
  };
  // The problem: Vitor's chapters step by step, what the ACL does in the stage's knee, then the injury and
  // the knee giving way in the torn drag with the ACL lit; or the stage's movement of the damaged structure
  // when the visit is about something else.
  const run = useRef(0);
  const playProblem = () => {
    clearTimers();
    setKneeOpen(true);
    setAnim("playing");
    setWalk(null);
    const mine = ++run.current;
    if (!entry && problem.kind === "motion") {
      pinTo(problem.part);
      bodyRef.current?.playMotion(problem.motion);
      animTimers.current = [window.setTimeout(() => setAnim("done"), (motionSeconds(problem.motion) + BETWEEN_SECONDS) * 1000)];
      return;
    }
    if (!entry) return setAnim("done");
    void entry.problem({ trigger: triggerRef.current }).then((script) => {
      if (mine === run.current) begin("problem", script.steps, script.shots);
    });
  };
  // The treatment: the reconstruction, with the graft the doctor named, step by step in the stage's knee,
  // then the new ligament holding in the drag.
  const startTreatment = () => {
    clearTimers();
    setKneeOpen(true);
    setPart("treatment");
    partRef.current = "treatment";
    setPicked(null);
    setAnim("playing");
    setWalk(null);
    const mine = ++run.current;
    if (!entry) return setAnim("done");
    void entry.treatment(choiceRef.current).then(({ choice, script }) => {
      if (mine !== run.current) return;
      if (choice.treatment !== choiceRef.current?.treatment || choice.variant !== choiceRef.current?.variant) pick(choice);
      begin("treatment", script.steps, script.shots);
    });
  };
  const backToProblem = () => {
    clearTimers();
    run.current++;
    setPart("problem");
    partRef.current = "problem";
    setWalk(null);
    setAnim("done");
    bodyRef.current?.setCameraView([]);
  };
  // The words of a sentence reach these through a ref: the sentence handler is made once.
  const liveRef = useRef({ goTo, startTreatment });
  useEffect(() => {
    liveRef.current = { goTo, startTreatment };
  });

  // The take-home's deck: the visit's own explanation first, then every topic tapped and question asked.
  // What the model did not write, the sample visit brings itself, labelled as a sample.
  const demo = phase === "report" && sampleOn;
  const digest = useMemo(() => digestOf(summary, shownVisit, demo ? SAMPLE_VISIT : null), [summary, shownVisit, demo]);
  // Whether a model has answered for this visit yet: without one the sample's ready explanations are drawn at once.
  const modelOn = route?.source === "gemini" || summary !== null;
  const deck = useMemo<Turn[]>(() => {
    if (fracture) return capDeck([
      { id: VISIT_TURN, kind: "visit" as const, explainer: fractureBoard(false) },
      { id: TREATMENT_TURN, kind: "treatment" as const, explainer: fractureBoard(true) }, ...turns,
    ]);
    const own = boardOfVisit(digest, `visit-${digest.source}`);
    // The deck tells the problem first (what is torn, what it does, why the knee gives way: the visit's
    // first three parts), then the treatment a step a slide, then whatever was asked.
    const all: Turn[] = [
      ...(own ? [{ id: VISIT_TURN, kind: "visit" as const, explainer: { ...own, steps: own.steps.slice(0, 3) } }] : []),
      ...(plan ? [{ id: TREATMENT_TURN, kind: "treatment" as const, explainer: plan.explainer }] : []),
      ...turns,
    ];
    return capDeck(all);
  }, [digest, turns, plan, fracture]);
  const sheets = useMemo(() => deck.map((t) => ({ id: t.id, explainer: t.explainer, label: t.kind === "visit" ? "Your visit" : t.kind === "treatment" ? t.explainer.headline : t.kind === "asked" ? `You asked: ${t.explainer.title}` : t.explainer.title })), [deck]);
  // The overview of the deck: all its explanations as cards, the knee out of the picture meanwhile.
  const [overview, setOverview] = useState(false);
  const allSlides = overview && phase === "report";
  // The camera goes to the structures a slide is about and the knee shows them alone; with none named it
  // shows the whole knee.
  const frame = (ids: readonly string[]) => {
    // The thigh bone and the shin bone always stand with what the slide is about and stay in the
    // picture, so it reads as a knee and is seen whole; which side the camera looks from follows the slide.
    const shown = ids.length ? [...new Set([...ids, "femur", "tibia"])] : [];
    setSpot(shown);
    // The knee fills the room it has beside the paper (captain, 2026-11-28): the two bones are always in
    // the picture, and the camera stands as near as they allow.
    setFocus({ parts: (shown.length ? shown : ["femur", "tibia"]).map((id) => ({ pack: "knee" as const, id })), key: ++serial.current, seconds: GLIDE_SECONDS, fill: KNEE_FILL });
  };
  const moving = useRef(0);
  const damagedId = shownFindings.find((f) => f.kind === "damaged" && f.pack === "knee")?.id;
  // One box of an explanation is told: its slide draws it, the camera goes to what it is about and the knee
  // shows that alone, and what its own words call for is shown: a movement of the knee, the damaged
  // structure healthy or as it is (board.ts, actionFor).
  const tell = (turn: number, explainer: Explainer, at: number) => {
    const step = explainer.steps[at];
    if (!step) return;
    const act = actionFor(step);
    setBoard({ turn, explainer, waiting: null, step: at });
    // What the patient hid on the slide before comes back: the next slide may be about just that.
    setHiddenParts([]);
    if (!fracture) frame(stepParts(explainer, at));
    // A step of the treatment is shown on the whole joint: what it drills, pulls through and fixes sits between the bones.
    if (turn === TREATMENT_TURN) setSpot([]);
    setHealthy(act.compare === "healthy");
    window.clearTimeout(moving.current);
    // The movement starts when the camera has arrived, so it is seen from where the slide sent it.
    if (act.motion) moving.current = window.setTimeout(() => api.playMotion(act.motion!), GLIDE_SECONDS * 1000 + 200);
  };
  // The patient goes through the deck a slide at a time: nothing moves on by itself.
  const toStep = (at: number) => {
    if (board?.explainer && board.turn !== null) tell(board.turn, board.explainer, Math.min(Math.max(0, at), board.explainer.steps.length - 1));
  };
  // One slide back or on, through every explanation of the deck.
  const go = (by: number) => {
    const here = deck.findIndex((t) => t.id === board?.turn);
    if (!board?.explainer || here < 0) return;
    const at = board.step + by;
    if (at >= 0 && at < board.explainer.steps.length) return tell(deck[here].id, board.explainer, at);
    const other = deck[here + by];
    if (other) tell(other.id, other.explainer, by > 0 ? 0 : other.explainer.steps.length - 1);
  };
  // What the deck shows, for the slide and its controls.
  const before = deck.slice(0, Math.max(0, deck.findIndex((t) => t.id === board?.turn))).reduce((n, t) => n + t.explainer.steps.length, 0);
  const shown: Deck = {
    explainer: board?.explainer ?? null,
    step: board?.step ?? 0,
    waitingFor: board?.waiting ?? null,
    at: board?.explainer && board.turn !== null
      ? { at: before + board.step + 1, total: deck.reduce((n, t) => n + t.explainer.steps.length, 0) }
      : null,
  };

  const ask = (question: string, title = question) => {
    if (pending !== null) return;
    const mine = session.current;
    // The sample visit has explanations ready (sample.ts). With no model about, one is drawn at once; with
    // one, the model answers first and the ready one stands in if it does not.
    const ready = demo ? sampleExplanation(question) : null;
    const drawReady = (from: NonNullable<typeof ready>) => {
      const id = ++serial.current;
      const turn: Turn = { id, kind: "asked", explainer: capBoard(boardOfSample({ ...from, question: title }, `turn-${id}`)) };
      setVisit((v) => ({ ...v, asked: [...v.asked, { question: title, head: from.headline, body: from.steps.map((x) => x.text).join(" "), askDoctor: false, sample: true, lookAt: turn.explainer.partIds, board: null, sources: [] }] }));
      setTurns((all) => [...all, turn]);
      setPending(null);
      tell(turn.id, turn.explainer, 0);
    };
    if (ready && !modelOn) return drawReady(ready);
    // Until the route exists or answers: only the doctor's own sentences, labelled as a sample.
    const fallback = sampleAnswer(question, shownVisit);
    const lookingAt = spot[0] ?? null;
    window.clearTimeout(moving.current);
    setPending(title);
    setBoard({ turn: null, explainer: null, waiting: title, step: 0 });
    setHealthy(false);
    frame(fallback.lookAt);
    void answerFor(visitId, question, lookingAt).then((live) => {
      if (session.current !== mine) return;
      if (!live && ready) return drawReady(ready);
      // The route names the structure its answer is about; only a knee structure of the manifest is shown for it.
      const lookAt = [...new Set([...(live && KNEE_IDS.has(live.partId) ? [live.partId] : []), ...fallback.lookAt])];
      const asked: Asked = { ...(live ? { head: live.head, body: live.body, askDoctor: live.askDoctor, sample: false, board: live.board, sources: live.sources } : fallback), question: title, lookAt };
      const id = ++serial.current;
      const turn: Turn = { id, kind: "asked", explainer: capBoard(boardOfAnswer(asked, `turn-${id}`)) };
      setVisit((v) => ({ ...v, asked: [...v.asked, asked] }));
      setTurns((all) => [...all, turn]);
      setPending(null);
      // The newest explanation opens: its first slide is drawn at once.
      tell(turn.id, turn.explainer, 0);
    });
  };
  // The take-home opens on its first slide; there is no other page to come from.
  const opened = useRef(false);
  const first = deck[0];
  useEffect(() => {
    if (phase !== "report") {
      opened.current = false;
      return;
    }
    if (opened.current || !first || board) return;
    opened.current = true;
    start.current(first);
  }, [phase, first, board]);
  const start = useRef<(t: Turn) => void>(() => undefined);
  useEffect(() => {
    start.current = (t) => {
      const at = patientCopy.current;
      if (fracture && at >= 0) {
        patientCopy.current = -1;
        tell(at >= 2 ? TREATMENT_TURN : VISIT_TURN, fractureBoard(at >= 2), at % 2);
      } else tell(t.id, t.explainer, 0);
    };
  });
  // What the ask box offers: about the slide that is up when there is one, else the questions the visit suggests.
  const offers = useMemo(() => {
    const sentence = board?.explainer?.steps[board.step]?.text;
    const part = partOf("knee", spot[0] ?? "")?.label;
    const about = [
      ...(sentence ? [{ label: "Explain this step more simply", question: `Explain this more simply: ${sentence}`.slice(0, 500) }] : []),
      ...(part ? [{ label: "What is this part?", question: whatIs(part) }] : []),
    ];
    const rest = suggestionsFor(shownVisit).filter((q) => !about.some((o) => o.question === q)).map((q) => ({ label: q, question: q }));
    // Without a model only the sample's own questions are sure of an answer: those are what is offered.
    if (demo && !modelOn) return SAMPLE_QUESTIONS.filter((q) => !shownVisit.asked.some((a) => a.question === q)).slice(0, 3).map((q) => ({ label: q, question: q }));
    return [...about, ...rest].slice(0, 3);
  }, [board, spot, shownVisit, demo, modelOn]);

  const leave = () => {
    speech.stop();
    stopSample();
    setApart(0);
    setPicked(null);
    session.current++;
    window.clearTimeout(moving.current);
    setPending(null);
    setBoard(null);
    setSpot([]);
    setHealthy(false);
    setFocus(null);
    setDraft("");
    clearTimers();
    run.current++;
    setWalk(null);
    setHiddenParts([]);
    triggerRef.current = null;
    setAnim("idle");
  };
  const close = () => {
    leave();
    setShaftNamed(false);
    setVisit(EMPTY_VISIT);
    setTurns([]);
    setRoute(null);
    pick(null);
    setHiddenGroups(SYSTEM_LOOK.hidden);
    clockRef.current = 0;
    setReturned(true);
    dispatch({ type: "close" });
  };
  const step = (type: "next" | "prev") => {
    if (phase === "live" && fracture && type === "next") {
      setHandOverStep(fractureAt);
      patientCopy.current = fractureAt;
    }
    leave();
    setReturned(true);
    dispatch({ type });
    // The live visit starts by itself: the microphone runs at once, and the problem part comes first when it
    // is opened from the profile. Started here, in the press, so the browser lets the microphone open.
    if (reduce(state, { type }).phase !== "live") return;
    if (state.phase === "profile") {
      setPart("problem");
      partRef.current = "problem";
      setWalk(null);
      setAnim("idle");
      setKneeOpen(false);
      pinTo(null);
    }
    if (speech.supported) speech.start();
    else playSample();
  };
  // Without a microphone that answers, the visit's own recording plays instead, so the stage is never silent.
  const noMic = phase === "live" && !!speech.error && !running && visit.bubbles.length === 0;
  const playRef = useRef(playSample);
  useEffect(() => {
    playRef.current = playSample;
  });
  useEffect(() => {
    if (!noMic) return;
    const id = window.setTimeout(() => playRef.current(), 0);
    return () => window.clearTimeout(id);
  }, [noMic]);
  const named = picked ?? hover;
  // On the home screen the body keeps its place between the words and the menu: it turns, it does not
  // zoom. A scroll or a second finger over the canvas is held back here, before the scene hears of it.
  const finger = useRef<number | null>(null);
  const holdFrame = phase !== "menu" ? {} : {
    onWheelCapture: (e: ReactWheelEvent<HTMLElement>) => {
      if (e.target instanceof HTMLCanvasElement) e.stopPropagation();
    },
    onPointerDownCapture: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerType !== "touch" || !(e.target instanceof HTMLCanvasElement)) return;
      if (finger.current === null) finger.current = e.pointerId;
      else if (finger.current !== e.pointerId) e.stopPropagation();
    },
    onPointerMoveCapture: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerType === "touch" && finger.current !== null && finger.current !== e.pointerId) e.stopPropagation();
    },
    onPointerUpCapture: (e: ReactPointerEvent<HTMLElement>) => {
      if (finger.current === e.pointerId) finger.current = null;
    },
    onPointerCancelCapture: (e: ReactPointerEvent<HTMLElement>) => {
      if (finger.current === e.pointerId) finger.current = null;
    },
  };

  // The take-home opens on Explore with the deck on the visit's own explanation: its first slide is drawn
  // as soon as the phase is there.
  const openDeck = useRef<() => void>(() => undefined);
  useEffect(() => {
    openDeck.current = () => {
      if (phase === "report" && !board && pending === null && deck[0]) tell(deck[0].id, deck[0].explainer, 0);
    };
  });
  useEffect(() => {
    if (phase !== "report") return;
    const id = window.setTimeout(() => openDeck.current(), 450);
    return () => window.clearTimeout(id);
  }, [phase]);
  // The arrow keys go through the deck, unless someone is typing or on a control that uses them.
  const turnPage = useRef(go);
  useEffect(() => {
    turnPage.current = go;
  });
  const onDeck = phase === "report";
  // A knee structure can be taken out of the picture to see what is behind it, and all brought back: by the
  // doctor in the visit, and by the patient on every slide of the take-home (captain, 2026-11-28).
  const hides = phase === "live" || (onDeck && !allSlides);
  // In the take-home the knee stands left of the middle: the name of a tapped part and "Show all" stand over it, not over the paper.
  const kneeAt = onDeck && width > NARROW ? ({ "--knee-x": `${(0.5 + reportShift(width)) * 100}%` } as CSSProperties) : undefined;
  // A hand on the knee means "let me look": the whole knee comes back, so any part of it can be tapped. The
  // next slide shows its own structures alone again.
  const reveal = (e: { target: EventTarget }) => {
    if (e.target instanceof HTMLCanvasElement && spot.length) setSpot([]);
  };
  const letLook = onDeck ? { onPointerDownCapture: reveal } : {};
  useEffect(() => {
    if (!onDeck) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      // Esc steps back to see all slides, and back in again.
      if (e.key === "Escape") setOverview((open) => !open);
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") turnPage.current(e.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDeck]);
  // In the take-home the joint stands alone, no muscle and no body round it. While a slide names
  // structures, those stand whole and the rest of the joint is a faint trace (stageApi.ts, isolate); a
  // treatment step shows the whole joint less what the operation has taken away.
  const inReport = phase === "report" && zoomed;
  const alone = inReport ? spot.join("|") : "";
  const taken = reportPicture?.gone.join("|") ?? "";
  useEffect(() => {
    if (!inReport) return;
    const body = bodyRef.current;
    const apply = () => (alone ? body?.isolate(alone.split("|"), false) : body?.isolate(JOINT.filter((id) => !taken.split("|").includes(id))));
    apply();
    // The scene drops an isolate that comes before its knee is loaded and has no way to say when it is, so
    // it is told again for a few seconds. To port: a ready signal, or an `only` that keeps a trace, in StageBody.
    let tries = 0;
    const again = window.setInterval(() => { apply(); if (++tries >= 16) window.clearInterval(again); }, 500);
    return () => {
      window.clearInterval(again);
      body?.isolate(null);
    };
  }, [alone, taken, inReport]);
  // The damaged structure as a healthy one looks, for as long as a slide asks for it and the knee is open.
  useEffect(() => {
    if (!damagedId || phase !== "report") return;
    const body = bodyRef.current;
    body?.setCompare(damagedId, healthy ? "healthy" : null);
    return () => body?.setCompare(damagedId, null);
  }, [damagedId, healthy, phase]);

  return (
    <main className={styles.stage} data-fracture={fracture || undefined} data-fracture-step={tibiaActive ? tibiaSteps[fractureAt].id : undefined} data-phase={phase} data-part={phase === "live" ? part : undefined} data-overview={allSlides || undefined} style={kneeAt} {...holdFrame} {...letLook}>
      <div className={styles.field} aria-hidden="true">
        <span className={styles.blobLight} />
        <span className={styles.blobDeep} />
        <span className={styles.blobTop} />
        <HomeLight on={phase === "menu"} />
      </div>
      <StageBody
        ref={bodyRef}
        tibia={tibiaActive && tibia.model ? { model: tibia.model, time: tibia.time } : null}
        className={dragOn ? `${styles.body} ${styles.bodyAway}` : styles.body}
        away={dragOn}
        formed
        region={region}
        zoomed={zoomed}
        marks={marks}
        bodyMarks={onBody ? bodyMarks : undefined}
        bodyContext={onBody && route?.pack === "body" ? route.context : undefined}
        hiddenGroups={hiddenGroups}
        keep={keep}
        look={autoLook}
        focus={phase === "report" ? focus : null}
        only={null}
        atHome={phase === "menu"}
        shift={phase === "report" && width > NARROW ? reportShift(width) : 0}
        // Pulled apart only while the doctor is there to say what it shows: never in the take-home (captain, 2026-11-28).
        apart={phase === "live" && zoomed ? apart : 0}
        treatment={shownPicture || (hides && (hiddenParts.length || lifted.length)) ? { implants: shownPicture?.implants ?? [], gone: [...(shownPicture?.gone ?? []), ...(hides ? [...hiddenParts, ...lifted] : [])] } : null}
        nudge={phase === "profile" && nudge}
        anchors={anchors}
        onPick={(p) => {
          setPicked(p);
          // In the live visit a click on a knee structure makes it what the talk is about (D-025).
          if (phase === "live" && p?.pack === "knee") pinTo(p.id);
          if (phase === "live" && p && (p.pack === "knee" || region?.bodyParts.includes(p.id))) setKneeOpen(true);
          if (p) taps.emit(p.id, p.label);
          // In the take-home a tap on a structure writes the question about it into the ask box; the patient sends it.
          if (p && phase === "report") setDraft(whatIs(p.label));
        }}
        onHover={setHover}
      />
      {tibiaActive && tibia.error && <p className={styles.dragNote} role="alert">{tibia.error}</p>}
      {phase === "live" && region && (
        <DragKnee
          side={patient.side}
          modelUrl={ATLAS.kneeUrl}
          mode={kneeMode}
          // The new ligament is shown as itself, not in the red of the torn one it replaces.
          current={kneeMode === "graft" && current === ACL ? null : current}
          show={showMove}
          scrub={scrubT}
          onGrab={() => setScrubT(null)}
          shown={dragOn}
          onPick={(id) => {
            pinTo(id);
            setPicked(id ? partOf("knee", id) ?? null : null);
          }}
        />
      )}
      {/* The voice band is not part of the live phase's panels, so it stays put while they change. */}
      <AnimatePresence>
        {phase === "live" && (
          <motion.div key="voice" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>
            {/* Without a microphone the recorded visit takes over at once, so its failure is not shown. */}
            <VoiceBand bubbles={fracture && walk ? [{ id: fractureAt, at: 0, text: tibiaSteps[fractureAt].text }] : shownVisit.bubbles} error={playing || noMic ? "" : speech.error} level={playing ? 0.5 : level} />
          </motion.div>
        )}
      </AnimatePresence>
      <StageApiContext value={api}>
      <AnimatePresence mode="wait">
        {phase === "menu" && (
          <VisitMenu
            key="menu"
            patient={patient}
            focused={state.menuRow}
            quick={returned}
            onFocus={(row) => dispatch({ type: "menu.focus", row })}
            onTake={(row) => dispatch({ type: "menu.take", row })}
          />
        )}
        {phase === "profile" && (
          <ProfilePhase
            key="profile"
            patient={patient}
            mri={fracture ? null : mri}
            onProblem={setNudge}
            onPrev={() => step("prev")}
            onNext={() => step("next")}
          />
        )}
        {phase === "live" && (
          <LivePhase
            key="live"
            patient={patient}
            visit={onBody ? { ...shownVisit, findings: elsewhere } : shownVisit}
            part={part}
            anim={anim}
            onShowProblem={playProblem}
            onTreatment={startTreatment}
            onReplay={part === "problem" ? playProblem : startTreatment}
            onNextStep={walk && walk.part === part ? () => goTo(walk.at + 1) : undefined}
            scrub={dragOn ? { t: scrubT, onT: setScrubT } : undefined}
            onProblem={backToProblem}
            onFinish={() => step("next")}
          />
        )}
        {phase === "open" && (
          <OpenPhase
            key="open"
            patient={patient}
            patientFirst={!!launch && launch.index >= 0}
            code={SAMPLE_VISIT_CODE}
            sample
            onPrev={() => step("prev")}
            onOpen={() => step("next")}
          />
        )}
        {phase === "report" && (
          <ReportPhase
            key="report"
            patient={patient}
            deck={shown}
            sheets={sheets}
            current={board?.turn ?? null}
            overview={allSlides}
            onOverview={setOverview}
            onOpenSheet={(id) => {
              const t = deck.find((x) => x.id === id);
              setOverview(false);
              if (t) tell(t.id, t.explainer, 0);
            }}
            busy={pending !== null}
            offers={offers}
            draft={draft}
            drawing={fracture ? drawing : kneeDrawing}
            onDraft={setDraft}
            onAsk={ask}
            onGo={go}
            onStep={toStep}
            onPrev={() => step("prev")}
            onClose={close}
          />
        )}
      </AnimatePresence>
      </StageApiContext>
      {named && phase !== "menu" && (
        <Glass className={styles.picked} role="status">
          <span className={styles.pickedSystem}>{named.group}</span>
          <strong>{named.label}</strong>
          {hides && picked?.pack === "knee" && picked === named && (
            <button
              type="button"
              className={styles.pickedHide}
              onClick={() => {
                setHiddenParts((h) => (h.includes(picked.id) ? h : [...h, picked.id]));
                if (currentRef.current === picked.id) pinTo(null);
                setPicked(null);
              }}
            >
              Hide
            </button>
          )}
        </Glass>
      )}
      {hides && hiddenParts.length > 0 && (
        <button type="button" className={styles.showAll} onClick={() => setHiddenParts([])}>Show all</button>
      )}
    </main>
  );
}
