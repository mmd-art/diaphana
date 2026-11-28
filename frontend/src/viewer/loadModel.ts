import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Part } from "../api/types";

export interface MeshEntry {
  mesh: THREE.Mesh;
  part: string | null;
  original: THREE.Material | THREE.Material[];
  // Clones, so the loaded originals stay untouched and can be put back on deselect.
  base: THREE.Material[];
  hover: THREE.Material[];
  focus: THREE.Material[];
  // One flat colour per part, for telling parts apart when the drawing paints them alike.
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

// Twenty colours that stay apart from each other; a drawing with more parts starts over.
const DISTINCT = [
  "#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f", "#edc948", "#b07aa1", "#ff9da7", "#9c755f", "#86bcb6",
  "#a0cbe8", "#ffbe7d", "#b6992d", "#8cd17d", "#d37295", "#499894", "#d4a6c8", "#f1ce63", "#d7b5a6", "#79706e",
];

// Keyed by position in the manifest, so a rebuild at another thickness keeps every part's colour.
export function distinctColors(manifest: Part[]): Map<string, string> {
  return new Map(manifest.map((p, i) => [p.name, DISTINCT[i % DISTINCT.length]]));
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
  const tints = distinctColors(manifest);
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
    const colour = part ? tints.get(part) : undefined;
    entries.push({
      tint: colour ? { base: tintOf(colour, 0), hover: tintOf(colour, 0.12), focus: tintOf(colour, 0.3) } : null,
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
