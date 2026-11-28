// Reads prototype/heart.json: Int16 positions in a unit cube and Uint16 indices, one base64 buffer
// (written by tools/extract_heart.py). BodyParts3D is CC BY 4.0, so the source line travels with it (R5).
import { BufferAttribute, BufferGeometry } from "three";
import { GROUP_IDS, type AtlasNames, type GroupId } from "./parts";

interface MeshRecord { src: string; name: string; p: number; v: number; i: number; n: number }
export interface HeartJson {
  source: string;
  halfExtentMetres: number;
  groups: { id: string; meshes: MeshRecord[] }[];
  b64: string;
}

export interface HeartGroup { id: GroupId; meshNames: string[]; geometries: BufferGeometry[] }
export interface HeartModel { source: string; groups: HeartGroup[]; atlas: AtlasNames }

function isGroupId(id: string): id is GroupId {
  return (GROUP_IDS as readonly string[]).includes(id);
}

export function decodeHeart(meta: HeartJson): HeartModel {
  const bin = atob(meta.b64);
  const bytes = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
  const buf = bytes.buffer;
  const groups: HeartGroup[] = [];
  const atlas: AtlasNames = {};
  for (const g of meta.groups) {
    if (!isGroupId(g.id)) continue; // a group added upstream has no label yet; skip it rather than guess one
    const geometries = g.meshes.map((m) => {
      const q = new Int16Array(buf, m.p, m.v * 3);
      const pos = new Float32Array(q.length);
      for (let k = 0; k < q.length; k++) pos[k] = q[k] / 32767;
      const geo = new BufferGeometry();
      geo.setAttribute("position", new BufferAttribute(pos, 3));
      geo.setIndex(new BufferAttribute(new Uint16Array(buf, m.i, m.n), 1));
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      return geo;
    });
    const meshNames = g.meshes.map((m) => m.name);
    groups.push({ id: g.id, meshNames, geometries });
    atlas[g.id] = meshNames;
  }
  return { source: meta.source, groups, atlas };
}

export async function loadHeart(url: string, signal?: AbortSignal): Promise<HeartModel> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`heart.json: HTTP ${res.status}`);
  return decodeHeart((await res.json()) as HeartJson);
}
