// Part names ↔ heart.json groups. Pure data and string matching, so it runs in tests without WebGL.
// Every name and label here is ported from prototype/index.html (F13MAP, f13Id, NAMES.adult);
// none is new anatomy (AGENTS.md: never invent anatomy labels).

export type GroupId =
  | "muscle" | "ra" | "la" | "rv" | "lv" | "mv" | "tv" | "av" | "pvalve"
  | "cor" | "cx" | "rca" | "veins" | "aorta" | "pa" | "pv" | "svc";

export const GROUP_IDS: readonly GroupId[] = [
  "muscle", "ra", "la", "rv", "lv", "mv", "tv", "av", "pvalve",
  "cor", "cx", "rca", "veins", "aorta", "pa", "pv", "svc",
];

// The prototype's adult names; the plainer levels belong to the explanation text, not to the 3D view.
export const GROUP_LABEL: Record<GroupId, string> = {
  svc: "Superior vena cava", pv: "Pulmonary veins", muscle: "Heart muscle",
  ra: "Right atrium", la: "Left atrium", rv: "Right ventricle", lv: "Left ventricle",
  tv: "Tricuspid valve", mv: "Mitral valve", aorta: "Aorta", pa: "Pulmonary artery",
  cor: "Left coronary artery", av: "Aortic valve", pvalve: "Pulmonary valve",
  cx: "Circumflex artery", rca: "Right coronary artery", veins: "Cardiac veins",
};

// F13 part ids as the prototype reads them from `data-part` (Q-001).
const F13_TO_GROUP: Record<string, GroupId> = {
  "left-atrium": "la", "right-atrium": "ra", "left-ventricle": "lv", "right-ventricle": "rv",
  "aorta": "aorta", "pulmonary-artery": "pa", "pulmonary-vein": "pv", "superior-vena-cava": "svc",
  "bicuspid-valve": "mv", "mitral-valve": "mv", "tricuspid-valve": "tv", "aortic-valve": "av",
  "pulmonary-valve": "pvalve", "heart-muscle": "muscle", "myocardium": "muscle", "septum": "muscle",
};

/** Lower-case, words joined by "-": "Left atrium", "left_atrium" and "left-atrium" all meet here. */
export function slug(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// The labels double as names, so a group's own label always finds it (taps round-trip through it).
const LABEL_TO_GROUP: Record<string, GroupId> = Object.fromEntries(
  GROUP_IDS.map((id) => [slug(GROUP_LABEL[id]), id]),
) as Record<string, GroupId>;

/** The name a tap reports for a group: the F13 id where the prototype has one, else the label's slug. */
export function partName(id: GroupId): string {
  const f13 = Object.keys(F13_TO_GROUP).find((k) => F13_TO_GROUP[k] === id);
  return f13 ?? slug(GROUP_LABEL[id]);
}

/** Atlas mesh names per group, as heart.json lists them. */
export type AtlasNames = Partial<Record<GroupId, readonly string[]>>;

/**
 * Groups for a part name: an F13 id ("left-atrium"), an anatomy concept name ("Mitral valve")
 * or a BodyParts3D mesh name ("Wall of left atrium"). Empty when nothing matches (CONTRACTS.md).
 */
export function findStructure(name: string, atlas: AtlasNames = {}): GroupId[] {
  const s = slug(name);
  if (!s) return [];
  const direct = F13_TO_GROUP[s] ?? LABEL_TO_GROUP[s] ?? (s.endsWith("s") ? F13_TO_GROUP[s.slice(0, -1)] : undefined);
  if (direct) return [direct];
  const exact = GROUP_IDS.filter((id) => (atlas[id] ?? []).some((mesh) => slug(mesh) === s));
  if (exact.length) return exact;
  // The prototype's fallbacks for F13's many coronary branch names, in its order. They are written
  // for arteries, so veins ("coronary sinus") and the septum are kept out of them.
  if (!/vein|sinus|septum/.test(s)) {
    if (/circumflex/.test(s)) return ["cx"];
    if (/right-coronary|posterior-descending|marginal/.test(s)) return ["rca"];
    if (/coronary|anterior-descending|interventricular/.test(s)) return ["cor"];
  }
  // Last resort: the atlas's own mesh names, whole words only, so "atrium" never hits "atrial".
  const words = new RegExp(`(^|-)${s}(-|$)`); // a slug holds only [a-z0-9-], nothing to escape
  return GROUP_IDS.filter((id) => (atlas[id] ?? []).some((mesh) => words.test(slug(mesh))));
}
