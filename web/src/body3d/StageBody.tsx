// The body as one React component: it loads the particle pack and the atlas packs and runs the scene.
// Tell it whether the body is up, which region to open, what is marked; it reports taps and hovers.
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { useReducedMotion } from "motion/react";
import type { Mesh, Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FULL_BODY, ATLAS, partOf, type PackId, type Part, type Region } from "./atlas";
import { loadBodyPack } from "./bodyPack";
import { loadFullBody } from "./fullBody";
import { leaderTo, spreadLabels } from "./labels";
import type { ViewAngle } from "./cameraView";
import type { TibiaModel } from "./tibia/model";
import { LUMBAR_FRAGMENT, LUMBAR_NERVE, type LumbarPlayback } from "./spine/motion";
import type { ImplantAsk } from "./implants";
import type { KneeSurgeryPlayback } from "./implantMeshes";
import type { KneeProblemPlayback } from "./knee/problemVisuals";
import type { MotionName } from "./motions";
import type { InjuryTrigger, KneeMode, Pose as ShinPose } from "./kneeDrag/drag";
import { ShinControls } from "./kneeDrag/ShinControls";
import type { MovementMemory } from "./kneeDrag/movementShare";
import { StageScene, type MarkKind, type Picked, type Scrub } from "./stageScene";
import { MriSubmit, type SentView } from "../live/MriSubmit";
import styles from "./StageBody.module.css";


export type { KneeProblemPlayback, MarkKind, Part, Picked, Region, Scrub };

/** Something that follows a structure on screen: a label. */
export interface Anchor extends Picked { key: string; content: ReactNode }
const LUMBAR_LABELS = [
  { id: LUMBAR_FRAGMENT, text: "Disc fragment from L3-L4" },
  { id: LUMBAR_NERVE, text: "Nearby nerve" },
];
/**
 * The names an operation's step carries on the knee: only what that step puts in, two at most, in the words
 * of the script's own sentences (server/treatments/knee.json), so the picture is not crowded and names nothing
 * the doctor's sentence does not. Null leaves the step without names.
 */
function kneeSurgeryLabels(step: KneeSurgeryPlayback["step"] | null, variant: KneeSurgeryPlayback["variant"]): { id: string; text: string }[] {
  const graft = { id: "implant:graft", text: variant === "patellar-tendon" ? "Graft from the patellar tendon" : "Graft of four strands" };
  // The knee held by its new ligament, after the operation's last step.
  if (step === null) return [{ id: "implant:graft", text: "The graft" }];
  // The thin tube with a light and a camera, in the script's own word.
  if (step === "keyhole") return [{ id: "implant:scope", text: "Camera" }];
  if (step === "tunnels") return [{ id: "implant:femoral-tunnel", text: "Tunnel in the thigh bone" }, { id: "implant:tibial-tunnel", text: "Tunnel in the shin bone" }];
  if (step === "pass-graft") return [graft];
  if (step === "fix-hamstring") return [{ id: "implant:button", text: "Metal button" }, { id: "implant:screw-tibia", text: "Screw" }];
  if (step === "fix-patellar") return [{ id: "implant:screw-femur", text: "Screw" }, { id: "implant:screw-tibia", text: "Screw" }];
  if (step === "graft-heals") return [{ id: "implant:graft", text: "The graft" }];
  return [];
}

/**
 * The knee problem's labels: exactly these words and no numbers (D-028), the scene showing at most two at
 * once. They are Vitor's instruction of 2026-11-29 and stand against the captain's note in Stage.tsx that
 * the live knee names nothing (Q-023).
 */
const KNEE_PROBLEM_LABELS = [
  { id: "problem:knee-acl-tear", text: "Torn ACL" },
  { id: "problem:knee-bone-bruise", text: "Bone bruise" },
  { id: "problem:knee-meniscus-shear", text: "Meniscus at risk" },
  { id: "problem:knee-tibial-slip", text: "Shin slides forward" },
  { id: "problem:knee-healthy-stop", text: "Healthy knee stops here" },
];

