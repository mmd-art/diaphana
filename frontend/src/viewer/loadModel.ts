import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Layout, Part } from "../api/types";

export interface MeshEntry {
  mesh: THREE.Mesh;
  part: string | null;
  original: THREE.Material | THREE.Material[];
  // Clones, so the loaded originals stay untouched and can be put back on deselect.
  base: THREE.Material[];
  hover: THREE.Material[];
  focus: THREE.Material[];
  // One flat colour per part, set from its tissue by the scene when tissue colours are on.
  tint: { base: THREE.Material; hover: THREE.Material; focus: THREE.Material } | null;
}

export interface LoadedModel {
  url: string;
  scene: THREE.Group;
  entries: MeshEntry[];
  // Root object for each part name, for framing the camera on it.
  nodes: Map<string, THREE.Object3D>;
  ghost: THREE.MeshStandardMaterial;
  floorY: number;
}

const loader = new GLTFLoader();
const asArray = <T,>(m: T | T[]) => (Array.isArray(m) ? m : [m]);

function withEmissive(m: THREE.Material, intensity: number): THREE.Material {
  const c = m.clone();
  if (c instanceof THREE.MeshStandardMaterial) {
    // The part's own colour as glow keeps it recognisable; white would wash it out.
    c.emissive = c.vertexColors ? new THREE.Color("#ffffff") : c.color.clone();
    c.emissiveIntensity = intensity;
    c.userData.glow = intensity;
  }
  return c;
}

// The colours anatomy books use by convention, so a part reads as what it is made of: an
// illustration convention, not a measurement. Which tissue a part is comes from the layout (D-018).
const TISSUE: Record<string, string> = {
  bone: "#e9dab4",
  cartilage: "#9ccfe4",
  ligament: "#c9a45c",
  tendon: "#d8c79a",
  muscle: "#b5483d",
  skin: "#e8b596",
  fat: "#f0d46f",
  artery: "#cf3030",
  vein: "#3868ba",
  nerve: "#e6cc2e",
  membrane: "#c7a2c2",
  fluid: "#cdeaf4",
  organ: "#c78282",
  other: "#b5b5b5",
};
// Neighbours of one tissue (two bones, two menisci) still need an edge between them, so each
// further part of a tissue is a little darker or lighter than the last.
const SHADES = [0, -0.07, 0.05, -0.12, 0.09];

// What the question is about stands out from every tissue colour and from the drawing's own.
export const FOCUS_COLOR = "#e2432c";

// Only parts whose tissue is known get a colour; null when none is, so the drawing's colours stay.
export function tissueColors(manifest: Part[], layout: Layout | null): Map<string, string> | null {
  const tissue = new Map<string, string>();
  for (const p of layout?.parts ?? []) if (p && typeof p.tissue === "string" && p.tissue in TISSUE) tissue.set(p.name, p.tissue);
  const out = new Map<string, string>();
  const seen = new Map<string, number>();
  for (const p of manifest) {
    const t = tissue.get(p.name);
    if (!t) continue;
    const k = seen.get(t) ?? 0;
    seen.set(t, k + 1);
    out.set(p.name, "#" + new THREE.Color(TISSUE[t]).offsetHSL(0, 0, SHADES[k % SHADES.length]).getHexString());
  }
  return out.size ? out : null;
}

function tintOf(color: string, intensity: number): THREE.Material {
  const c = new THREE.Color(color);
  const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.62, metalness: 0, side: THREE.DoubleSide });
  m.emissive = c.clone();
  m.emissiveIntensity = intensity;
  m.userData.glow = intensity;
  return m;
}

export async function loadModel(url: string, manifest: Part[]): Promise<LoadedModel> {

  const gltf = await loader.loadAsync(url);
  const scene = gltf.scene;
  // GLTFLoader sanitises node names; compare in the same form.
  const byName = new Map<string, string>();
  for (const p of manifest) {
    byName.set(p.name, p.name);
    byName.set(THREE.PropertyBinding.sanitizeNodeName(p.name), p.name);
  }
  const nodes = new Map<string, THREE.Object3D>();
  scene.traverse((o) => {
    const name = byName.get(o.name);
    if (name && !nodes.has(name)) nodes.set(name, o);
  });

  const entries: MeshEntry[] = [];
  scene.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    const mesh = o as THREE.Mesh;
    let part: string | null = null;
    // Multi-primitive nodes load as a group of unnamed child meshes.
    for (let cur: THREE.Object3D | null = mesh; cur && !part; cur = cur.parent) part = byName.get(cur.name) ?? null;
    const originals = asArray(mesh.material);
    entries.push({
      tint: part ? { base: tintOf("#b5b5b5", 0), hover: tintOf("#b5b5b5", 0.12), focus: tintOf("#b5b5b5", 0.3) } : null,
      mesh,
      part,
      original: mesh.material,
      base: originals.map((m) => withEmissive(m, 0)),
      hover: originals.map((m) => withEmissive(m, 0.12)),
      focus: originals.map((m) => withEmissive(m, 0.3)),
    });
  });

  const ghost = new THREE.MeshStandardMaterial({
    color: "#a9c3e6",
    transparent: true,
    opacity: 0.25,
    depthWrite: false,
    roughness: 0.6,
    metalness: 0,
  });
  const box = new THREE.Box3().setFromObject(scene);
  return { url, scene, entries, nodes, ghost, floorY: Number.isFinite(box.min.y) ? box.min.y : -1 };
}

export function disposeModel(m: LoadedModel) {
  const textures = new Set<THREE.Texture>();
  const disposeMat = (mat: THREE.Material) => {
    for (const v of Object.values(mat)) if (v instanceof THREE.Texture) textures.add(v);
    mat.dispose();
  };
  for (const e of m.entries) {
    e.mesh.geometry.dispose();
    asArray(e.original).forEach(disposeMat);
    [...e.base, ...e.hover, ...e.focus].forEach((x) => x.dispose());
    if (e.tint) [e.tint.base, e.tint.hover, e.tint.focus].forEach((x) => x.dispose());
  }
  m.ghost.dispose();
  textures.forEach((t) => t.dispose());
}
