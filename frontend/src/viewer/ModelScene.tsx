import { useBounds } from "@react-three/drei";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import * as THREE from "three";
import { FOCUS_COLOR, type LoadedModel } from "./loadModel";

interface Props {
  model: LoadedModel;
  fitKey: string;
  selected: string | null;
  hovered: string | null;
  wireframe: boolean;
  // Part name -> tissue colour; null shows the drawing's own colours.
  tints: Map<string, string> | null;
  // Parts the question is about: shown in the focus colour with a steady glow (D-018).
  focus: Set<string>;
  onHover: (name: string | null) => void;
  onSelect: (name: string) => void;
  // Set by this component: finds a part a few pixels away from a missed click.
  pickNear: RefObject<((x: number, y: number) => string | null) | null>;
}

function partOf(model: LoadedModel, obj: THREE.Object3D): string | null {
  return model.entries.find((e) => e.mesh === obj)?.part ?? null;
}

export function ModelScene({ model, fitKey, selected, hovered, wireframe, tints, focus, onHover, onSelect, pickNear }: Props) {
  const bounds = useBounds();
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);

  // Ligaments and vessels can be a few pixels wide; a missed click checks rings of
  // nearby points so they stay clickable without pixel-perfect aim.
  useEffect(() => {
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    pickNear.current = (x, y) => {
      const r = dom.getBoundingClientRect();
      for (const radius of [4, 8, 12]) {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          ndc.set((((x + Math.cos(a) * radius) - r.left) / r.width) * 2 - 1, -(((y + Math.sin(a) * radius) - r.top) / r.height) * 2 + 1);
          ray.setFromCamera(ndc, camera);
          const hit = ray.intersectObject(model.scene, true)[0];
          const name = hit ? partOf(model, hit.object) : null;
          if (name) return name;
        }
      }
      return null;
    };
    return () => {
      pickNear.current = null;
    };
  }, [camera, dom, model, pickNear]);

  // Materials are swapped, never edited, so the loaded originals come back intact.
  useLayoutEffect(() => {
    const active = selected ?? hovered;
    model.ghost.opacity = selected ? 0.25 : 0.4;
    model.ghost.wireframe = wireframe;
    for (const e of model.entries) {
      const asked = !!e.part && focus.has(e.part);
      const colour = asked ? FOCUS_COLOR : e.part ? tints?.get(e.part) : undefined;
      const tint = colour ? e.tint : null;
      if (tint && colour)
        for (const m of [tint.base, tint.hover, tint.focus] as THREE.MeshStandardMaterial[]) {
          m.color.set(colour);
          m.emissive.set(colour);
        }
      for (const m of [...e.base, ...e.hover, ...e.focus, ...(e.tint ? [e.tint.base, e.tint.hover, e.tint.focus] : [])]) {
        if (!(m instanceof THREE.MeshStandardMaterial)) continue;
        m.wireframe = wireframe;
        // Thin lines catch little light; extra glow keeps them in the part's colour.
        m.emissiveIntensity = (m.userData.glow ?? 0) + (wireframe ? 0.5 : 0) + (asked && tint && (m === tint.base || m === tint.hover || m === tint.focus) ? 0.35 : 0);
      }
      let next: THREE.Material | THREE.Material[];
      if (!active) next = tint ? tint.base : wireframe ? e.base : e.original;
      else if (e.part === selected) next = tint ? tint.focus : e.focus;
      else if (e.part === hovered) next = tint ? (selected ? tint.hover : tint.focus) : selected ? e.hover : e.focus;
      else next = model.ghost;
      e.mesh.material = Array.isArray(next) && next.length === 1 ? next[0] : next;
    }
  }, [model, selected, hovered, wireframe, tints, focus]);

  // Frame the whole model when a new picture's model arrives and when the selection
  // is cleared; a thickness swap keeps fitKey and selection, so the camera stays put.
  const framed = useRef<{ key: string; selected: string | null } | null>(null);
  useEffect(() => {
    const prev = framed.current;
    framed.current = { key: fitKey, selected };
    if (prev && prev.key === fitKey && prev.selected === selected) return;
    const target = selected ? model.nodes.get(selected) : null;
    if (prev?.key === fitKey && !target && selected) return;
    if (!target) {
      bounds.refresh(model.scene).clip().fit();
      return;
    }
    // A small ligament framed alone fills the screen and loses its surroundings;
    // keep at least ~45% of the model in view around it.
    const whole = new THREE.Box3().setFromObject(model.scene);
    const box = new THREE.Box3().setFromObject(target);
    const centre = box.getCenter(new THREE.Vector3());
    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const min = whole.getSize(new THREE.Vector3()).multiplyScalar(0.225);
    half.max(min);
    bounds.refresh(new THREE.Box3(centre.clone().sub(half), centre.clone().add(half))).clip().fit();
  }, [bounds, model, fitKey, selected]);

  const pick = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    e.stopPropagation();
    return partOf(model, e.object);
  };

  return (
    <>
      <primitive
        object={model.scene}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => onHover(pick(e))}
        onPointerOut={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          onHover(null);
        }}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          // A drag to orbit also ends in a click; only a still click selects.
          if (e.delta > 4) return;
          const name = pick(e);
          if (name) onSelect(name);
        }}
      />
    </>
  );
}