export type ShinScrub =
  | { kind: "pose"; pose: ShinPose }
  | { kind: "injury"; t: number; trigger?: InjuryTrigger | null }
  | { kind: "pivot-shift"; t: number };

export type ShinTrigger =
  | { kind: "show"; n: number }
  | { kind: "injury"; n: number; trigger?: InjuryTrigger | null }
  | { kind: "pivot-shift"; n: number };
/** What can be asked of the body from outside, beyond its props (see stage/stageApi.ts). */
export interface StageBodyHandle {
  playMotion(name: MotionName): void;
  /**
   * Plays how it happened in the open knee and leaves the ACL torn (D-032). In the live visit it goes through
   * the shin's controls, so nothing happens unless `shinControls` is on; elsewhere (the take-home's replay) the
   * scene plays it itself.
   */
  playInjury(): void;
  /** Puts the knee back as it was before the injury was played outside the live visit. */
  endInjury(): void;
  setCompare(id: string, look: "healthy" | "yours" | null): void;
  /** `withBody` keeps the see-through body round the isolated structures (stageScene.ts, isolate). */
  isolate(ids: readonly string[] | null, fadeOthers?: boolean, withBody?: boolean): void;
  setCameraView(ids: readonly string[], angle?: ViewAngle): void;
  /** Frames what an operation works on instead of the bones round it (stageScene.ts, setSurgeryView); false when it cannot. */
  setSurgeryView(frame: "hardware" | "portals" | "joint", angle: ViewAngle): boolean;
  /** Where the camera is and what it looks at, or null before the scene is there. */
  pose(): { at: number[]; look: number[] } | null;
  flyTo(at: readonly number[], look: readonly number[], seconds?: number): void;
}

