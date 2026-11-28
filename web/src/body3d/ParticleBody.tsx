// The 3D body as one React component (ARCHITECTURE.md 2.4, 2.5 step 4): give it the marked part
// names of an F13 drawing, it lights the matching structures and reports taps back as part names.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import heartUrl from "../../../prototype/heart.json?url";
import { BodyScene, type MarkKind } from "./bodyScene";
import { loadHeart, type HeartModel } from "./heartModel";
import { findStructure, GROUP_LABEL, partName, type GroupId } from "./parts";
import styles from "./ParticleBody.module.css";

export type Mark = string | { part: string; kind?: MarkKind };

export interface PartTap {
  /** Same naming as the F13 drawing's data-part, so the caller can mark the drawing with it. */
  part: string;
  group: GroupId;
  label: string;
}

export interface ParticleBodyProps {
  /** F13 part ids, anatomy names or atlas mesh names; unknown names are ignored. A plain string is "damaged". */
  marked: readonly Mark[];
  onPartTap?: (tap: PartTap | null) => void;
  /** Called once the model is in, with the names it could not place, so the caller can say so. */
  onUnmatched?: (names: string[]) => void;
  /** Shown instead of the canvas when the browser has no WebGL. */
  fallback?: ReactNode;
  showLabels?: boolean;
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

export function resolveMarks(marked: readonly Mark[], model: HeartModel | null): { groups: Map<GroupId, MarkKind>; unmatched: string[] } {
  const groups = new Map<GroupId, MarkKind>();
  const unmatched: string[] = [];
  for (const m of marked) {
    const name = typeof m === "string" ? m : m.part;
    const kind = (typeof m === "string" ? undefined : m.kind) ?? "damaged";
    const ids = findStructure(name, model?.atlas);
    if (!ids.length) unmatched.push(name);
    for (const id of ids) if (!groups.has(id)) groups.set(id, kind);
  }
  return { groups, unmatched };
}

export function ParticleBody({ marked, onPartTap, onUnmatched, fallback, showLabels = true, className }: ParticleBodyProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tagsRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BodyScene | null>(null);
  const tapRef = useRef(onPartTap);
  tapRef.current = onPartTap;
  const [webgl] = useState(hasWebGL);
  const [model, setModel] = useState<HeartModel | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { groups, unmatched } = useMemo(() => resolveMarks(marked, model), [marked, model]);
  const markedIds = useMemo(() => [...groups.keys()], [groups]);
  const idsRef = useRef(markedIds);
  idsRef.current = markedIds;

  useEffect(() => {
    if (!webgl || !hostRef.current || !canvasRef.current) return;
    const ctrl = new AbortController();
    const scene = new BodyScene(
      canvasRef.current,
      hostRef.current,
      (tap) => tapRef.current?.(tap ? { part: partName(tap.id), group: tap.id, label: GROUP_LABEL[tap.id] } : null),
      (project) => {
        // Tags move every frame, so they are placed straight on the DOM instead of through React state.
        const tags = tagsRef.current;
        if (!tags) return;
        for (const el of Array.from(tags.children) as HTMLElement[]) {
          const at = project(el.dataset.group as GroupId);
          el.style.visibility = at ? "visible" : "hidden";
          if (at) el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -140%)`;
        }
      },
    );
    sceneRef.current = scene;
    loadHeart(heartUrl, ctrl.signal)
      .then((m) => {
        scene.setModel(m);
        setModel(m);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      ctrl.abort();
      scene.dispose();
      sceneRef.current = null;
    };
  }, [webgl]);

  useEffect(() => {
    if (model) sceneRef.current?.setMarks(groups);
  }, [groups, model]);

  useEffect(() => {
    if (model && onUnmatched) onUnmatched(unmatched);
    // Report only when the set of names changes, not on every new callback identity.
  }, [model, unmatched.join("\n")]);

  if (!webgl) return <div className={`${styles.host} ${className ?? ""}`}>{fallback ?? <p className={styles.note}>This browser cannot show the 3D view.</p>}</div>;

  return (
    <div ref={hostRef} className={`${styles.host} ${className ?? ""}`}>
      <canvas ref={canvasRef} className={styles.canvas} aria-label="3D heart. Drag to turn it, tap a part to select it." />
      {showLabels && (
        <div ref={tagsRef} className={styles.tags} aria-hidden="true">
          {markedIds.map((id) => (
            <span key={id} data-group={id} className={styles.tag}>{GROUP_LABEL[id]}</span>
          ))}
        </div>
      )}
      {!model && !error && <p className={styles.note}>Loading the heart…</p>}
      {error && <p className={styles.note}>The 3D heart did not load ({error}).</p>}
      {model && <p className={styles.credit}>{model.source}</p>}
    </div>
  );
}
