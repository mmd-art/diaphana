// What the doctor did on the drag page, in order: which part they made current, each sentence (pinned to the
// part current when it was said, D-025), the knee's mode, and the lower leg's pose while it moved. The same
// list drives Replay, which plays it back at the pace it happened, with long pauses shortened.
import { REST, type KneeMode, type Pose } from "./drag";

export type SessionEvent =
  | { at: number; kind: "select"; part: string | null }
  | { at: number; kind: "say"; part: string | null; text: string }
  | { at: number; kind: "mode"; mode: KneeMode }
  | { at: number; kind: "pose"; pose: Pose };

/** Poses are kept at most this often while the shin moves, in seconds. */
export const POSE_EVERY = 1 / 30;
/** In a replay, no pause lasts longer than this, in seconds. */
export const REPLAY_MAX_GAP = 1.2;
/** A replay starts this long after the button is pressed, so the first thing is seen arriving. */
export const REPLAY_LEAD = 0.4;

const same = (a: Pose, b: Pose) => a.slide === b.slide && a.twist === b.twist && a.bend === b.bend && (a.buckle ?? 0) === (b.buckle ?? 0);

/**
 * The list with one more pose. A pose closer than POSE_EVERY to the last one is skipped, unless it is the
 * shin coming to rest, which is always kept so a replay ends each drag where the doctor's ended.
 */
export function addPose(events: readonly SessionEvent[], at: number, pose: Pose): SessionEvent[] {
  let last: Extract<SessionEvent, { kind: "pose" }> | undefined;
  for (let i = events.length - 1; i >= 0 && !last; i--) {
    const e = events[i];
    if (e.kind === "pose") last = e;
  }
  if (last && same(last.pose, pose)) return events as SessionEvent[];
  if (!last && same(pose, REST)) return events as SessionEvent[];
  if (last && at - last.at < POSE_EVERY && !same(pose, REST)) return events as SessionEvent[];
  return [...events, { at, kind: "pose", pose: { ...pose } }];
}

export interface PinGroup { part: string | null; sentences: { at: number; text: string }[] }

/** The sentences grouped by the part they are pinned to, parts in the order they were first talked about. */
export function pinnedByPart(events: readonly SessionEvent[]): PinGroup[] {
  const groups: PinGroup[] = [];
  for (const e of events) {
    if (e.kind !== "say") continue;
    let g = groups.find((x) => x.part === e.part);
    if (!g) groups.push((g = { part: e.part, sentences: [] }));
    g.sentences.push({ at: e.at, text: e.text });
  }
  return groups;
}

/** The same events on the replay's clock: starting just after zero, with long pauses cut short. */
export function replayPlan(events: readonly SessionEvent[]): SessionEvent[] {
  const sorted = [...events].sort((a, b) => a.at - b.at);
  const out: SessionEvent[] = [];
  let clock = REPLAY_LEAD, prev: number | null = null;
  for (const e of sorted) {
    if (prev !== null) clock += Math.min(REPLAY_MAX_GAP, e.at - prev);
    prev = e.at;
    out.push({ ...e, at: clock });
  }
  return out;
}

export function replaySeconds(plan: readonly SessionEvent[]): number {
  return plan.length ? plan[plan.length - 1].at + 0.6 : 0;
}

export interface ReplayState {
  part: string | null;
  mode: KneeMode;
  pose: Pose;
  /** How many of the sentences have been said by now. */
  said: number;
}

/** Where a replay stands at `t` seconds: the latest part and mode, the pose between its two nearest samples. */
export function replayAt(plan: readonly SessionEvent[], t: number, start: { part: string | null; mode: KneeMode }): ReplayState {
  let part = start.part, mode = start.mode, said = 0;
  let before: { at: number; pose: Pose } = { at: 0, pose: REST }, after: { at: number; pose: Pose } | null = null;
  for (const e of plan) {
    if (e.at > t) {
      if (e.kind === "pose" && !after) after = e;
      continue;
    }
    if (e.kind === "select") part = e.part;
    else if (e.kind === "mode") mode = e.mode;
    else if (e.kind === "say") said++;
    else before = e;
  }
  let pose = before.pose;
  if (after && after.at > before.at) {
    const u = (t - before.at) / (after.at - before.at);
    pose = {
      slide: before.pose.slide + u * (after.pose.slide - before.pose.slide),
      twist: before.pose.twist + u * (after.pose.twist - before.pose.twist),
      bend: before.pose.bend + u * (after.pose.bend - before.pose.bend),
    };
    if (before.pose.buckle !== undefined || after.pose.buckle !== undefined) {
      const start = before.pose.buckle ?? 0;
      pose.buckle = start + u * ((after.pose.buckle ?? 0) - start);
    }
  }
  return { part, mode, pose, said };
}