export interface StageBodyProps {
  /** true assembles the body, false dissolves it. */
  formed: boolean;
  /** Holds the assemble part-way, 0 the empty cloud to 1 the formed body; null or left out is the formed body. */
  assemble?: number | null;
  /** The read of a scan on its way: a band of the cloud showing stronger as a sweep passes, and where the scan is of (stageScene setScan). */
  scan?: { since: number; focus?: readonly number[] | null; parts?: readonly string[] } | null;
  tibia?: { model: TibiaModel; time: number } | null;
  lumbar?: LumbarPlayback | null;
  /** Procedural knee ACL reconstruction step choreography (knee/surgeryMotion.ts). */
  kneeSurgery?: KneeSurgeryPlayback | null;
  /** The knee problem step that is up: what the procedural problem visuals show over the stage's own knee (D-028, D-032). */
  kneeProblem?: KneeProblemPlayback | null;
  /** Drives the stage's own knee shin (healthy / torn / graft) inside the translucent body (D-040). */
  shinMode?: KneeMode | null;
  /** Scrubs the stage's own knee shin pose, ACL tear, or pivot shift directly (0..1). */
  shinScrub?: ShinScrub | null;
  /** One-shot playback trigger for the stage's own shin (show pull, injury tear, or pivot shift). */
  shinTrigger?: ShinTrigger | null;
  /** The region that matters: the body turns into an x-ray around it and the detailed pack stands in it. */
  region?: Region | null;
  /** Fly the camera into the region. */
  zoomed?: boolean;
  /** The doctor's marks on the detailed pack: mesh name -> kind. */
  marks?: Readonly<Record<string, MarkKind>>;
  /** Marks anywhere on the whole body, by mesh name, for a visit that is not about a region (D-026). */
  bodyMarks?: Readonly<Record<string, MarkKind>>;
  /** The bones the route names around those marks. */
  bodyContext?: readonly string[];
  /** Groups of the detailed pack to leave out. */
  hiddenGroups?: readonly string[];
  /** Structures of the detailed pack that stay even when their group is left out: the context of a finding. */
  keep?: readonly string[];
  /** Show only these structures of the detailed pack. */
  only?: readonly string[] | null;
  /** A structure to fly the camera onto. */
  look?: Picked | null;
  /**
   * Structures to fly the camera onto together, as for an answer that names them, in `seconds`. A new `key`
   * flies again to the same ones; an empty list goes back to the open region.
   */
  /** With `angle` the knee structures are looked at from that side (cameraView.ts); `fill` lets them take more of the picture. */
  focus?: { parts: readonly Picked[]; key: number; seconds?: number; fill?: { tall: number; wide: number }; angle?: ViewAngle } | null;
  /** How far the open region is pulled apart: 0 assembled, 1 every structure on its own. */
  apart?: number;
  /** How it comes apart: onto a flat sheet (the doctor's slider), or opened along the leg as a joint (stageScene.ts, setExplode). */
  apartHow?: "sheet" | "joint";
  /**
   * What a treatment adds to the open knee and takes from it: the tunnels, graft, screws and button to draw
   * (implants.ts), and the structures that are gone. null when no treatment is shown.
   */
  treatment?: { implants: readonly ImplantAsk[]; gone: readonly string[] } | null;
  /** A slide's own animation, held where its slider stands; null lets go of it (stageScene.ts, Scrub). */
  scrub?: Scrub | null;
  /** The take-home's quiet knee: glass bones on every slide, highlights that hold steady (stageScene.ts, setCalm). */
  calm?: boolean;
  /** Draw the eye to the region: its structures glow softly, in and out, while this is on. */
  nudge?: boolean;
  /** Everything but the background dust steps aside: another picture stands over the stage. */
  away?: boolean;
  /** Shows the knee's own compare and replay controls in the live visit; off, because the stage brings its own knee there (D-036). */
  shinControls?: boolean;
  /** true on the home screen: arriving there puts the camera back on the whole body, undoing any turn or zoom. */
  atHome?: boolean;
  /** Share of the width the picture moves right, to make room for a panel. */
  shift?: number;
  anchors?: readonly Anchor[];
  onPick?: (part: Part | null) => void;
  onHover?: (part: Part | null) => void;
  className?: string;
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

declare global {
  interface Window {
    /** Read by the browser checks (frame rate, camera); not an API for the app. */
    __stageScene?: StageScene;
  }
}

const GROUPS: Record<PackId, Map<string, string>> = {
  body: new Map(ATLAS.body.map((p) => [p.id, p.group])),
  knee: new Map(ATLAS.knee.map((p) => [p.id, p.group])),
};

/**
 * The free middle of the stage in the host's pixels: between whatever carries `data-keeps-clear` on its left
 * and on its right (the phase's panels). Labels and the framing of a region keep to it.
 */
function freeMiddle(host: HTMLElement): { left: number; right: number } {
  const r = host.getBoundingClientRect();
  let left = 0, right = r.width;
  for (const el of Array.from(document.querySelectorAll("[data-keeps-clear]"))) {
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) continue;
    if (b.left + b.width / 2 < r.left + r.width / 2) left = Math.max(left, b.right - r.left);
    else right = Math.min(right, b.left - r.left);
  }
  return { left: left + 12, right: right - 12 };
}

/** Six times the triangles and 33 MB to fetch: not for a browser that asked to save data, or a device short of memory. */
function wantsFullBody(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  return !nav.connection?.saveData && (nav.deviceMemory ?? 8) >= 4;
}

/** The body meshes a detailed pack can stand in for, over all regions (regions.json). */
const REPLACEABLE = new Set(Object.values(ATLAS.regions).flatMap((r) => r.bodyParts));

// A scan sent in from the home screen (web/src/live/MriSubmit.tsx, D-027) takes the body for itself while its answer
// is shown: the button and the answer live in that file, and what to mark comes back here as a handful of props.
export function StageBody(props: StageBodyProps & { ref?: Ref<StageBodyHandle> }) {
  const [sent, setSent] = useState<SentView | null>(null);
  return (
    <>
      <StageBodyInner {...props} {...(props.atHome && sent ? sent : null)} />
      {props.atHome && <MriSubmit onView={setSent} />}
    </>
  );
}

