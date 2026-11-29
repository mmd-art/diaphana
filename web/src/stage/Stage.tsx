import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent, type CSSProperties } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Glass, Pill } from "../kit";
import { LEG_FLIGHT, legView } from "./legView";
import { motionSeconds } from "../body3d/motions";
import { ATLAS, KNEE_IDS, SYSTEM_LOOK, partOf, regionFor } from "../body3d/atlas";
import type { KneeMode } from "../body3d/kneeDrag/drag";
import type { KneeSurgeryPlayback } from "../body3d/implantMeshes";
import { kneeSurgeryStepOf, type GraftVariant } from "../body3d/knee/surgeryMotion";
import { StageBody, type Anchor, type KneeProblemPlayback, type MarkKind, type Part, type Picked, type Scrub, type ShinScrub, type ShinTrigger, type StageBodyHandle } from "../body3d/StageBody";
import { lumbarContext, spineBoard, spineFindings, spineMotionFor } from "../body3d/spine/entry";
import { MICRODISCECTOMY, heardSpineFindings, spineFindingsWith, spineSheetMotion, spineTreatmentBoards, spineTreatmentFromText } from "../body3d/spine/voice";
import { useSpineVisit } from "../body3d/spine/useSpineVisit";
import { herniatedDisc, type LumbarPlayback } from "../body3d/spine/motion";
import { useSpeech } from "../live/useSpeech";
import { useMicLevel } from "./useMicLevel";
import { answerFor, routeFindings, type RouteFindings } from "./api";
import { homeFor, leadsHome, stepFrom, type Home } from "./detour";
import { actionFor, capBoard, capDeck, chaptersOfTreatment, boardOfAnswer, boardOfSample, boardOfVisit, presentationsOf, stepParts, type Explainer } from "./board";
import { kneeActionFor, type KneeAction } from "./kneeAction";
import { KneeScrub } from "./KneeScrub";
import { narrationOf } from "./narration";
import { useNarration } from "./useNarration";
import type { Deck } from "./ReportPhase";
import { HomeLight } from "./HomeLight";
import { JOINT, KNEE_SOFT } from "./kneeLook";
import { LivePhase, type AnimState, type LivePart } from "./LivePhase";
import { onConsultation, onExample } from "../live/sentScan";
import { flaggedFindings, readRows, reportRows, sentMri } from "./mriUpload";
import { loadMriCase, readMri, type MriCase, type MriRead } from "./mri";
import type { SentScan } from "../live/MriSubmit";
import { INITIAL, reduce, regionOpen } from "./machine";
import { OpenPhase } from "./OpenPhase";
import { VerifiedOpenPhase } from "./VerifiedOpenPhase";
import { ProfilePhase } from "./ProfilePhase";
import { ReportPhase } from "./ReportPhase";
import { SAMPLE_PATIENT, SAMPLE_QUESTIONS, SAMPLE_SCRIPT, SAMPLE_VISIT, SAMPLE_EXPLANATIONS, SAMPLE_VISIT_CODE, SPINE_PATIENT, SPINE_SCRIPT, isSampleVisit } from "./sample";
import { StageApiContext, createTapHub, type StageApi, type ViewAngle } from "./stageApi";
import { digestOf, segmentsOf } from "./summary";
import { pictureOf, treatmentFor, treatmentFromText, type Choice, type Played, type Step } from "./treatment";
import { ACL, BETWEEN_SECONDS, followsTopic, SHOT_SECONDS, timelineAt, angleFor, asTrigger, liftedFor, matchShot, scrubPose, stillTorn, surgeryFrameFor, talksOfTheKnee, problemAnimation, problemVisualFor, treatmentToPlay, triggerFromText, type Shot, type Trigger } from "./liveAnimation";
import { entryFor } from "./library";
import { KNEE_LOOK, bodyHidden, kneeShown, type Layers } from "./kneeLayers";
import { addressWith, openTakeHome, saveTakeHome, startTakeHome, visitInAddress, type TakeHome } from "./takeHome";
import { useSummary } from "./useSummary";
import { VisitMenu } from "./VisitMenu";
import { VoiceBand } from "./VoiceBand";
import { suggestionCache, type SlideText } from "./suggest";
import { EMPTY_VISIT, findingsOf, mergeFindings, sampleAnswer, samplePlan, suggestionsFor, transcriptOf, whatIs, type Asked, type Finding, type Source, type Visit } from "./visit";
import styles from "./Stage.module.css";

/** The sample visit plays a little faster than it was spoken, so a demo does not wait. */
/** A part of the live visit walked through: its script, the shots made of it, the one up, and a count that changes with every move. */
type Walk = { part: LivePart; steps: Step[]; shots: Shot[]; at: number; n: number };
const SAMPLE_PACE = 0.55;
/** How long the way back from an answer to the summary shows all slides before landing on the one it left. */
const HOMING_MS = 1100;
/** A flight to a board takes this long: unhurried, and over before the pen has finished (docs/FRONTEND.md 4, camera 900-1800 ms). */
const GLIDE_SECONDS = 1.2;
// The knee carries at most this many names at once, the newest; more crowd it (captain, 2026-11-29).
const MAX_LABELS = 3;
/** How much of the picture's height and free width the knee takes in the take-home: it is the picture there. */
const KNEE_FILL = { tall: 0.86, wide: 0.92 };
/**
 * The inside of the joint, which stands round whatever a slide is about: the two bones, their cartilage, the
 * menisci and the two ligaments that cross between them. Only ids the knee pack has.
 */
const KNEE_CORE = ["femur", "tibia", "femoral_cartilage", "lateral_tibial_cartilage", "medial_tibial_cartilage", "lateral_meniscus", "medial_meniscus", "anterior_cruciate_ligament", "posterior_cruciate_ligament"].filter((id) => KNEE_IDS.has(id));
/**
 * A presentation names at most this many pages to read on: all the routes give (five, server/routes/live.mjs).
 * Two stand as chips and the rest behind `+N` (SourceChips.tsx; captain, 2026-11-29, before that three in all).
 */
const MAX_SOURCES = 5;
/** After the voice has read a slide the next one comes after this long. */
const READ_ON_MS = 700;
/** The deck's own explanations: the visit is 0, the treatment's sheets count down from -1. Questions count up from 1. */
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
const NONE: readonly string[] = [];
const SAMPLE_BUBBLES = SAMPLE_SCRIPT.map((line, id) => ({ id, ...line }));
/** One explanation in the deck: the visit's own, a topic of it, or an answer to a question. */
interface Turn { id: number; kind: "visit" | "treatment" | "topic" | "asked"; explainer: Explainer; /** The pages an answer was checked against (D-023). */ sources?: Source[] }

