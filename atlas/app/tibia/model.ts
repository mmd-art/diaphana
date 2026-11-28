// One reference case. All positions, silhouettes and implant anchors come from the same
// left tibia in the BodyParts3D atlas. The implant illustrates the AO treatment (D-029).
import { Vector3 } from 'three';
import type { Atlas, Part } from '../anatomy';
import { decodeModelResponse } from '../model-download';

export interface Section { y: number; left: number; right: number; center: Vector3; ring: Vector3[] }
export interface TibiaModel {
  atlas: Atlas; part: Part; buffer: ArrayBuffer; surface: Vector3[][]; sections: Section[];
  cut: Section; length: number; displacement: Vector3; nail: Vector3[]; locks: { from: Vector3; to: Vector3 }[];
}

function triangles(part: Part, buffer: ArrayBuffer) {
  const positions = new Float32Array(buffer, part.positions, part.vertexCount * 3);
  const indices = new Uint32Array(buffer, part.indices, part.indexCount);
  const points = Array.from({length:part.vertexCount}, (_, i) => new Vector3().fromArray(positions, i * 3));
  const faces: Vector3[][] = [];
  for (let i = 0; i < indices.length; i += 3) faces.push([points[indices[i]], points[indices[i+1]], points[indices[i+2]]]);
  return faces;
}

export function crossing(a: Vector3, b: Vector3, y: number) {
  return a.clone().lerp(b, (y-a.y)/(b.y-a.y));
}

function crossSection(faces: Vector3[][], y: number): Section {
  const points = new Map<string, Vector3>();
  for (const tri of faces) {
    for (let i = 0; i < 3; i++) {
      const a = tri[i], b = tri[(i+1)%3];
      if ((a.y < y) === (b.y < y)) continue;
      const v = crossing(a,b,y);
      points.set(v.x.toFixed(7)+','+v.z.toFixed(7),v);
    }
  }
  const ring = [...points.values()];
  if (ring.length < 3) throw new Error('The tibial shaft could not be read from the atlas.');
  const left = Math.min(...ring.map(p=>p.x)), right = Math.max(...ring.map(p=>p.x));
  const center = ring.reduce((sum,p)=>sum.add(p),new Vector3()).divideScalar(ring.length);
  ring.sort((a,b)=>Math.atan2(a.z-center.z,a.x-center.x)-Math.atan2(b.z-center.z,b.x-center.x));
  return { y,left,right,center,ring };
}

export function planTibia(atlas: Atlas, part: Part, buffer: ArrayBuffer): TibiaModel {
  const surface = triangles(part,buffer);
  const bottom = part.bounds[0][1], length = part.bounds[1][1]-bottom;
  const section = (u: number) => crossSection(surface,bottom+u*length);
  const sections = Array.from({length:101}, (_,i)=>section(.001+.998*i/100));
  const cut = sections[50];
  const nail = Array.from({length:25}, (_,i)=>section(.955-.88*i/24).center);
  const locks = [.87,.14].map(u=>{
    const s = section(u);
    // Intersect the cortex at the nail's depth, so each locking screw crosses the nail.
    const xs: number[] = [];
    s.ring.forEach((a,i)=>{
      const b = s.ring[(i+1)%s.ring.length];
      if ((a.z < s.center.z) !== (b.z < s.center.z))
        xs.push(a.x+(b.x-a.x)*(s.center.z-a.z)/(b.z-a.z));
    });
    const from = new Vector3((xs.length ? Math.min(...xs) : s.left)-length*.006,s.y,s.center.z);
    const to = new Vector3((xs.length ? Math.max(...xs) : s.right)+length*.004,s.y,s.center.z);
    return {from,to};
  });
  return {atlas,part,buffer,surface,sections,cut,length,displacement:new Vector3(.041,-.028,.014).multiplyScalar(length),nail,locks};
}

export async function loadTibia(signal: AbortSignal) {
  const catalog = await fetch('models/atlas.json',{signal});
  if (!catalog.ok) throw new Error('The atlas could not be loaded.');
  const atlas: Atlas = await catalog.json();
  const part = atlas.parts.find(p=>p.name==='Left tibia' && p.system==='skeletal');
  if (!part) throw new Error('The left tibia is missing from this atlas.');
  const chunk = atlas.chunks[part.chunk];
  const compressed = !!chunk.gzip && typeof DecompressionStream !== 'undefined';
  const path = (compressed ? chunk.gzip! : chunk.url).replace(/^\//,'');
  const buffer = await decodeModelResponse(await fetch(path,{signal}),chunk.bytes,compressed);
  return planTibia(atlas,part,buffer);
}

const ease = (t: number) => {
  const u = Math.max(0,Math.min(1,t));
  return u*u*(3-2*u);
};
export function fracturePose(time: number) {
  return { offset:1-ease(time), nail:ease(time-1), locks:[ease((time-2)*2),ease((time-2.5)*2)] };
}
