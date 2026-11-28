// Mirrors docs/CONTRACTS.md "Pictures and 3D pipeline" (D-014) and "Checked pictures and
// estimated depth" (D-016); change both together. The D-016 fields are optional because a
// backend still on D-014 code omits them entirely.

export type PictureKind = "diagram" | "drawing" | "chart" | "map";
export const PICTURE_KINDS: PictureKind[] = ["diagram", "drawing", "chart", "map"];

export interface Picture {
  id: string;
  kind: PictureKind;
  request: string;
  labels: boolean;
  language: string;
  photo: boolean;
  make_3d: boolean;
  structures: string[];
  purpose: string;
  view?: PictureView;
  // Id of the front picture this one is the side view of; such a picture is never built in 3D.
  side_of?: string | null;
}

export type PictureView = "front" | "side";

export interface Plan {
  topic: string;
  mock: boolean;
  pictures: Picture[];
}

export type PictureState = "queued" | "drawing" | "checking" | "building_3d" | "done" | "error";

export interface Verdict {
  ok: boolean;
  usable: boolean;
  present: string[];
  missing: string[];
  note: string;
  mock: boolean;
}

export type LayoutSource = "gemini" | "side_view" | "gemini+side_view";

export interface LayoutPart {
  name: string;
  // Back (-1) to front (+1).
  z: number;
  depth: number;
  form: "solid" | "sheet" | "cord";
  attached_to: string[];
  source: "gemini" | "side_view";
  // What the part is made of, estimated by Gemini; only picks its colour in 3D (D-018).
  tissue?: string;
}

export interface Layout {
  source: LayoutSource;
  estimated: boolean;
  side_anterior: "left" | "right" | null;
  parts: LayoutPart[];
  // Part names the user's question is about (D-018); absent when none.
  focus?: string[];
}

export type Vec3 = [number, number, number];

export interface Part {
  id: string;
  name: string;
  label: string;
  color: string;
  kind: "region" | "tube";
  centroid: Vec3;
  bbox: [Vec3, Vec3];
}

export interface PictureStatus {
  id: string;
  kind: string;
  request: string;
  purpose: string;
  make_3d: boolean;
  status: PictureState;
  svg_id: string;
  svg_url: string | null;
  photo_url: string | null;
  glb_url: string | null;
  manifest: Part[] | null;
  error: string | null;
  mock: boolean;
  cached: boolean;
  started_at: number | null;
  timings: { draw_s: number | null; check_s?: number | null; build_s: number | null; total_s: number | null };
  check?: Verdict | null;
  layout?: Layout | null;
}

export interface Job {
  job_id: string;
  status: "running" | "done";
  pictures: PictureStatus[];
}

export interface ModelResult {
  glb_url: string;
  manifest: Part[];
}

export interface Health {
  ok: boolean;
  mock_f13: boolean;
  mock_planner: boolean;
  mock_layout?: boolean;
}

export const MAX_REQUEST_CHARS = 400;
export const MAX_TEXT_CHARS = 500;
export const THICKNESS_MIN = 0.2;
export const THICKNESS_MAX = 3.0;