// The whole product is this one stage (docs/FRONTEND.md 2): the field and the body stay, the phase changes
// what stands around them. No routes; one address, the patient's, which opens a finished visit (takeHome.ts).
export function Stage() {
  // A visit's own address, opened on the patient's device: the stage starts at the code box of that visit.
  const [fromAddress, setFromAddress] = useState(() => visitInAddress(window.location.search));
  const [state, dispatch] = useReducer(reduce, fromAddress ? { ...INITIAL, phase: "open" as const } : INITIAL);
  const [visit, setVisit] = useState<Visit>(EMPTY_VISIT);
  const [route, setRoute] = useState<RouteFindings | null>(null);
  // One id per stage session, so the server can ground answers in what it was told about this visit; the
  // visit the address names keeps its own.
  const [visitId, setVisitId] = useState(() => fromAddress ?? `stage-${crypto.randomUUID()}`);
  const [saveKey, setSaveKey] = useState(() => crypto.randomUUID());
  const handover = useRef<TakeHome<Turn> | null>(null);
  // The visit's write token, from its first save: it stays in this tab only, and only with it is the visit saved again.
  const writeToken = useRef<string | null>(null);
  const save = async (how: { sample: true } | { phone: string }) => {
    const saved = await saveTakeHome(visitId, saveKey, how, handover.current!, writeToken.current);
    if (!("error" in saved) && saved.writeToken) writeToken.current = saved.writeToken;
    return saved;
  };
  // Whether this server hands a visit over with a visit PIN and an SMS code (STAGE_TAKEHOME_2FA=1). It says so
  // itself; until it has, and on any server that does not, the hand-over is the stage's own with the fixed code.
  const [twoFactor, setTwoFactor] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    void fetch("/api/health", { signal: ctrl.signal }).then((r) => (r.ok ? r.json() : null)).then((h: { sampleTakeHome?: boolean } | null) => {
      if (!ctrl.signal.aborted) setTwoFactor(h?.sampleTakeHome === false);
    }).catch(() => undefined);
    return () => ctrl.abort();
  }, []);
  const [playing, setPlaying] = useState(false);
  // The groups the user has switched off. Only the switches change this: a finding never does.
  const [hiddenGroups, setHiddenGroups] = useState<string[]>(SYSTEM_LOOK.hidden);
  const [picked, setPicked] = useState<Part | null>(null);
  const [hover, setHover] = useState<Part | null>(null);
  const [apart, setApart] = useState(0);
  // The doctor's switches on the knee in the live visit (DoctorPanel.tsx, D-040).
  const [layers, setLayers] = useState<Layers>(KNEE_LOOK);
  // What the knee shows for the slide of the take-home that is up (kneeAction.ts), and where the slider of
  // its animation stands, 0 its start to 1 its end. Most slides have none: the knee stands still (captain, 2026-11-29).
  const [onSlide, setOnSlide] = useState<KneeAction | null>(null);
  const [slideT, setSlideT] = useState(0);
  // What stood in the knee on the slide before: a cover that is already off does not come off again.
  const stood = useRef<string[] | null>(null);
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
  // `step` is the box the slide has come to; which boxes share its slide is the deck's to say (board.ts, presentationsOf).
  // `failed` is the question the model could not answer, to be asked again from its slide (D-042).
  const [board, setBoard] = useState<{ turn: number | null; explainer: Explainer | null; waiting: string | null; step: number; failed?: { question: string; title: string } | null } | null>(null);
  // The damaged structure shown as a healthy one looks, instead of as it is: only a box of a board asks for it.
  const [healthy, setHealthy] = useState(false);
  // Where the camera was sent for the slide, and the structures the knee shows alone for it.
  const [focus, setFocus] = useState<{ parts: Picked[]; key: number; seconds: number; beside?: number; fill?: { tall: number; wide: number }; angle?: ViewAngle } | null>(null);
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
  // The overview of the deck: all its explanations as cards, the knee out of the picture meanwhile.
  const [overview, setOverview] = useState(false);
  // The summary slide the last question was asked from: an answer's slides lead back to it (detour.ts).
  const [home, setHome] = useState<Home | null>(null);
  const homing = useRef(0);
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
  // Where the part's timeline slider stands, 0 to 1 (KneeScrub.tsx).
  const [timeT, setTimeT] = useState(0);
  // Counts the walk-throughs begun: each one gets a slider of its own, which the treatment's plays at once (D-040).
  const [walkRun, setWalkRun] = useState(0);
  useEffect(() => {
    animRef.current = anim;
  }, [anim]);
  const triggerRef = useRef<Trigger | null>(null);
  // How it happened (D-032): counts the plays of the injury movement in the drag knee, and the telling it was
  // last played for.
  const [injury, setInjury] = useState(0);
  const causePlayed = useRef("");
  // The transcript whose answer last moved the visit between its two parts by voice.
  const topicHeard = useRef("");
  // The presenter's switch: off, the doctor's words still mark and are written down, but nothing moves on
  // them; the buttons and the slider do. For a demo where a wrong jump costs more than a missing one.
  const [voiceNav, setVoiceNav] = useState(true);
  const voiceNavRef = useRef(true);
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
  const [spineDemo] = useState(() => new URLSearchParams(window.location.search).get("demo") === "spine");
  const [spineReplay, setSpineReplay] = useState(0);
  const patient = spineDemo ? SPINE_PATIENT : SAMPLE_PATIENT;
  const speech = useSpeech("en-US");
  const level = useMicLevel(speech.listening);
  const { phase } = state;
  // The lumbar visit: every option the doctor named, in order, for the take-home (spine/useSpineVisit.ts).
  const spine = useSpineVisit(spineDemo, phase === "report");
  const spineNamed = spine.named;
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
    const up = choiceRef.current;
    // The lumbar visit: an option of the spine pack the doctor names starts at once, as its button would;
    // naming the one that is up again does not start it over. Only words or the button pick it (D-028).
    const spoken = spineDemo ? spineTreatmentFromText(text, up) : null;
    if (spoken && spoken.treatment !== up?.treatment) {
      spineNamed(spoken);
      pick(spoken);
      liveRef.current.startTreatment();
      return;
    }
    const heardOf = spineDemo ? null : treatmentFromText(text, up);
    const named = heardOf && treatmentToPlay(heardOf);
    if (named && (named.treatment !== up?.treatment || named.variant !== up?.variant)) {
      pick(named);
      // A graft named while the treatment is up plays that graft's steps from the start.
      if (partRef.current === "treatment" && voiceNavRef.current) liveRef.current.startTreatment();
      return;
    }
    if (!voiceNavRef.current) return;
    // A sentence that meets the next step's own words moves the walk-through on (liveAnimation.ts).
    const w = walkRef.current;
    if (w && w.part === partRef.current && animRef.current === "playing") {
      const next = matchShot(text, w.steps, w.shots, w.at);
      if (next !== null) liveRef.current.goTo(next);
    }
  }, [pick, spineDemo, spineNamed]);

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
    spine.reset();
    setPlaying(true);
    const plan = samplePlan(spineDemo ? SPINE_SCRIPT : SAMPLE_SCRIPT, SAMPLE_PACE);
    timers.current = [
      ...plan.lines.map((line) => window.setTimeout(() => say(line.text, line.at), line.afterMs)),
      window.setTimeout(() => setPlaying(false), plan.endMs),
    ];
  };
  useEffect(() => stopSample, [stopSample]);

  // The patient's scan is a static sample file: loaded once, shown on the profile as soon as it is there.
  useEffect(() => {
    const ctrl = new AbortController();
    void loadMriCase(patient.mriBase, ctrl.signal).then((c) => {
      if (!ctrl.signal.aborted) setMri(c && c.slices.length ? c : null);
    });
    return () => ctrl.abort();
  }, [patient.mriBase]);
  // A knee scan read on the home screen (web/src/live/MriSubmit.tsx, D-027) becomes this visit's MRI once the read
  // is back, and the profile opens on it (captain, 2026-11-29): the pictures and the reader's rows stand in the
  // MRI card, and what the reader flagged lights on the body.
  const [sent, setSent] = useState<SentScan | null>(null);
  useEffect(() => onConsultation((scan) => {
    if (scan.pack !== "knee") return;
    setSent(scan);
    setMri(sentMri(scan.images));
    setMriRead({ region: "left-knee", findings: flaggedFindings(scan), context: scan.context, source: "gemini" });
    dispatch({ type: "menu.take", row: "demo" });
  }), []);
  // The sample visits under the home screen's drop zone (web/src/live/MriSubmit.tsx). Which sample a page shows is
  // fixed by its address, so the other one is a new address that starts by itself (`start`). A scan sent in before
  // gives the sample's own MRI back.
  useEffect(() => onExample((which) => {
    if ((which === "spine") !== spineDemo) return window.location.assign(which === "spine" ? "/?demo=spine&start=1" : "/?start=1");
    if (sent || mri?.readerSample === "sent") {
      setSent(null);
      setMriRead(null);
      void loadMriCase(patient.mriBase).then((c) => setMri(c && c.slices.length ? c : null));
    }
    dispatch({ type: "menu.take", row: "demo" });
  }), [spineDemo, sent, mri, patient.mriBase]);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (!query.has("start")) return;
    // Taken out of the address, so a reload during the visit comes back to the home screen.
    query.delete("start");
    window.history.replaceState(null, "", `${window.location.pathname}${query.size ? `?${query}` : ""}`);
    dispatch({ type: "menu.take", row: "demo" });
  }, []);
  // The scan is read in the background as soon as it is there: no button. By the time the visit starts the
  // 3D already knows what the report names.
  useEffect(() => {
    if (!mri || spineDemo || mri.readerSample === "sent") return; // a sent-in scan was read already, by its reader
    const ctrl = new AbortController();
    void readMri(mri, patient.side, patient.region === "knee", ctrl.signal)
      .then((r) => {
        if (!ctrl.signal.aborted) setMriRead(r);
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [mri, patient.side, patient.region, spineDemo]);

  // What the doctor has said so far is read by the plain rules at once; the transcript route, when it
  // answers (a few seconds later), has the last word on the marks and adds the plain-word facts.
  // The sample visit is a whole take-home on its own (sample.ts): played to the end, stopped on the way or
  // not played at all, the take-home tells all of it, so a demo never opens on an empty page.
  const sampleOn = useMemo(() => !spineDemo && isSampleVisit(visit.bubbles), [spineDemo, visit.bubbles]);
  const sampleHandover = state.menuRow === "demo" && sampleOn && mri?.sample === true;
  const said = useMemo(() => (phase === "report" && sampleOn ? SAMPLE_BUBBLES : visit.bubbles), [phase, sampleOn, visit.bubbles]);
  const transcript = transcriptOf(said);
  // A whole-body answer of the route comes back as findings of the body pack (D-026).
  const findings = useMemo(() => findingsOf(transcript, route?.marks, route?.pack === "body" ? "body" : "knee"), [transcript, route]);
  useEffect(() => {
    if (!transcript || phase !== "live") return;
    const ctrl = new AbortController();
    const id = window.setTimeout(() => {
      void routeFindings(visitId, transcript, patient.regionId, ctrl.signal).then((r) => {
        if (!r || ctrl.signal.aborted) return;
        setRoute({ ...r, heard: transcript });
        setVisit((v) => ({ ...v, facts: r.facts }));
      });
    }, 600);
    return () => {
      window.clearTimeout(id);
      ctrl.abort();
    };
  }, [transcript, phase, visitId, patient.regionId]);
  // The report's first message is the server's summary of the visit, asked for when the report opens.
  const segments = useMemo(() => segmentsOf(said), [said]);
  const { summary } = useSummary(phase === "report", { visitId, transcript, region: patient.regionId, segments });
  useEffect(() => {
    const on = () => setWidth(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  // The lumbar visit lights the discs the doctor names: the transcript route's marks laid over the scan's,
  // the scan's alone while the route has none (spine/voice.ts).
  const spineSeen = useMemo(() => spineFindingsWith(heardSpineFindings(route?.marks)), [route]);
  const shownVisit = useMemo<Visit>(() => ({ ...visit, bubbles: said, findings: spineDemo ? spineSeen : mergeFindings(mriRead?.findings ?? [], findings) }), [visit, said, mriRead, findings, spineDemo, spineSeen]);


  // From the profile on, the case's region matters: the body turns into an x-ray around the knee. The live
  // visit also flies the camera in at once; what the doctor names is then marked inside the knee.
  // The transcript route may answer for the whole body instead of the case's region, when the doctor's words
  // point somewhere else (D-026): its marks are then on the body pack and there is no region to open.
  const elsewhere = useMemo<Finding[]>(() => (phase === "live" || phase === "open" || phase === "report" ? findings.filter((f) => f.pack === "body") : []), [findings, phase]);
  const onBody = spineDemo ? phase !== "menu" : elsewhere.length > 0;
  // Only the menu shows the whole solid person. From the profile on the region is what matters: the body is
  // a see-through x-ray round it and the detailed pack stands solid in its place.
  const region = phase === "menu" || onBody ? null : regionFor(patient.side, patient.region);
  // Never the whole body in the take-home: it is in on the knee from the first moment.
  const zoomed = !!region && regionOpen(phase, false) && (phase !== "live" || kneeOpen || findings.some((f) => f.pack === "knee"));
  // The 3D starts from what the MRI report names; from the live visit on, what the doctor says is added to
  // it and has the last word on a structure both name. Marks elsewhere on the body stand alone.
  const onProfile = phase === "profile";
  // The spine's profile shows its scan's findings before anyone speaks, as the knee's shows its MRI's.
  const shownFindings = useMemo(() => (phase === "menu" ? [] : spineDemo ? (onProfile ? spineFindings : spineSeen) : onProfile ? (mriRead?.findings ?? []) : onBody ? elsewhere : mergeFindings(mriRead?.findings ?? [], findings)), [phase, spineDemo, onProfile, onBody, elsewhere, mriRead, findings, spineSeen]);
  // The step that is up, and what the stage's knee shows for it: keep placed hardware on drag shots too (D-040).
  const shot = walk && walk.part === part && phase === "live" && !!region && !onBody ? walk.shots[walk.at] ?? null : null;
  const picture = useMemo(() => (walk && shot ? pictureOf(walk.steps, shot.index) : null), [walk, shot]);
  // The problem to show, from what the visit calls damaged (the transcript route's marks and the MRI).
  const damagedIds = useMemo(() => shownFindings.filter((f) => f.pack === (spineDemo ? "body" : "knee") && f.kind === "damaged").map((f) => f.id), [shownFindings, spineDemo]);
  const problem = useMemo(() => problemAnimation(damagedIds), [damagedIds]);
  // What this visit explains, from the library (D-037): the patient's region, their findings and the doctor's words.
  const entry = useMemo(() => entryFor({ region: patient.region, said: transcript, findings: damagedIds }), [patient.region, transcript, damagedIds]);
  // The treatment in the take-home's deck (captain, 2026-11-28). The steps are the treatment script's own
  // (GET /api/treatments, D-029), a slide each; the deck takes the first, which says why, and the ones that
  // put something into the knee: the tunnels, the graft, the screw and the button. Nothing is written here.
  // It is the treatment the doctor chose in the visit; only the sample visit, whose doctor shows the
  // reconstruction (sample.ts), has one without a choice. A real visit that named none gets no such slides.
  const told = spineDemo ? null : choice ?? (sampleOn ? DEMO_TREATMENT : null);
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
  const chapters = useMemo(() => (script ? chaptersOfTreatment(script, `treatment-${script.id}`) : []), [script]);
  // What the knee shows for a treatment slide: everything the script has drawn and taken away up to that step.
  const chapterUp = phase === "report" && board && board.turn !== null && board.turn < 0 ? chapters[-board.turn - 1] ?? null : null;
  const stepUp = chapterUp ? chapterUp.at[Math.min(board!.step, chapterUp.at.length - 1)] : null;
  const reportPicture = useMemo(() => (script && stepUp !== null ? pictureOf(script.steps, stepUp) : null), [script, stepUp]);
  const shownPicture = picture ?? reportPicture;
  // What the knee shows for the slide that is up (kneeAction.ts); nothing of it while an answer is on its way.
  const kneeAct = phase === "report" && board?.explainer && !spineDemo ? onSlide : null;
  // What a treatment step is about is lit in the colour of a part worth pointing at; the doctor's own mark on it stays.
  // The part the doctor clicked is red, like a damaged one: it is what the talk is about.
  // In the take-home what the slide is about is lit too (kneeAction.ts); a damaged structure keeps its red.
  const marks = useMemo(() => ({ ...Object.fromEntries((kneeAct?.lit ?? []).map((id) => [id, "important"] as [string, MarkKind])), ...Object.fromEntries((shownPicture?.lit ?? []).map((id) => [id, "important"] as [string, MarkKind])), ...Object.fromEntries(shownFindings.filter((f) => f.pack === "knee").map((f) => [f.id, f.kind] as [string, MarkKind])), ...(phase === "live" && current ? { [current]: "damaged" as MarkKind } : {}) }), [shownFindings, shownPicture, phase, current, kneeAct]);
  const spineLiveStep = spineDemo && phase === "live" && walk ? walk.steps[walk.shots[walk.at].index] : null;
  const spineReportMotion = spineDemo && phase === "report" && !overview && board
    ? spineSheetMotion(board.explainer?.key, board.step, spine.sheets) : null;
  const spineMotion = spineMotionFor(spineLiveStep) ?? spineReportMotion;
  const spineSpot = spineDemo && phase === "report" ? board?.explainer?.steps[board.step]?.partIds : spineLiveStep?.partIds;
  const bodyFindings = spineDemo ? shownFindings.filter((f) => !spineSpot?.length || spineSpot.includes(f.id)) : elsewhere;
  const bodyMarks = Object.fromEntries(bodyFindings.map((f) => [
    f.id, f.id === herniatedDisc && spineMotion ? "important" : f.kind,
  ] as const));
  // The live visit names nothing on the knee: the parts speak through colour, highlight and the camera, and
  // the doctor's words stand in the subtitle line (captain, 2026-11-29). Elsewhere a mark carries its name only.
  const labelled = phase === "live" && !spineDemo ? [] : spineDemo ? bodyFindings : shownFindings;
  // A label stands beside each mark. The take-home's knee carries none, no name and no dot: the slide beside
  // it says what it shows (captain, 2026-11-29). The spine's take-home keeps its marks' names.
  const anchors: Anchor[] = spineMotion || (phase === "report" && !spineDemo) ? []
    : zoomed || onBody
    ? labelled.slice(-MAX_LABELS).map((f) => ({
        key: f.id, pack: f.pack, id: f.id,
        content: (
          <div className={styles.markerLabel} data-kind={f.kind}>
            <strong>{f.label}</strong>
            <i className={styles.leader} aria-hidden="true" />
          </div>
        ),
      }))
    : [];
  // The route says which structures to keep around the marks; they stay even when their group is hidden.
  const keep = onProfile ? mriRead?.context : route?.pack === "body" ? undefined : route?.context;
  // The camera frames what was marked last, unless the user has asked to look at something else.
  const lastMarked = shownFindings.length ? shownFindings[shownFindings.length - 1].id : null;
  // While a treatment plays the camera follows its steps, not the last mark.
  // Between the animations the knee follows the talk again (captain, 2026-11-28).
  const autoLook: Picked | null = zoomed && lastMarked && !onBody && (!picture || anim !== "playing") ? { pack: "knee", id: lastMarked } : null;

  // Each step turns the camera to what it is about from its best side, or plays its movement, which frames
  // the knee itself. The knee stays inside the translucent person on every step, including drag shots (D-040).
  // The ACL's job is the shin's own healthy pull, not the leg bend its step's `flex` would play: its sentence
  // is about the shin bone sliding forward ("acl-job", server/treatments/knee.json).
  const lookKey = picture ? picture.look.join(" ") : null, stepMotion = shot?.pull ? null : picture?.motion ?? null;
  const stepAngle = walk && shot ? (shot.view === "drag" ? "outer" : angleFor(walk.steps[shot.index])) : undefined;
  const jointAt = region?.focus;
  const shotView = shot?.view ?? null;
  const shotInjury = !!shot?.injury;
  // An operation's step is framed on what it works on, not on the two bones: they would leave it small (liveAnimation.ts).
  const stepFrame = walk && shot && shot.view === "stage" && part === "treatment" ? surgeryFrameFor(walk.steps[shot.index]) : null;
  const problemStage = part === "problem" && shotView === "stage", shotPull = !!shot?.pull;
  useEffect(() => {
    if (lookKey === null) return;
    if (shotView === "drag") {
      // The injury is seen from the front, where buckling inward is seen as what it is, played or held by the
      // slider, at the same distance as the steps round it (D-032, D-040). This is its only flight: with the
      // problem's step named, StageScene.playInjury flies nowhere itself, so a camera the doctor turned is not
      // pulled back when the slider takes a played injury over. The shin's pull and the pivot shift
      // are watched from the outer side, where a slide forward is seen.
      // The knee held by its graft is watched close in, on the graft that holds it; the torn knee's movements with
      // room for the whole shin to go.
      if (!(part === "treatment" && bodyRef.current?.setSurgeryView("hardware", "outer"))) bodyRef.current?.setCameraView(["femur", "tibia"], shotInjury ? "front" : "outer");
      return;
    }
    if (problemStage) {
      // Close on the knee, not the whole leg: Vitor's instruction of 2026-11-29, against D-040's thigh and shin
      // in view (Q-023). The ACL's place from the front, its job from the outer side the torn pull is seen from
      // after it, so the two pulls compare.
      bodyRef.current?.setCameraView(shotPull ? ["femur", "tibia"] : [ACL, "femur", "tibia"], shotPull ? "outer" : "front");
      return;
    }
    const ids = lookKey ? lookKey.split(" ") : [];
    if (stepFrame && stepAngle && bodyRef.current?.setSurgeryView(stepFrame, stepAngle)) return;
    if (stepMotion) {
      // During treatment autoplay/scrubbing, graft-heals drives knee-bend continuously via liveScrub without
      // a 6.8 s timer that would get chopped at SHOT_SECONDS; just frame the leg cleanly once, from the
      // outer side, where a bend is seen as a bend.
      if (stepMotion !== "meniscus-load" && jointAt) {
        if (part === "treatment") {
          if (!bodyRef.current?.setSurgeryView("joint", "outer")) bodyRef.current?.setCameraView(["femur", "tibia"], "outer");
          return;
        }
        const view = legView(jointAt);
        bodyRef.current?.flyTo(view.at, view.look, LEG_FLIGHT);
        bodyRef.current?.playMotion(stepMotion);
        const back = window.setTimeout(() => bodyRef.current?.setCameraView(ids, stepAngle), (LEG_FLIGHT + motionSeconds(stepMotion) + 0.3) * 1000);
        return () => window.clearTimeout(back);
      }
      bodyRef.current?.playMotion(stepMotion);
    } else bodyRef.current?.setCameraView(ids, stepAngle);
  }, [lookKey, stepMotion, stepAngle, stepFrame, walk?.n, jointAt, shotView, shotInjury, part, problemStage, shotPull]);
  // What stands in front of the structure talked about lifts off while it is (liveAnimation.ts). Every shot of
  // the problem is about the ACL, also the pivot shift, whose step names only the bones, and the telling outside
  // a walk-through, which names nothing: the kneecap stays off the notch through all of them, or it covers the
  // ligament each shot is about.
  const aboutAcl = part === "problem" && !!shot;
  const lifted = useMemo(() => (phase === "live" ? liftedFor([...(picture?.look ?? []), current, aboutAcl ? ACL : null]) : phase === "report" ? kneeAct?.lifted ?? [] : []), [phase, picture, current, kneeAct, aboutAcl]);
  // Unified stage knee (D-040): drag/injury/pivot-shift/graft-stability run directly inside StageBody so the
  // translucent leg and placed surgical hardware never disappear on any step.
  const dragOn = shot?.view === "drag";
  const kneeMode: KneeMode = shot?.mode ?? (part === "problem" ? "torn" : "graft");
  const clearTimers = () => {
    animTimers.current.forEach((t) => window.clearTimeout(t));
    animTimers.current = [];
  };
  // Shows shot `i` of the walk-through. The last one is where the part ends: the buttons to go on come back,
  // and the knee stays as it is, to drag and to talk over.
  const goTo = (i: number, fromSlider = false) => {
    const w = walkRef.current;
    const next = w?.shots[i];
    if (!w || !next) return;
    // The slider moves the knee itself; a step reached another way plays its movement once.
    if (!fromSlider) setTimeT(i / w.shots.length);
    if (next.view === "drag") {
      if (next.mode === "torn" && !currentRef.current) pinTo(ACL);
      // How it happened tears the ACL itself (D-032); every other step of the drag pulls on the knee as it is.
      if (!fromSlider) {
        if (next.injury) setInjury((n) => n + 1);
        else setShowMove((n) => n + 1);
      }
    }
    // The ACL's job is a pull on the healthy shin, played once as the drag's pulls are.
    if (next.pull && !fromSlider) setShowMove((n) => n + 1);
    setScrubT(null);
    setWalk({ ...w, at: i, n: w.n + 1 });
    // A part played to its end stays ended while the slider goes back through it.
    setAnim(i >= w.shots.length - 1 || (fromSlider && animRef.current === "done") ? "done" : "playing");
  };
  const begin = (part: LivePart, steps: Step[], shots: Shot[]) => {
    if (shots.length === 0) return setAnim("done");
    walkRef.current = { part, steps, shots, at: 0, n: 0 };
    setWalkRun((n) => n + 1);
    goTo(0);
  };
  // The problem: Vitor's chapters step by step, what the ACL does in the stage's knee, then the injury and
  // the knee giving way in the torn drag with the ACL lit; or the stage's movement of the damaged structure
  // when the visit is about something else.
  const run = useRef(0);
  // The part pressed while the visit was not yet known to be about anything, which had nothing to walk through.
  const unopened = useRef<LivePart | null>(null);
  const playProblem = () => {
    clearTimers();
    setKneeOpen(true);
    setAnim("playing");
    setWalk(null);
    const mine = ++run.current;
    unopened.current = !entry && problem.kind !== "motion" ? "problem" : null;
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
  // Someone told how it happened (D-032). In the ACL entry's walk-through that is the talk reaching its step,
  // however far ahead it is: the walk goes there, as the doctor's words or 'Next step' would take it, and the
  // step plays the injury; a walk already there or past it is left alone. With no walk-through going, the
  // injury plays alone in the drag knee, which then stays up, as the last step of a walk-through does.
  const canInjure = phase === "live" && !!region && !onBody && part === "problem" && entry?.id === "acl-tear";
  const toldRef = useRef(() => {});
  useEffect(() => {
    toldRef.current = () => {
      if (!canInjure) return;
      const w = walkRef.current;
      if (anim === "playing") {
        const to = w && w.part === "problem" ? w.shots.findIndex((s) => s.injury) : -1;
        if (w && to > w.at) goTo(to);
        return;
      }
      clearTimers();
      run.current++;
      setKneeOpen(true);
      const was = anim;
      walkRef.current = { part: "problem", steps: [], shots: [{ index: 0, view: "drag", mode: "torn", injury: true }], at: 0, n: 0 };
      goTo(0);
      // The buttons stay as they were: told before the problem was shown, it is still to be shown.
      setAnim(was);
    };
  });
  // Someone told how it happened: the knee shows it, once for each telling (D-032). The route's trigger is
  // what the model heard in the whole sentence, so it goes before the plain rules' guess. Told before the
  // visit is known to be about the ACL, the telling waits for that instead of being lost.
  useEffect(() => {
    const c = route?.cause;
    // Keyed on where the sentence stands in the transcript, so the same words said again count as a new telling.
    const told = c ? `${transcript.toLowerCase().lastIndexOf(c.text.toLowerCase())}:${c.text}` : "";
    if (!c || told === causePlayed.current || phase !== "live") return;
    triggerRef.current = asTrigger(c.trigger) ?? triggerRef.current;
    if (part === "problem" && !canInjure) return;
    causePlayed.current = told;
    if (voiceNav) toldRef.current();
  });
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
    unopened.current = entry ? null : "treatment";
    if (!entry) return setAnim("done");
    void entry.treatment(choiceRef.current).then(({ choice, script }) => {
      if (mine !== run.current) return;
      // An entry whose treatment waits to be named (the spine) answers no choice and no steps until it is.
      if (choice && (choice.treatment !== choiceRef.current?.treatment || choice.variant !== choiceRef.current?.variant)) pick(choice);
      begin("treatment", script.steps, script.shots);
    });
  };
  // Back to the problem shows it again from its first step: with no button to replay a part (D-040), a
  // problem that came back already ended would have nothing left to show.
  const backToProblem = () => {
    setPart("problem");
    partRef.current = "problem";
    bodyRef.current?.setCameraView([]);
    playProblem();
  };
  // The slider over the part's steps: scrubs every knee surgery beat, shin pull, injury tear, pivot shift, and spine step 0..1.
  const onTimeline = (t: number) => {
    const w = walkRef.current;
    if (!w) return;
    const { index, within } = timelineAt(t, w.shots.length);
    if (index !== w.at) goTo(index, true);
    setTimeT(t);
    setScrubT(within);
  };
  // A part chosen by hand is not undone by the talk said before it: an answer of the route still on its way
  // for what had been said by then is taken as already followed (Vitor's lane, 2026-11-29).
  const byHand = (go: () => void) => {
    topicHeard.current = transcript;
    go();
  };
  // The words of a sentence reach these through a ref: the sentence handler is made once.
  const liveRef = useRef({ goTo, startTreatment });
  useEffect(() => {
    liveRef.current = { goTo, startTreatment };
  });
  // The visit can learn what it is about after a part's button is pressed: the scan is read in the background
  // by a model that has taken a quarter of a minute to answer, and the doctor may name the ligament later. A
  // part pressed before that showed no steps and kept none, so the operation never played; it opens again the
  // moment the library's entry is known (D-037), as the talk's own turn to a part already waits for it.
  useEffect(() => {
    if (phase !== "live") {
      unopened.current = null;
      return;
    }
    if (!entry || unopened.current !== partRef.current) return;
    if (unopened.current === "problem") playProblem();
    else startTreatment();
  });
  // The visit follows the talk between its two parts (docs/CONTRACTS.md `topic`, `treatment`): when the
  // doctor's last sentence is about the treatment, the treatment part opens as if `Next: treatment` had been
  // pressed; when it is about the problem again, the problem comes back. Once per answer of the route, so a
  // button pressed since is not undone by the same answer. The treatment opens only when the route also
  // proves a sentence that named an operation (D-028), because the reconstruction is the one treatment the
  // live visit plays. A visit not yet known to be about anything waits.
  useEffect(() => {
    if (!route?.heard || !followsTopic(route.heard, topicHeard.current)) return;
    if (phase !== "live" || spineDemo || !region || onBody || !entry) return;
    topicHeard.current = route.heard;
    if (!voiceNav) return;
    const t = route.treatment;
    if (route.topic === "problem" && partRef.current === "treatment") return backToProblem();
    if (route.topic !== "treatment" || t?.kind !== "surgery") return;
    const up = choiceRef.current;
    const named = treatmentToPlay({ treatment: "acl-reconstruction", variant: t.graft ?? up?.variant ?? null, heard: t.text });
    const changed = entry.id === "acl-tear" && (named.treatment !== up?.treatment || named.variant !== up?.variant);
    if (changed) pick(named);
    if (partRef.current === "problem" || changed) startTreatment();
  });

  // The take-home's deck: the visit's own explanation first, then every topic tapped and question asked.
  // What the model did not write, the sample visit brings itself, labelled as a sample.
  const demo = phase === "report" && sampleOn;
  const digest = useMemo(() => digestOf(summary, shownVisit, demo ? SAMPLE_VISIT : null), [summary, shownVisit, demo]);
  // Whether a model has answered for this visit yet: without one the sample's ready explanations are drawn at once.
  const modelOn = route?.source === "gemini" || summary !== null;
  const deck = useMemo<Turn[]>(() => {
    if (spineDemo) return capDeck([
      { id: VISIT_TURN, kind: "visit", explainer: spineBoard() },
      // Every option the doctor discussed, in the order they did, not only the last one named (spine/voice.ts).
      ...spineTreatmentBoards(spine.sheets).map((explainer, i) => ({ id: TREATMENT_TURN - i, kind: "treatment" as const, explainer })),
      ...turns,
    ]);
    const own = boardOfVisit(digest, `visit-${digest.source}`);
    // The deck tells the problem first (what is torn, what it does, why the knee gives way: the visit's
    // first three parts), then the treatment a step a slide, then whatever was asked.
    const all: Turn[] = [
      ...(own ? [{ id: VISIT_TURN, kind: "visit" as const, explainer: { ...own, steps: own.steps.slice(0, 3) } }] : []),
      ...chapters.map((c, i) => ({ id: TREATMENT_TURN - i, kind: "treatment" as const, explainer: c.explainer })),
      ...turns,
    ];
    return capDeck(all);
  }, [digest, turns, chapters, spineDemo, spine.sheets]);
  // The deck as presentations (captain, 2026-11-28): the visit with its treatment is one, each question
  // one of its own; each counts its own slides.
  const presentations = useMemo(() => presentationsOf(deck), [deck]);
  // The pages a presentation was checked against stand under it in the overview (captain, 2026-11-28):
  // the summary's for the visit, an answer's own for a question. A stand-in list is not a source and is not shown.
  const groups = useMemo(() => presentations.map((p) => ({
    key: p.key,
    label: p.main ? "Your visit" : `You asked: ${p.slides[0].turn.explainer.title}`,
    slides: p.slides.map((x) => ({ explainer: x.turn.explainer, from: x.from, to: x.to })),
    sources: ((p.main ? summary?.sources : p.slides[0].turn.sources) ?? []).filter((x) => !x.sample).slice(0, MAX_SOURCES),
  })), [presentations, summary]);
  const allSlides = overview && phase === "report";
  const overviewOn = useRef(false);
  overviewOn.current = allSlides;
  // The camera goes to the structures a slide is about and the knee shows them alone; with none named it
  // shows the whole knee.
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
    window.clearTimeout(moving.current);
    if (spineDemo) {
      // The spine visit has no open knee: its slide only says which structures it is about.
      setSpot(turn < 0 ? [] : [...stepParts(explainer, at)]);
      setHealthy(act.compare === "healthy");
      if (act.motion) moving.current = window.setTimeout(() => api.playMotion(act.motion!), GLIDE_SECONDS * 1000 + 200);
      return;
    }
    const chapter = turn < 0 ? chapters[-turn - 1] : undefined;
    const operation = chapter && script ? chapter.at[at] : null;
    const knee = kneeActionFor(step, operation !== null ? script!.steps[operation] : undefined, stood.current);
    setHealthy(act.compare === "healthy");
    // What stands in the knee for the slide: what it is about and the inside of the joint round it. The
    // kneecap, the other bones, the bands on the sides, the muscles and the rest are taken away, so nothing
    // lies over it (captain, 2026-11-28). What it is about comes first: it is the part the patient is looking at.
    const about = knee.named.length ? knee.named : stepParts(explainer, at);
    const stands = [...new Set([...about, ...KNEE_CORE])].filter((id) => !knee.lifted.includes(id));
    setSpot(stands);
    stood.current = stands;
    setOnSlide(knee);
    // The slide's animation starts from its beginning; with reduced motion its end is simply there.
    setSlideT(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 0);
    // One calm move of the camera to the slide's side, and then it stays (captain, 2026-11-29): it frames what
    // the slide is about with the two bones, so the picture reads as a knee.
    const frames = [...new Set([...about, "femur", "tibia"])].filter((id) => !knee.lifted.includes(id));
    setFocus({ parts: (knee.view.parts ?? frames).map((id) => ({ pack: "knee" as const, id })), key: ++serial.current, seconds: GLIDE_SECONDS, fill: KNEE_FILL, angle: knee.view.angle });
  };
  // The patient goes through the deck a slide at a time: nothing moves on by itself. Back and on go through
  // every presentation in turn; a slide gone back to is there finished, at its last box.
  const slides = presentations.flatMap((p) => p.slides);
  // The slide the box that is up is on. It is read from the deck each time, so a deck that grows while a
  // slide is up (the treatment's steps arrive after the visit's) never leaves a box behind.
  const here = board && board.turn !== null ? slides.findIndex((x) => x.turn.id === board.turn && board.step >= x.from && board.step <= x.to) : -1;
  const go = (by: number) => {
    const to = here >= 0 ? stepFrom(presentations, slides[here], by, home) : null;
    if (!to) return;
    const other = to.slide;
    tell(other.turn.id, other.turn.explainer, to.home || by > 0 ? other.from : other.to);
    // Back to the summary the camera steps out over all slides for a moment and lands on the slide it left.
    if (!to.home || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    window.clearTimeout(homing.current);
    setOverview(true);
    homing.current = window.setTimeout(() => setOverview(false), HOMING_MS);
  };
  // A slide that tells several boxes says which one it has come to (EpicDeck.tsx): the knee follows it.
  const toBox = (box: number) => {
    const on = slides[here];
    if (!on || !board?.explainer || box === board.step || box < on.from || box > on.to) return;
    tell(on.turn.id, board.explainer, box);
  };
  // What the deck shows, for the slide and its controls: the count is the presentation's own.
  const mine = presentations.find((p) => p.slides.includes(slides[here]));
  const shown: Deck = {
    explainer: board?.explainer ?? null,
    from: slides[here]?.from ?? board?.step ?? 0,
    to: slides[here]?.to ?? board?.step ?? 0,
    presentation: mine?.key ?? board?.explainer?.key ?? "",
    waitingFor: board?.waiting ?? null,
    failed: !!board?.failed,
    at: board?.explainer && mine ? { at: mine.slides.indexOf(slides[here]) + 1, total: mine.slides.length, n: here + 1, last: here === slides.length - 1 && !leadsHome(presentations, slides[here], 1, home) } : null,
  };

  // The slides are read aloud (captain, 2026-11-28): the voice says the slide's own sentences while it is
  // drawn and the knee moves, and when it has finished the presentation goes on to its next slide. Next
  // does the same at any time. A presentation that answers a question asked out loud has its own spoken
  // reply (useTakeHomeVoice.ts) and is not read a second time.
  const [muted, setMuted] = useState(false);
  // While the patient asks out loud the slides are not read: the voice would talk into the open mic and be
  // transcribed as the question (Vitor's lane, 2026-11-29).
  const [askingAloud, setAskingAloud] = useState(false);
  const replied = useRef(new Set<number>());
  const up = slides[here];
  const reads = phase === "report" && !allSlides && !muted && !askingAloud && pending === null && !!up && !replied.current.has(up.turn.id) && !spineDemo;
  const voice = useNarration(up ? narrationOf(up.turn.explainer, up.from, up.to) : null, up ? `${up.turn.explainer.key}:${up.from}` : "", reads, () => {
    window.clearTimeout(reading.current);
    reading.current = window.setTimeout(() => readOn.current(), READ_ON_MS);
  });
  const reading = useRef(0);
  const readOn = useRef(() => undefined as void);
  useEffect(() => {
    // On to the next slide of the same presentation; its last slide stays up.
    readOn.current = () => {
      const next = slides[here + 1];
      if (phase === "report" && !allSlides && pending === null && next && mine?.slides.includes(next)) go(1);
    };
  });
  // A slide that changes by any other way takes the voice's next step with it.
  const readId = up ? `${up.turn.explainer.key}:${up.from}` : "";
  useEffect(() => () => window.clearTimeout(reading.current), [readId, muted, allSlides]);

  const ask = async (question: string, title = question, voiceSignal?: AbortSignal) => {
    if (pending !== null) return "";
    setHome(homeFor(presentations, slides[here], board?.step ?? 0, home));
    const mine = session.current;
    // Every question goes to the model, which draws its answer as a new presentation with its sources (D-042).
    // A ready explanation of the sample stands in only for one of the sample's own questions, word for word,
    // and only when the model has not answered: its boxes restate what the sample doctor said.
    const ready = demo ? SAMPLE_EXPLANATIONS.find((e) => e.question === question.trim()) ?? null : null;
    const drawReady = (from: NonNullable<typeof ready>) => {
      const id = ++serial.current;
      const turn: Turn = { id, kind: "asked", explainer: capBoard(boardOfSample({ ...from, question: title }, `turn-${id}`)) };
      setVisit((v) => ({ ...v, asked: [...v.asked, { question: title, head: from.headline, body: from.steps.map((x) => x.text).join(" "), askDoctor: false, sample: true, lookAt: turn.explainer.partIds, board: null, sources: [] }] }));
      setTurns((all) => [...all, turn]);
      setPending(null);
      tell(turn.id, turn.explainer, 0);
    };
    // Only which structures the question names, for the camera while the answer is on its way; none of its words.
    const named = sampleAnswer(question, shownVisit).lookAt;
    const lookingAt = kneeAct?.named[0] ?? null;
    window.clearTimeout(moving.current);
    setPending(title);
    setBoard({ turn: null, explainer: null, waiting: title, step: 0, failed: null });
    setHealthy(false);
    // While the answer is on its way the knee already shows what the question is about.
    const waitingOn = [...new Set([...named, "femur", "tibia"])];
    setSpot(spineDemo ? [...named] : [...new Set([...named, ...KNEE_CORE])]);
    stood.current = [...new Set([...named, ...KNEE_CORE])];
    if (!spineDemo) setFocus({ parts: waitingOn.map((id) => ({ pack: "knee" as const, id })), key: ++serial.current, seconds: GLIDE_SECONDS, fill: KNEE_FILL });
    // A model that fails or is slow is asked once more before the slide says it could not answer (D-042).
    let live = await answerFor(visitId, question, lookingAt, voiceSignal);
    if (!live && session.current === mine && !voiceSignal?.aborted) {
      // Asked before the visit's summary came back, the server may not have been told the visit yet: told first.
      if (!modelOn && transcript) await routeFindings(visitId, transcript, patient.regionId, voiceSignal);
      live = await answerFor(visitId, question, lookingAt, voiceSignal);
    }
    if (session.current !== mine) return "";
    if (voiceSignal?.aborted) {
      setPending(null);
      setBoard(board);
      return "";
    }
    if (!live) {
      if (ready) {
        drawReady(ready);
        return "";
      }
      setPending(null);
      setBoard({ turn: null, explainer: null, waiting: title, step: 0, failed: { question, title } });
      return "";
    }
    setPending(null);
    const lookAt = [...new Set([...(KNEE_IDS.has(live.partId) ? [live.partId] : []), ...named])];
    const asked: Asked = { head: live.head, body: live.body, askDoctor: live.askDoctor, sample: false, board: live.board, sources: live.sources, question: title, lookAt };
    const id = ++serial.current;
    const turn: Turn = { id, kind: "asked", explainer: capBoard(boardOfAnswer(asked, `turn-${id}`)), sources: asked.sources };
    setVisit((v) => ({ ...v, asked: [...v.asked, asked] }));
    setTurns((all) => [...all, turn]);
    if (voiceSignal && live.speech) replied.current.add(id);
    tell(turn.id, turn.explainer, 0);
    return live.speech ?? "";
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
    start.current = (t) => tell(t.id, t.explainer, 0);
  });
  // The slide that is up asks the model for the questions it raises; until they come, and when they do not,
  // the templates below stand (captain, 2026-11-29).
  const suggestions = useRef(suggestionCache());
  const [suggested, setSuggested] = useState<{ id: string; questions: string[] } | null>(null);
  const slideExplainer = board?.explainer;
  const slideId = slideExplainer ? `${slideExplainer.key}#${board.step}` : null;
  useEffect(() => {
    if (!slideExplainer || !slideId || phase !== "report" || (demo && !modelOn)) return;
    const slide: SlideText = { headline: slideExplainer.headline, steps: slideExplainer.steps.map((x) => x.text) };
    let live = true;
    void suggestions.current.get(slideId, visitId, slide, shownVisit.asked.map((a) => a.question)).then((questions) => {
      if (live && questions) setSuggested({ id: slideId, questions });
    });
    return () => { live = false; };
  }, [slideId, slideExplainer, phase, demo, modelOn, visitId, shownVisit.asked]);
  // What the ask box offers: about the slide that is up when there is one, else the questions the visit suggests.
  const offers = useMemo(() => {
    if (slideId && suggested?.id === slideId && !(demo && !modelOn)) return suggested.questions.map((q) => ({ label: q, question: q, ai: true }));
    const sentence = board?.explainer?.steps[board.step]?.text;
    const part = partOf("knee", kneeAct?.named[0] ?? "")?.label;
    const about = [
      ...(sentence ? [{ label: "Explain this step more simply", question: `Explain this more simply: ${sentence}`.slice(0, 500) }] : []),
      ...(part ? [{ label: "What is this part?", question: whatIs(part) }] : []),
    ];
    const rest = suggestionsFor(shownVisit).filter((q) => !about.some((o) => o.question === q)).map((q) => ({ label: q, question: q }));
    // Without a model only the sample's own questions are sure of an answer: those are what is offered.
    if (demo && !modelOn) return SAMPLE_QUESTIONS.filter((q) => !shownVisit.asked.some((a) => a.question === q)).slice(0, 3).map((q) => ({ label: q, question: q }));
    return [...about, ...rest].slice(0, 3);
  }, [board, kneeAct, shownVisit, demo, modelOn, slideId, suggested]);

  const leave = () => {
    speech.stop();
    window.clearTimeout(homing.current);
    setHome(null);
    stopSample();
    setApart(0);
    setOnSlide(null);
    setSlideT(0);
    stood.current = null;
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
    setLayers(KNEE_LOOK);
    setApart(0);
    triggerRef.current = null;
    setAnim("idle");
  };
  const close = () => {
    leave();
    setAddress(null);
    setFromAddress(null);
    setVisitId(`stage-${crypto.randomUUID()}`);
    setSaveKey(crypto.randomUUID());
    writeToken.current = null;
    handover.current = null;
    setVisit(EMPTY_VISIT);
    setTurns([]);
    causePlayed.current = "";
    topicHeard.current = "";
    setRoute(null);
    pick(null);
    spine.reset();
    setHiddenGroups(SYSTEM_LOOK.hidden);
    clockRef.current = 0;
    setReturned(true);
    dispatch({ type: "close" });
  };
  // The patient's address stands in the address bar while the take-home is open, so it can be opened again elsewhere.
  const setAddress = useCallback((id: string | null) => window.history.replaceState(window.history.state, "", addressWith(window.location.href, id)), []);
  const finish = () => {
    handover.current = { visit, route, choice: choiceRef.current, ...(spineDemo ? { choices: [...spine.choices] } : {}), turns, mriRead, trigger: triggerRef.current };
    // With the fixed code the take-home is kept on the server as soon as the visit is finished, so the
    // patient's own device opens it with that code; with two factors the doctor's side saves it (VerifiedOpenPhase.tsx).
    if (!twoFactor) saving.current = save({ sample: true });
    step("next");
  };
  // The fixed-code save of the visit, still on its way when the code is typed on this same screen.
  const saving = useRef<Promise<unknown> | null>(null);
  // The code typed on this screen opens the visit on the server too: once it is saved there it answers only a
  // browser that passed the code, so without this every model call of the take-home was refused (D-042).
  const openHere = async () => {
    await saving.current?.catch(() => undefined);
    await startTakeHome(visitId, SAMPLE_VISIT_CODE);
    setAddress(visitId);
    step("next");
  };
  const prepareTakeHome = async (phone: string) => {
    if (!handover.current) return { error: "Finish the visit before sharing it." };
    return save(sampleHandover ? { sample: true } : { phone });
  };
  const openFromAddress = useCallback(async (signal?: AbortSignal): Promise<string | null> => {
    const opened = await openTakeHome<Turn>(visitId, signal);
    if (signal?.aborted) return null;
    if ("error" in opened) return opened.error;
    const t = opened.takeHome;
    setVisit(t.visit);
    setRoute(t.route);
    pick(t.choice);
    if (spineDemo) spine.restore(t.choices, t.choice);
    setTurns(t.turns);
    setMriRead(t.mriRead);
    triggerRef.current = t.trigger;
    setFromAddress(visitId);
    setAddress(visitId);
    dispatch({ type: "next" });
    return null;
  }, [pick, setAddress, visitId]);
  // The fixed code typed on the patient's own device: the server checks it and then hands the take-home back.
  const openWithCode = async (typed: string): Promise<string | null> => {
    const started = await startTakeHome(visitId, typed);
    if ("error" in started) return started.error;
    if (!("opened" in started)) return "The visit did not open. Ask your doctor for the visit again.";
    return openFromAddress();
  };
  const step = (type: "next" | "prev") => {
    leave();
    if (type === "prev") setAddress(null);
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
    // The lumbar visit listens too, so the doctor's own words drive it as they drive the knee's; its
    // recorded visit plays only when the microphone does not answer, as the knee's does (noMic below).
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
  // The knee keeps the scene's own look in the live visit (captain, 2026-11-29, "like before"): what was named
  // solid, the bones pale glass round it, the rest a faint trace. The panel's switches take structures out.
  const switchedOff = useMemo(() => {
    if (phase !== "live" || !zoomed || onBody) return [];
    const shown = new Set(kneeShown(layers, ATLAS.knee));
    return JOINT.filter((id) => !shown.has(id));
  }, [phase, zoomed, onBody, layers]);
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
      if (e.key === "Escape") {
        window.clearTimeout(homing.current);
        setOverview((open) => !open);
      }
      // Over all slides the arrows move the canvas (EpicDeck.tsx, DeckOverview), not the deck.
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && !overviewOn.current) turnPage.current(e.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDeck]);
  // In the take-home the joint stands clear, no muscle over it, inside the see-through person: zoomed out,
  // the whole body is there with the knee in it, as in the live visit (captain, 2026-11-28). The knee keeps
  // its one look (D-040), and a slide takes out of it what would lie over what it explains: only what the
  // slide is about and the inside of the joint round it stand (`spot`; captain, 2026-11-28, after D-040:
  // "hide/remove the blocking parts so only the slide's structure and its neighbours remain"). A hand on
  // the knee brings the whole joint back. A treatment step shows it less what the operation has taken away.
  const inReport = phase === "report" && zoomed;
  const alone = inReport ? spot.join("|") : "";
  const taken = reportPicture?.gone.join("|") ?? "";
  // What the slide names stands with the joint even when it is no part of it: the tendons a graft is taken from.
  const also = kneeAct?.named.join("|") ?? "";
  // The take-home keeps the live visit's glass look (captain, 2026-11-29): what the slide is about is marked
  // and solid, the bones pale glass round it; what lies outside the slide's spot is taken out, not isolated away.
  const reportOff = useMemo(() => {
    if (!inReport || !alone) return [];
    const stays = new Set([...alone.split("|"), ...also.split("|")]);
    return JOINT.filter((id) => !stays.has(id) && !taken.split("|").includes(id));
  }, [inReport, alone, also, taken]);
  // The slide's animation, when it has one and its slider is on the screen to run it. Without the slider the
  // knee shows the slide's end: what an operation puts in grows in by itself, a cover is simply off.
  const animated = onDeck && !allSlides && zoomed && width > NARROW ? kneeAct?.animation ?? null : null;
  const covers = animated?.kind === "uncovers" ? animated.ids : NONE;
  const scrub = useMemo<Scrub | null>(() => {
    if (!animated) return null;
    if (animated.kind === "slides") return { kind: "motion", motion: animated.motion, t: slideT };
    return animated.kind === "goes-in" ? { kind: "implants", ids: animated.ids, t: slideT } : { kind: "uncover", ids: animated.ids, t: slideT };
  }, [animated, slideT]);
  // The damaged structure as a healthy one looks, for as long as a slide asks for it and the knee is open.
  useEffect(() => {
    if (!damagedId || phase !== "report") return;
    const body = bodyRef.current;
    body?.setCompare(damagedId, healthy ? "healthy" : null);
    return () => body?.setCompare(damagedId, null);
  }, [damagedId, healthy, phase]);

  const lumbar = useMemo<LumbarPlayback | null>(() => {
    if (!spineMotion) return null;
    return {
      motion: spineMotion,
      key: phase === "report" ? `report:${board?.turn}:${board?.step}:${spineReplay}` : `live:${run.current}:${walk?.n}`,
      progress: phase === "live" ? scrubT : null,
    };
  }, [spineMotion, phase, board?.turn, board?.step, spineReplay, walk, scrubT]);

  const liveStep = phase === "live" && walk && shot ? walk.steps[shot.index] ?? null : null;
  // The last shot, the knee held by its graft, is the operation's last step as it ended: the shapes stay as
  // that step left them. Without a step there they would be asked for anew and be drilled and pulled in again.
  const surgeryStep = !spineDemo
    ? phase === "live" && part === "treatment" && liveStep
      ? kneeSurgeryStepOf(liveStep.id)
      : phase === "report" && script && stepUp !== null
      ? kneeSurgeryStepOf(script.steps[stepUp]?.id ?? "")
      : null
    : null;
  const surgeryVariant: GraftVariant = (choice?.variant ?? told?.variant ?? "hamstring") === "patellar-tendon" ? "patellar-tendon" : "hamstring";
  const kneeSurgery = useMemo<KneeSurgeryPlayback | null>(() => {
    if (!surgeryStep) return null;
    return {
      step: surgeryStep,
      variant: surgeryVariant,
      progress: phase === "live" ? (dragOn ? 1 : scrubT) : animated ? slideT : null,
      key: phase === "report" ? `report:${board?.turn}:${board?.step}` : `live:${run.current}:${walk?.n}`,
    };
  }, [surgeryStep, surgeryVariant, phase, dragOn, scrubT, animated, slideT, board?.turn, board?.step, walk?.n]);

  // Scrub knee-bend cleanly across 0..1 during live graft-heals so it never truncates mid-bend.
  const effectiveScrub = useMemo<Scrub | null>(() => {
    if (phase === "live" && !spineDemo && shot?.view === "stage" && stepMotion === "knee-bend" && scrubT !== null) {
      return { kind: "motion", motion: "knee-bend", t: Math.sin(Math.PI * scrubT) ** 2 };
    }
    return scrub;
  }, [phase, spineDemo, shot?.view, stepMotion, scrubT, scrub]);

  // The problem's steps in the stage's knee keep its shin up and healthy, so one rig holds the ligament from its
  // place to its tear and nothing pops when the injury starts (D-040).
  // The operation's first steps work on the knee as the injury left it: the stage's shin stands there too, at
  // rest, wearing the torn ligament of the problem part, and the shaver takes its ends away (stageScene.ts).
  const tornStage = part === "treatment" && shot?.view === "stage" && stillTorn(liveStep ?? undefined);
  const shinOn = dragOn || problemStage || tornStage;
  const shinMode = phase === "live" && shinOn ? (tornStage ? "torn" : kneeMode) : null;
  const shinScrub = useMemo<ShinScrub | null>(() => {
    if (phase !== "live" || !shinOn || scrubT === null || !shot) return null;
    if (shot.injury) return { kind: "injury", t: scrubT, trigger: triggerRef.current };
    if (shot.pivotShift) return { kind: "pivot-shift", t: scrubT };
    // The ACL's place holds the knee at rest, so a pull scrubbed just before it does not stay on.
    return { kind: "pose", pose: scrubPose(kneeMode, shot.view === "stage" && !shot.pull ? 0 : scrubT) };
  }, [phase, shinOn, scrubT, shot, kneeMode]);
  const shinTrigger = useMemo<ShinTrigger | null>(() => {
    if (phase !== "live" || !(dragOn || shot?.pull) || scrubT !== null || !shot) return null;
    if (shot.injury) return injury > 0 ? { kind: "injury", n: injury, trigger: triggerRef.current } : null;
    if (shot.pivotShift) return showMove > 0 ? { kind: "pivot-shift", n: showMove } : null;
    return showMove > 0 ? { kind: "show", n: showMove } : null;
  }, [phase, dragOn, scrubT, shot, injury, showMove]);
  // The knee problem visuals over the stage's own knee (D-028, D-032), for the problem part on the open knee
  // only. They go by the shot, never by `liveStep`: the telling outside a walk-through has a shot and no step.
  const problemKnee = phase === "live" && !spineDemo && part === "problem" && region?.pack === "knee" && zoomed && !onBody;
  // With no walk-through the stage plays its own movement of what is damaged (playProblem), up while it plays.
  const problemMotion = problemKnee && !walk && !entry && problem.kind === "motion" && anim === "playing" ? problem.motion : null;
  const kneeProblem = useMemo<KneeProblemPlayback | null>(() => {
    const kind = problemKnee ? problemVisualFor(shot, problemMotion) : null;
    if (!kind) return null;
    return { kind, progress: shot ? scrubT : null, ...(kind === "injury" ? { trigger: triggerRef.current } : {}), key: `live-problem:${run.current}:${shot ? walk?.n : "motion"}` };
  }, [problemKnee, shot, problemMotion, scrubT, walk?.n]);

  const activeLiveStep = spineDemo ? spineLiveStep : liveStep;
  const activeLiveClaim = activeLiveStep?.claims[0];

  return (
    <main className={styles.stage} data-phase={phase} data-part={phase === "live" ? part : undefined} data-overview={allSlides || undefined} style={kneeAt} {...holdFrame} {...letLook}>
      <div className={styles.field} aria-hidden="true">
        <span className={styles.blobLight} />
        <span className={styles.blobDeep} />
        <span className={styles.blobTop} />
        <HomeLight on={phase === "menu"} />
      </div>
      <StageBody
        ref={bodyRef}
        lumbar={lumbar}
        kneeSurgery={kneeSurgery}
        shinMode={shinMode}
        shinScrub={shinScrub}
        shinTrigger={shinTrigger}
        kneeProblem={kneeProblem}
        className={styles.body}
        away={false}
        formed
        region={region}
        zoomed={zoomed}
        marks={marks}
        bodyMarks={onBody ? bodyMarks : undefined}
        bodyContext={spineDemo ? lumbarContext : onBody && route?.pack === "body" ? route.context : undefined}
        hiddenGroups={zoomed && (phase === "live" || phase === "report") ? [...hiddenGroups, ...KNEE_SOFT, ...(phase === "live" ? bodyHidden(layers) : [])] : hiddenGroups}
        keep={keep}
        look={autoLook}
        focus={phase === "report" ? focus : null}
        only={null}
        atHome={phase === "menu"}
        shift={phase === "report" && width > NARROW ? reportShift(width) : 0}
        // Pulled apart by the doctor in the visit only: no slide of the take-home takes the knee apart (captain, 2026-11-29).
        apart={phase === "live" && zoomed ? apart : 0}
        apartHow={onDeck || phase === "live" ? "joint" : "sheet"}
        // What a slide's slider is taking off stays in the scene's hands until it is off (stageScene.ts, setScrub).
        treatment={shownPicture || (hides && (hiddenParts.length || lifted.length)) || switchedOff.length || reportOff.length ? { implants: shownPicture?.implants ?? [], gone: [...(shownPicture?.gone ?? []), ...(hides ? [...hiddenParts, ...lifted] : []), ...switchedOff, ...reportOff].filter((id) => !covers.includes(id)) } : null}
        scrub={effectiveScrub}
        // The take-home's knee is glass on every slide and holds still where the slide does (captain, 2026-11-29).
        calm={onDeck && !spineDemo}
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
      {/* The voice band is not part of the live phase's panels, so it stays put while they change. */}
      <AnimatePresence>
        {phase === "live" && (
          <motion.div key="voice" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>
            {/* Without a microphone the recorded visit takes over at once, so its failure is not shown. */}
            {/* The voice line is there only while the microphone hears and the panel's mic is on (captain, 2026-11-29) */}
            <VoiceBand bubbles={shownVisit.bubbles} error={playing || noMic ? "" : speech.error} level={level} listening={speech.listening && voiceNav}
              explanation={activeLiveStep && activeLiveClaim ? { id: activeLiveStep.id, text: activeLiveStep.text } : undefined} />
          </motion.div>
        )}
      </AnimatePresence>
      <StageApiContext value={api}>
      <AnimatePresence mode="wait">
        {phase === "menu" && (
          <VisitMenu key="menu" quick={returned} />
        )}
        {phase === "profile" && (
          <ProfilePhase
            key="profile"
            patient={patient}
            mri={mri}
            card={sent ? { rows: readRows(sent) } : mriRead ? { rows: reportRows(mriRead) } : undefined}
            onProblem={setNudge}
            onPrev={() => step("prev")}
            onNext={() => step("next")}
          />
        )}
        {phase === "live" && (
          <LivePhase
            key="live"
            patient={patient}
            visit={onBody && !spineDemo ? { ...shownVisit, findings: elsewhere } : shownVisit}
            part={part}
            anim={anim}
            onShowProblem={playProblem}
            // The spine's button names the operation itself: the one way besides the doctor's words to pick it (D-028).
            onTreatment={spineDemo ? () => { spine.named(MICRODISCECTOMY); pick(MICRODISCECTOMY); startTreatment(); } : () => byHand(startTreatment)}
            treatmentLabel={spineDemo ? "Explore microdiscectomy" : undefined}
            scrub={walk && walk.part === part ? { t: timeT, onT: onTimeline, seconds: walk.shots.length * SHOT_SECONDS, run: walkRun, autoPlay: part === "treatment", readout: true } : undefined}
            onProblem={() => byHand(backToProblem)}
            onFinish={finish}
            voice={{ on: voiceNav, onToggle: () => { voiceNavRef.current = !voiceNav; setVoiceNav(!voiceNav); } }}
            panel={zoomed && !onBody ? {
              layers,
              // A switch also brings back what was taken away with a click: the panel has no `Show all` (captain, 2026-11-29).
              onLayer: (layer, on) => {
                setLayers((l) => ({ ...l, [layer]: on }));
                setHiddenParts([]);
              },
              apart,
              onApart: setApart,
            } : undefined}
          />
        )}
        {phase === "open" && !twoFactor && (
          <OpenPhase
            key="open"
            patient={patient}
            code={SAMPLE_VISIT_CODE}
            sample
            patientFirst={!!fromAddress}
            check={fromAddress ? openWithCode : undefined}
            onPrev={fromAddress ? close : () => step("prev")}
            onOpen={() => void openHere()}
          />
        )}
        {phase === "open" && twoFactor && (
          <VerifiedOpenPhase
            key="open-verified"
            patient={patient}
            visitId={visitId}
            sample={sampleHandover}
            patientFirst={!!fromAddress}
            onLoad={openFromAddress}
            onSave={prepareTakeHome}
            onBack={(saved) => fromAddress || saved ? close() : step("prev")}
            onSamplePreview={() => step("next")}
          />
        )}
        {phase === "report" && (
          <ReportPhase
            key="report"
            patient={patient}
            deck={shown}
            groups={groups}
            current={mine ? { group: mine.key, slide: mine.slides.indexOf(slides[here]) } : null}
            overview={allSlides}
            onOverview={(open) => {
              window.clearTimeout(homing.current);
              setOverview(open);
            }}
            voice={voice.silent || spineDemo ? null : { speaking: voice.speaking, muted, onMute: setMuted }}
            busy={pending !== null}
            offers={offers}
            draft={draft}
            sketches={!spineDemo}
            onDraft={setDraft}
            onAsk={(question, title) => { void ask(question, title); }}
            onRetry={() => { if (board?.failed) void ask(board.failed.question, board.failed.title); }}
            onAskVoice={(question, signal) => ask(question, question, signal)}
            onVoiceOpen={setAskingAloud}
            onGo={go}
            onOpenSlide={(group, slide) => {
              const to = presentations.find((p) => p.key === group)?.slides[slide];
              setOverview(false);
              if (to) tell(to.turn.id, to.turn.explainer, to.from);
            }}
            onBox={toBox}
            onPrev={fromAddress ? close : () => step("prev")}
            onClose={close}
          />
        )}
      </AnimatePresence>
      </StageApiContext>
      {spineReportMotion && (
        <Pill className={styles.spineReplay} tone="glass" onClick={() => setSpineReplay((n) => n + 1)}>
          Replay movement
        </Pill>
      )}
      {named && phase !== "menu" && !allSlides && (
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
      {/* The slider under the knee runs over the slide's own animation and nothing else, and is there only on a
          slide that has one (captain, 2026-11-29). It plays once when the camera has arrived; then it is the patient's. */}
      {animated && (
        <div className={styles.deckScrub} key={`${board?.turn}:${board?.step}`}>
          <KneeScrub t={slideT} seconds={animated.seconds} onT={setSlideT} autoPlay={slideT < 1} wait={GLIDE_SECONDS + 0.2} />
        </div>
      )}
      {hides && phase !== "live" && hiddenParts.length > 0 && (
        <button type="button" className={styles.showAll} onClick={() => setHiddenParts([])}>Show all</button>
      )}
    </main>
  );
}
