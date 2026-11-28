import { useEffect, useRef, useState } from "react";
import type { ImplantAsk } from "../implants";
import type { StageScene } from "../stageScene";
import { MODE_LABEL, MODES, type KneeMode } from "./drag";
import { patientMovementLink, type MovementMemory } from "./movementShare";
import styles from "../StageBody.module.css";

export function ShinControls({scene, fixed, treating, side, memory, implants}: {
  implants: readonly ImplantAsk[]; scene: StageScene; fixed: boolean; treating: boolean; side: "left" | "right"; memory: MovementMemory;
}) {
  const [choice, select] = useState<KneeMode | null>(null);
  const mode = fixed ? "graft" : treating ? null : choice;
  const [wide, setWide] = useState(false);
  const [canShare, setCanShare] = useState(() => memory.events.some(e => e.kind === "pose"));
  const [link, setLink] = useState("");
  const ownsMode = useRef(false);

  useEffect(() => {
    const changed = () => {
      setCanShare(memory.events.some(e => e.kind === "pose"));
      setLink("");
    };
    memory.onChange = changed;
    changed();
    return () => { memory.onChange = undefined; };
  }, [memory]);

  useEffect(() => {
    if (mode || ownsMode.current) scene.setShin(mode);
    ownsMode.current = mode !== null;
    if (mode === null) setWide(false);
  }, [scene, mode]);

  useEffect(() => () => {
    if (ownsMode.current) scene.setShin(null);
  }, [scene]);

  if (treating && !fixed) return null;
  function compare(next: KneeMode) {
    if (!choice) scene.frameShin(false);
    select(next);
  }
  return <section className={styles.shinControls} aria-label="Compare ACL movement">
    {fixed ? <strong>Test the new ligament</strong> :
      <div className={styles.modes}>{MODES.map(m =>
        <button key={m} type="button" aria-pressed={mode === m} onClick={() => compare(m)}>{MODE_LABEL[m]}</button>
      )}</div>}
    {(mode || canShare) && <div className={styles.modes}>
      {mode && <>
        <button type="button" onClick={() => scene.showShinMovement()}>Show movement</button>
        <button type="button" onClick={() => { scene.frameShin(!wide); setWide(!wide); }}>{wide ? "Zoom to knee" : "Whole body"}</button>
      </>}
      {canShare && (link ? <a href={link} target="_blank" rel="noreferrer">Open patient replay</a> :
        <button type="button" onClick={() => setLink(patientMovementLink(memory.events,side,location.origin,implants) ?? "")}>Share replay</button>)}
    </div>}
  </section>;
}