function StageBodyInner({ formed, assemble = null, scan = null, tibia, lumbar = null, kneeSurgery = null, kneeProblem = null, shinMode = null, shinScrub = null, shinTrigger = null, region = null, zoomed = false, marks, bodyMarks, bodyContext, hiddenGroups, keep, only = null, look = null, focus = null, atHome = false, shift = 0, apart = 0, apartHow = "sheet", treatment = null, scrub = null, calm = false, nudge = false, away = false, shinControls = false, anchors, onPick, onHover, className, ref }: StageBodyProps & { ref?: Ref<StageBodyHandle> }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const anchorsRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<StageScene | null>(null);
  const [injury, setInjury] = useState(0);
  const [live, setLive] = useState(false);
  useImperativeHandle(ref, () => ({ playMotion: (name) => sceneRef.current?.playMotion(name), playInjury: () => { if (live) setInjury((n) => n + 1); else sceneRef.current?.playInjury(); }, endInjury: () => { if (!live) sceneRef.current?.setShin(null); }, setCompare: (id, look) => sceneRef.current?.setCompare(id, look), isolate: (ids, fadeOthers, withBody) => sceneRef.current?.isolate(ids, fadeOthers, withBody), setCameraView: (ids, angle) => sceneRef.current?.setCameraView(ids, angle), setSurgeryView: (frame, angle) => sceneRef.current?.setSurgeryView(frame, angle) ?? false, pose: () => sceneRef.current?.pose ?? null, flyTo: (at, look, seconds) => sceneRef.current?.flyTo(at, look, seconds) }), [live]);
  const pickRef = useRef(onPick);
  const hoverRef = useRef(onHover);
  useEffect(() => {
    pickRef.current = onPick;
    hoverRef.current = onHover;
  });
  const reduced = useReducedMotion() ?? false;
  const [webgl] = useState(hasWebGL);
  const side = (region?.scale[0] ?? 1) < 0 ? "right" : "left";
  const memory = useMemo<MovementMemory>(() => ({mode:"healthy",events:[]}), [side, atHome]);
  useEffect(() => {
    const stage = hostRef.current?.closest<HTMLElement>("[data-phase]");
    if (!stage) return;
    const sync = () => setLive(stage.dataset.phase === "live");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(stage, { attributes:true, attributeFilter:["data-phase"] });
    return () => observer.disconnect();
  }, []);
  const [ready, setReady] = useState(false);
  const [solid, setSolid] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!webgl || !host || !canvasRef.current) return;
    const ctrl = new AbortController();
    const scene = new StageScene(canvasRef.current, host, window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    sceneRef.current = scene;
    window.__stageScene = scene;
    // The mark colours live in the CSS tokens, so a new palette drops in without touching the scene.
    const css = getComputedStyle(host);
    const token = (name: string) => css.getPropertyValue(name).trim();
    scene.setColors(token("--mark-damaged"), token("--mark-important"), token("--accent"), token("--particle"), token("--particle-far"));
    scene.onPick = (p) => pickRef.current?.(p ? partOf(p.pack, p.id) : null);
    scene.onHover = (p) => hoverRef.current?.(p ? partOf(p.pack, p.id) : null);
    // Anchors move every frame, so they are placed straight on the DOM instead of through React state.
    let area: { left: number; right: number } | null = null;
    scene.onFrame = () => {
      const box = anchorsRef.current;
      if (!box) return;
      const shown: { el: HTMLElement; x: number; y: number; w: number; h: number }[] = [];
      for (const el of Array.from(box.children) as HTMLElement[]) {
        const at = scene.project({ pack: el.dataset.pack as PackId, id: el.dataset.id ?? "" });
        el.style.visibility = at ? "visible" : "hidden";
        if (!at) continue;
        el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
        const label = el.firstElementChild as HTMLElement | null;
        shown.push({ el, x: at.x, y: at.y, w: label?.offsetWidth ?? 0, h: label?.offsetHeight ?? 0 });
      }
      // What stands at the sides of the stage is measured now and then, not every frame: it only moves
      // when the phase or the window changes.
      if (scene.frames % 20 === 0 || !area) {
        area = freeMiddle(host);
        scene.setFree((area.right - area.left) / Math.max(1, host.clientWidth));
        // What stands under the body is the page's to say (--body-floor), like how much of the box it fills.
        scene.setFloor(Number.parseFloat(getComputedStyle(host).getPropertyValue("--body-floor")) || 0);
      }
      // A label keeps to the free middle, and marks that lie close together do not get theirs on top of each other.
      const places = spreadLabels(shown, area);
      shown.forEach(({ el, w, h }, i) => {
        const dx = Math.round(places[i].dx), dy = Math.round(places[i].dy);
        const key = `${dx},${dy},${w},${h}`;
        if (el.dataset.at === key) return;
        el.dataset.at = key;
        const line = leaderTo({ dx, dy }, w, h);
        el.style.setProperty("--dx", `${dx}px`);
        el.style.setProperty("--dy", `${dy}px`);
        el.style.setProperty("--len", `${line.len.toFixed(1)}px`);
        el.style.setProperty("--ang", `${line.ang.toFixed(2)}deg`);
      });
    };
    const fail = (what: string) => () => {
      if (!ctrl.signal.aborted) setError(what);
    };
    // The small particle pack first, so the intro starts at once; the anatomy follows while it plays.
    loadBodyPack(`${import.meta.env.BASE_URL}atlas/`, ctrl.signal)
      .then((pack) => {
        scene.setPack(pack);
        setReady(true);
      })
      .catch(fail("the body points did not load"));
    const loader = new GLTFLoader();
    for (const pack of ["body", "knee"] as const) {
      loader.load(pack === "body" ? ATLAS.bodyUrl : ATLAS.kneeUrl, (gltf) => {
        if (ctrl.signal.aborted) return;
        // A mesh the stage does not list is not part of its body (atlas.ts: leftOut).
        const unlisted: Object3D[] = [];
        gltf.scene.traverse((o) => { if ((o as Mesh).isMesh && !GROUPS[pack].has(o.name)) unlisted.push(o); });
        for (const o of unlisted) o.removeFromParent();
        scene.setAtlas(pack, gltf.scene, GROUPS[pack], REPLACEABLE);
        setSolid((n) => n + 1);
        // The light body is on screen; the full-detail one is fetched behind it and takes its place when it
        // is whole. If it does not come, nothing is missing: the light body is a complete body.
        if (pack === "body" && wantsFullBody()) {
          loadFullBody(FULL_BODY, REPLACEABLE, ctrl.signal).then((full) => { if (!ctrl.signal.aborted) scene.setFullBody(full); }).catch(() => undefined);
        }
      }, undefined, fail(`the ${pack} model did not load`));
    }
    return () => {
      ctrl.abort();
      scene.dispose();
      sceneRef.current = null;
      if (window.__stageScene === scene) delete window.__stageScene;
      setReady(false);
      setSolid(0);
    };
  }, [webgl]);

  useEffect(() => {
    sceneRef.current?.setReducedMotion(reduced);
  }, [reduced, ready]);
  // The body only starts to assemble once its points are in, so the first frames are never a half cloud.
  useEffect(() => {
    if (ready) sceneRef.current?.setFormed(formed);
  }, [formed, ready]);
  // A scan that is being loaded holds the body as a cloud that builds up from the feet (live/MriSubmit.tsx).
  useEffect(() => {
    if (ready) sceneRef.current?.setAssemble(assemble);
  }, [assemble, ready]);
  const scanKey = JSON.stringify(scan);
  useEffect(() => {
    if (ready) sceneRef.current?.setScan(JSON.parse(scanKey) as StageBodyProps["scan"] ?? null);
  }, [scanKey, ready]);
  // Keyed on content: a caller that builds fresh objects each render must not restart a flight.
  const regionKey = JSON.stringify(region);
  useEffect(() => {
    sceneRef.current?.setRegion(JSON.parse(regionKey) as Region | null, zoomed);
  }, [regionKey, zoomed, solid]);
  const markKey = JSON.stringify(marks ?? {});
  useEffect(() => {
    sceneRef.current?.setMarks(new Map(Object.entries(JSON.parse(markKey) as Record<string, MarkKind>)));
  }, [markKey, solid]);
  const bodyKey = JSON.stringify([bodyMarks ?? {}, bodyContext ?? []]);
  useEffect(() => {
    const [onBody, around] = JSON.parse(bodyKey) as [Record<string, MarkKind>, string[]];
    sceneRef.current?.setBodyFocus(new Map(Object.entries(onBody)), around);
  }, [bodyKey, regionKey, solid]);
  const shownKey = JSON.stringify([hiddenGroups ?? [], only, keep ?? []]);
  useEffect(() => {
    const [hidden, alone, kept] = JSON.parse(shownKey) as [string[], string[] | null, string[]];
    sceneRef.current?.setShown(hidden, alone, kept);
  }, [shownKey, solid]);
  const lookKey = JSON.stringify(look);
  useEffect(() => {
    const at = JSON.parse(lookKey) as Picked | null;
    if (at) sceneRef.current?.lookAt(at);
  }, [lookKey, solid]);
  const focusKey = JSON.stringify(focus);
  useEffect(() => {
    const on = JSON.parse(focusKey) as { parts: Picked[]; seconds?: number; fill?: { tall: number; wide: number }; angle?: ViewAngle } | null;
    if (!on) return;
    if (on.angle) sceneRef.current?.setCameraView(on.parts.filter((p) => p.pack === "knee").map((p) => p.id), on.angle, on.seconds, on.fill);
    else sceneRef.current?.focusOn(on.parts, on.seconds, on.fill);
  }, [focusKey, solid]);
  useEffect(() => {
    if (atHome) sceneRef.current?.goHome();
  }, [atHome]);
  useEffect(() => {
    sceneRef.current?.setShift(shift);
  }, [shift, ready]);
  useEffect(() => {
    sceneRef.current?.setExplode(apart, apartHow);
  }, [apart, apartHow, ready]);
  useEffect(() => {
    sceneRef.current?.setNudge(nudge);
  }, [nudge, ready]);
  useEffect(() => {
    sceneRef.current?.setAway(away);
  }, [away, ready]);
  const treatmentKey = JSON.stringify(treatment);
  useEffect(() => {
    const on = JSON.parse(treatmentKey) as { implants: ImplantAsk[]; gone: string[] } | null;
    sceneRef.current?.setTreatment(on?.implants ?? [], on?.gone ?? []);
  }, [treatmentKey, solid]);
  // After the treatment, so the shapes a slider holds are already asked for.
  const scrubKey = JSON.stringify(scrub);
  useEffect(() => {
    sceneRef.current?.setScrub(JSON.parse(scrubKey) as Scrub | null);
  }, [scrubKey, treatmentKey, regionKey, zoomed, solid]);
  useEffect(() => {
    sceneRef.current?.setCalm(calm);
  }, [calm, solid]);

  useEffect(() => {
    sceneRef.current?.setTibiaFracture(tibia?.model ?? null, tibia?.time ?? 0);
  }, [tibia?.model, tibia?.time, webgl]);
  useEffect(() => {
    sceneRef.current?.setLumbarPlayback(lumbar);
  }, [lumbar, webgl]);
  const kneeSurgeryKey = JSON.stringify(kneeSurgery);
  useEffect(() => {
    sceneRef.current?.setKneeSurgery(JSON.parse(kneeSurgeryKey) as KneeSurgeryPlayback | null);
  }, [kneeSurgeryKey, regionKey, zoomed, solid]);
  const kneeProblemKey = JSON.stringify(kneeProblem);
  useEffect(() => {
    sceneRef.current?.setKneeProblem(JSON.parse(kneeProblemKey) as KneeProblemPlayback | null);
  }, [kneeProblemKey, regionKey, zoomed, solid]);
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || shinControls) return;
    scene.setShin(zoomed && apart === 0 ? shinMode : null);
  }, [shinMode, shinControls, zoomed, apart, regionKey, solid]);
  const shinScrubKey = JSON.stringify(shinScrub);
  useEffect(() => {
    const scene = sceneRef.current;
    const s = JSON.parse(shinScrubKey) as ShinScrub | null;
    if (!scene || !s || !zoomed || apart > 0) return;
    if (s.kind === "pose") scene.setShinPose(s.pose);
    else if (s.kind === "injury") scene.setScrubInjury(s.t, s.trigger);
    else if (s.kind === "pivot-shift") scene.setScrubPivotShift(s.t);
  }, [shinScrubKey, zoomed, apart, solid]);
  const shinTriggerKey = JSON.stringify(shinTrigger);
  // A trigger plays once per `n`: pulling the knee apart and back, or the body settling, must not replay it.
  // It counts as played only once the scene took it: right after the page opens, or while the knee comes back
  // together, there is no shin yet, and the trigger is tried again each frame until there is.
  const firedRef = useRef<string | null>(null);
  useEffect(() => {
    const scene = sceneRef.current;
    const tr = JSON.parse(shinTriggerKey) as ShinTrigger | null;
    if (!scene || !tr || !zoomed || apart > 0 || firedRef.current === shinTriggerKey) return;
    let retry = 0;
    const fire = () => {
      const took = tr.kind === "injury" ? scene.playInjury(undefined, tr.trigger)
        : tr.kind === "pivot-shift" ? scene.showPivotShift() : scene.showShinMovement();
      if (took) firedRef.current = shinTriggerKey;
      else retry = requestAnimationFrame(fire);
    };
    fire();
    return () => cancelAnimationFrame(retry);
  }, [shinTriggerKey, zoomed, apart, solid]);

  const cls = [styles.host, className].filter(Boolean).join(" ");
  if (!webgl) return <div className={cls}><p className={styles.note}>This browser cannot show the 3D body.</p></div>;

  // Only in the live visit: the take-home's knee carries no names, the slide beside it says what it shows (Stage.tsx).
  const surgeryLabels = live && (kneeSurgery || shinMode === "graft") ? kneeSurgeryLabels(kneeSurgery?.step ?? null, kneeSurgery?.variant ?? "hamstring") : null;
  const problemLabels = kneeProblem && !kneeSurgery && shinMode !== "graft" ? KNEE_PROBLEM_LABELS : null;

  return (
    <div ref={hostRef} className={cls}>
      <canvas ref={canvasRef} className={styles.canvas} aria-label="The human body in 3D. Drag to turn it, pinch or scroll to zoom, tap a structure to see its name." role="img" />
      <div ref={anchorsRef} className={styles.anchors}>
        {anchors?.map((a) => (
          <div key={a.key} data-pack={a.pack} data-id={a.id} className={styles.anchor}>{a.content}</div>
        ))}
        {lumbar && LUMBAR_LABELS.map(({ id, text }) => (
          <div key={id} data-pack="body" data-id={id} className={styles.anchor}>
            <span className={styles.motionLabel}>{text}<i className={styles.motionLeader} aria-hidden="true" /></span>
          </div>
        ))}
        {problemLabels && problemLabels.map(({ id, text }) => (
          <div key={id} data-pack="knee" data-id={id} className={styles.anchor}>
            <span className={styles.motionLabel}>{text}<i className={styles.motionLeader} aria-hidden="true" /></span>
          </div>
        ))}
        {surgeryLabels && surgeryLabels.map(({ id, text }) => (
          <div key={id} data-pack="knee" data-id={id} className={styles.anchor}>
            <span className={styles.motionLabel}>{text}<i className={styles.motionLeader} aria-hidden="true" /></span>
          </div>
        ))}
      </div>
      {shinControls && live && zoomed && apart === 0 && region?.pack === "knee" && (marks?.anterior_cruciate_ligament === "damaged" || injury > 0) && solid > 0 && sceneRef.current &&
        <ShinControls scene={sceneRef.current} memory={memory} side={side} injury={injury} treating={!!treatment} implants={treatment?.implants ?? []}
          fixed={treatment?.implants.some(a => a.kind === "graft") === true && treatment.implants.some(a => a.kind === "screw" || a.kind === "button")}/>}
      {error && <p className={styles.note}>The 3D body did not load ({error}).</p>}
    </div>
  );
}
