// The library of explanations (D-037): each entry is one problem and its treatment as ready-made animations,
// played on the one stage with the same controls (the whole person, the zoom to the region, Show the
// problem, Next: treatment). The live visit picks the entry from the patient's region, their findings and
// what the doctor says; it never makes one up (D-033). Other lanes add an entry here: a region, what points
// to it, and two players that hand back the steps of a script (D-029) and how each step is shown.
import { tibiaEntry } from "../body3d/tibia/entry";
import { ACL, problemShots, problemSteps, treatmentShots, treatmentToPlay, type Shot, type Trigger } from "./liveAnimation";
import { treatmentFor, type Choice, type Step } from "./treatment";

/** A part of an entry ready to walk through: the script's steps and the shots made of them. */
export interface Script { steps: Step[]; shots: Shot[] }

export interface LibraryEntry {
  id: string;
  /** The region of the body it explains, as the patient's case names it (profile.ts). */
  region: string;
  /** Who keeps its animations: ask them before changing it. */
  owner: string;
  /** Words in the doctor's talk that point to it. */
  words: RegExp;
  /** Structures (by the pack's ids) whose finding points to it. */
  parts: readonly string[];
  /** The problem, step by step. `trigger` is how the injury happened, when the doctor has said it. */
  problem: (heard: { trigger: Trigger | null }) => Promise<Script>;
  /** The treatment the doctor named, or the entry's own, step by step; with the choice it plays. */
  treatment: (named: Choice | null) => Promise<{ choice: Choice; script: Script }>;
}

/** #1, ACL tear -> reconstruction: Vitor's chapters and treatment script, the knee drag torn and held. */
const ACL_TEAR: LibraryEntry = {
  id: "acl-tear",
  region: "knee",
  owner: "Vitor (scripts), Philipp (stage)",
  words: /\b(acl|anterior cruciate|cruciate ligament)\b/i,
  parts: [ACL],
  problem: async ({ trigger }) => {
    const steps = await problemSteps(trigger);
    return { steps, shots: problemShots(steps) };
  },
  treatment: async (named) => {
    const choice = treatmentToPlay(named);
    const steps = (await treatmentFor(choice))?.steps ?? [];
    return { choice, script: { steps, shots: treatmentShots(steps) } };
  },
};

export const LIBRARY: readonly LibraryEntry[] = [ACL_TEAR, tibiaEntry];

/**
 * The entry this visit is about: of the entries for the patient's region, the one their findings and the
 * doctor's words point to most, a finding counting twice. Null when nothing points to any: the stage then
 * shows its own movement of what is damaged.
 */
export function entryFor(input: { region: string | null; said: string; findings: readonly string[] }, library: readonly LibraryEntry[] = LIBRARY): LibraryEntry | null {
  let best: { entry: LibraryEntry; score: number } | null = null;
  for (const entry of library) {
    if (input.region && entry.region !== input.region) continue;
    const score = 2 * entry.parts.filter((id) => input.findings.includes(id)).length + (entry.words.test(input.said) ? 1 : 0);
    if (score > 0 && (!best || score > best.score)) best = { entry, score };
  }
  return best?.entry ?? null;
}
