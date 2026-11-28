import type { ImplantAsk } from "../implants";
import { CALIBRATION, INJURY_BUCKLE_LIMIT, MODES, type KneeMode } from "./drag";
import { replayPlan, type SessionEvent } from "./session";

export interface MovementMemory {
  events: SessionEvent[];
  mode: KneeMode;
  onChange?: () => void;
}

// A share contains only mode changes, elapsed time and joint poses. The fragment stays in the browser.
// A version and an event count let an old phone tab reject an incomplete or incompatible link.
export const MAX_EVENTS = 720;
const HEADER = 3;
const DRAG_ROW = 9;
const INJURY_ROW = 11;
const LIMIT = CALIBRATION.clamps;
const SCALE = 32767;
const unit = (value: number, limit: number) => Math.round(Math.max(-1, Math.min(1, value / limit)) * SCALE);

export function encodeMovement(events: readonly SessionEvent[]): string | null {
  const motion = events.filter(e => e.kind === "mode" || e.kind === "pose");
  if (motion.length > MAX_EVENTS || !motion.some(e => e.kind === "pose")) return null;
  const injury = motion.some(e => e.kind === "pose" && e.pose.buckle);
  const row = injury ? INJURY_ROW : DRAG_ROW;
  const data = new Uint8Array(HEADER + row * motion.length);
  const view = new DataView(data.buffer);
  view.setUint8(0, injury ? 2 : 1);
  view.setUint16(1, motion.length);
  let previous = 0;
  replayPlan(motion).forEach((event, i) => {
    const offset = HEADER + row * i;
    const time = Math.round(event.at * 1000);
    view.setUint16(offset, time - previous);
    previous = time;
    if (event.kind === "mode") {
      view.setUint8(offset + 2, MODES.indexOf(event.mode));
    } else if (event.kind === "pose") {
      view.setUint8(offset + 2, 3);
      view.setInt16(offset + 3, unit(event.pose.slide, LIMIT.forward));
      view.setInt16(offset + 5, unit(event.pose.twist, LIMIT.twist));
      view.setInt16(offset + 7, unit(event.pose.bend, LIMIT.bend));
      if (injury) view.setInt16(offset + 9, unit(event.pose.buckle ?? 0, INJURY_BUCKLE_LIMIT));
    }
  });
  return btoa(String.fromCharCode(...data)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function decodeMovement(code: string): SessionEvent[] | null {
  if (code.length > Math.ceil((HEADER + INJURY_ROW * MAX_EVENTS) * 4 / 3) || !/^[a-zA-Z0-9_-]+$/.test(code)) return null;
  let data: Uint8Array;
  try { data = Uint8Array.from(atob(code.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0)); }
  catch { return null; }
  const view = new DataView(data.buffer);
  if (data.length < HEADER || (data[0] !== 1 && data[0] !== 2)) return null;
  const row = data[0] === 2 ? INJURY_ROW : DRAG_ROW;
  const count = view.getUint16(1);
  if (count > MAX_EVENTS || data.length !== HEADER + row * count) return null;
  const plan: SessionEvent[] = [];
  let elapsedMs = 0;
  for (let offset = HEADER; offset < data.length; offset += row) {
    const dt = view.getUint16(offset);
    if (dt > 1201) return null;
    elapsedMs += dt;
    const at = elapsedMs / 1000;
    const kind = data[offset + 2];
    if (kind < MODES.length) {
      plan.push({ at, kind: "mode", mode: MODES[kind] });
    } else if (kind === 3) {
      const slide = view.getInt16(offset + 3), twist = view.getInt16(offset + 5), bend = view.getInt16(offset + 7);
      const buckle = row === INJURY_ROW ? view.getInt16(offset + 9) : 0;
      if (slide === -32768 || twist < 0 || bend < 0 || buckle < 0) return null;
      plan.push({ at, kind: "pose", pose: {
        slide: slide / SCALE * LIMIT.forward,
        twist: twist / SCALE * LIMIT.twist,
        bend: bend / SCALE * LIMIT.bend,
        ...(buckle ? { buckle: buckle / SCALE * INJURY_BUCKLE_LIMIT } : {}),
      } });
    } else return null;
  }
  return plan.some(e => e.kind === "pose") ? plan : null;
}

/** Only the hardware shown in the visit is included in its replay. */
export const FIXATION = ["femur-button", "femur-screw", "tibia-screw"] as const;
export function fixationForReplay(value: string): ImplantAsk[] {
  const devices: ImplantAsk[] = [];
  for (const id of FIXATION) {
    if (!value.split(",").includes(id)) continue;
    const bone = id === "tibia-screw" ? "tibia" : "femur";
    devices.push({ id: bone + "-tunnel", kind: "tunnel", bone });
    devices.push({ id, kind: id === "femur-button" ? "button" : "screw", bone });
  }
  return devices;
}

export function patientMovementLink(events: readonly SessionEvent[], side: "left" | "right", origin: string, implants: readonly ImplantAsk[] = []) {
  const code = encodeMovement(events);
  if (!code) return null;
  const link = new URL("/atlas/", origin);
  link.searchParams.set("side", side);
  link.searchParams.set("movement", "1");
  link.searchParams.set("embed", "1");
  const fragment = new URLSearchParams({ replay: code });
  const hardware = FIXATION.filter(id => implants.some(implant => id === implant.bone + "-" + implant.kind));
  if (hardware.length) fragment.set("fixation", hardware.join(","));
  link.hash = fragment.toString();
  return link.href;
}
