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
import type { ImplantAsk } from "./implants";
import type { MotionName } from "./motions";
import { ShinControls } from "./kneeDrag/ShinControls";
import type { MovementMemory } from "./kneeDrag/movementShare";
import { StageScene, type MarkKind, type Picked } from "./stageScene";
import styles from "./StageBody.module.css";


export type { MarkKind, Part, Picked, Region };

/** Something that follows a structure on screen: a label. */
export interface Anchor extends Picked { key: string; content: ReactNode }
/** What can be asked of the body from outside, beyond its props (see stage/stageApi.ts). */
export interface StageBodyHandle {
  playMotion(name: MotionName): void;
  /** Plays how it happened in the open knee and leaves the ACL torn (D-032). Nothing happens unless the live knee is open and `shinControls` is on. */
  playInjury(): void;
  setCompare(id: string, look: "healthy" | "yours" | null): void;
  isolate(ids: readonly string[] | null, fadeOthers?: boolean): void;
  setCameraView(ids: readonly string[], angle?: ViewAngle): void;
  /** Where the camera is and what it looks at, or null before the scene is there. */
  pose(): { at: number[]; look: number[] } | null;
  flyTo(at: readonly number[], look: readonly number[], seconds?: number): void;
}

export interface StageBodyProps {
  /** true assembles the body, false dissolves it. */
  formed: boolean;
  tibia?: { model: TibiaModel; time: number } | null;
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
  focus?: { parts: readonly Picked[]; key: number; seconds?: number; fill?: { tall: number; wide: number } } | null;
  /** How far the open region is pulled apart: 0 assembled, 1 every structure on its own. */
  apart?: number;
  /**
   * What a treatment adds to the open knee and takes from it: the tunnels, graft, screws and button to draw
   * (implants.ts), and the structures that are gone. null when no treatment is shown.
   */
  treatment?: { implants: readonly ImplantAsk[]; gone: readonly string[] } | null;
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

export function StageBody({ formed, tibia, region = null, zoomed = false, marks, bodyMarks, bodyContext, hiddenGroups, keep, only = null, look = null, focus = null, atHome = false, shift = 0, apart = 0, treatment = null, nudge = false, away = false, shinControls = false, anchors, onPick, onHover, className, ref }: StageBodyProps & { ref?: Ref<StageBodyHandle> }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const anchorsRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<StageScene | null>(null);
  const [injury, setInjury] = useState(0);
  useImperativeHandle(ref, () => ({ playMotion: (name) => sceneRef.current?.playMotion(name), playInjury: () => setInjury((n) => n + 1), setCompare: (id, look) => sceneRef.current?.setCompare(id, look), isolate: (ids, fadeOthers) => sceneRef.current?.isolate(ids, fadeOthers), setCameraView: (ids, angle) => sceneRef.current?.setCameraView(ids, angle), pose: () => sceneRef.current?.pose ?? null, flyTo: (at, look, seconds) => sceneRef.current?.flyTo(at, look, seconds) }), []);
  const pickRef = useRef(onPick);
  const hoverRef = useRef(onHover);
  useEffect(() => {
    pickRef.current = onPick;
    hoverRef.current = onHover;
  });
  const reduced = useReducedMotion() ?? false;
  const [webgl] = useState(hasWebGL);
  const [live, setLive] = useState(false);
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
    const on = JSON.parse(focusKey) as { parts: Picked[]; seconds?: number; fill?: { tall: number; wide: number } } | null;
    if (on) sceneRef.current?.focusOn(on.parts, on.seconds, on.fill);
  }, [focusKey, solid]);
  useEffect(() => {
    if (atHome) sceneRef.current?.goHome();
  }, [atHome]);
  useEffect(() => {
    sceneRef.current?.setShift(shift);
  }, [shift, ready]);
  useEffect(() => {
    sceneRef.current?.setExplode(apart);
  }, [apart, ready]);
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

  useEffect(() => {
    sceneRef.current?.setTibiaFracture(tibia?.model ?? null, tibia?.time ?? 0);
  }, [tibia?.model, tibia?.time, webgl]);

  const cls = [styles.host, className].filter(Boolean).join(" ");
  if (!webgl) return <div className={cls}><p className={styles.note}>This browser cannot show the 3D body.</p></div>;

  return (
    <div ref={hostRef} className={cls}>
      <canvas ref={canvasRef} className={styles.canvas} aria-label="The human body in 3D. Drag to turn it, pinch or scroll to zoom, tap a structure to see its name." role="img" />
      <div ref={anchorsRef} className={styles.anchors}>
        {anchors?.map((a) => (
          <div key={a.key} data-pack={a.pack} data-id={a.id} className={styles.anchor}>{a.content}</div>
        ))}
      </div>
      {shinControls && live && zoomed && apart === 0 && region?.pack === "knee" && (marks?.anterior_cruciate_ligament === "damaged" || injury > 0) && solid > 0 && sceneRef.current &&
        <ShinControls scene={sceneRef.current} memory={memory} side={side} injury={injury} treating={!!treatment} implants={treatment?.implants ?? []}
          fixed={treatment?.implants.some(a => a.kind === "graft") === true && treatment.implants.some(a => a.kind === "screw" || a.kind === "button")}/>}
      {error && <p className={styles.note}>The 3D body did not load ({error}).</p>}
    </div>
  );
}
