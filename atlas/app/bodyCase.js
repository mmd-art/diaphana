// A case whose marks are ids of the whole-body pack (frontend/public/anatomy/body.manifest.json), shown on the
// atlas's own meshes: the lumbar spine has no detailed pack like the knee, and the body pack is cut from the same
// BodyParts3D meshes, so a manifest entry's sourceId is the atlas part id (D-022, D-026).
import {LUMBAR_IDS} from '../../server/routes/mri_spine.mjs';

/** Regions drawn on the atlas itself, with the structures that stay solid around the marks. */
export const BODY_REGIONS = {'lumbar-spine': LUMBAR_IDS, body: []};

/**
 * @param {string} region
 * @param {{id:string,kind:string}[]} marks
 * @param {{id:string,sourceId:string}[]} manifest
 * @param {{id:string,bounds:number[][]}[]} parts
 * @returns {null|{items:{index:number,id:string,kind:string|null}[],box:number[][]|null}}
 */
export function bodyCase(region, marks, manifest, parts) {
  const context = Object.hasOwn(BODY_REGIONS, region) ? BODY_REGIONS[region] : null;
  if (!context) return null;
  const source = new Map(manifest.map((p) => [p.id, p.sourceId]));
  const index = new Map(parts.map((p, i) => [p.id, i]));
  // A region with its own structures marks only those, as /api/live/prompt names only them for the region
  const kinds = new Map(marks.filter((m) => !context.length || context.includes(m.id)).map((m) => [m.id, m.kind]));
  const items = [], seen = new Set();
  // A mark the body pack does not name is dropped, so a wrong id lights nothing instead of a random part
  for (const id of [...context, ...kinds.keys()]) {
    const i = index.get(source.get(id));
    if (i === undefined || seen.has(i)) continue;
    seen.add(i);
    items.push({index: i, id, kind: kinds.get(id) ?? null});
  }
  let box = null;
  for (const {index: i} of items) {
    const [lo, hi] = parts[i].bounds;
    box = box ? [box[0].map((v, k) => Math.min(v, lo[k])), box[1].map((v, k) => Math.max(v, hi[k]))] : [lo.slice(), hi.slice()];
  }
  return {items, box};
}
