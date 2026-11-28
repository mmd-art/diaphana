import type { LibraryEntry, Script } from "../../stage/library";
import type { Explainer } from "../../stage/board";
import type { Patient } from "../../stage/profile";
import type { Finding } from "../../stage/visit";
import { STEPS } from "./script";

export const FRACTURE_ID = "tibial-shaft-fracture";
export const tibiaFinding: Finding = {
  id: "left_tibia", pack: "body", label: "Left tibia", kind: "damaged", note: STEPS[0].text,
};
export const tibiaPatient: Patient = {
  id: "sample-left-shin", regionId: "left-shin", mriBase: "", drawing: true,
  name: "Alex", age: 36, side: "left", region: "shin", caseLabel: "Left shin", sample: true,
  problems: [{ id: FRACTURE_ID, title: "Shinbone fracture", detail: "Left tibial shaft" }],
  intake: [{ label: "Visit", value: "Fracture treatment" }],
};

function script(start: number, end: number): Script {
  const steps = STEPS.slice(start, end).map(s => ({
    id: s.id, text: s.text, partIds: ["left_tibia"], actions: [],
    claims: [{ id: s.id, ...s.claim.source, title: s.claim.source.publisher, year: null, quote: s.claim.quote }],
    variant: null, varies: null,
  }));
  return { steps, shots: steps.map((_, index) => ({ index, view: "stage", mode: "healthy" })) };
}

export const tibiaEntry: LibraryEntry = {
  id: FRACTURE_ID, region: "shin", owner: "Artem",
  words: /\b(?:tibi(?:al|a)|shin(?:bone)?)\b[^.!?]{0,26}\b(?:fracture\w*|brok\w*)\b|\b(?:fracture\w*|brok\w*)\b[^.!?]{0,30}\b(?:tibi(?:al|a)|shin(?:bone)?)\b/i,
  parts: ["left_tibia"],
  problem: async () => script(0, 2),
  treatment: async () => ({ choice: { treatment: "tibial-nail", variant: null, heard: null }, script: script(2, 4) }),
};

// A right-sided, distal or plateau injury must not play this left midshaft illustration.
export function namesLeftShaft(sentence: string) {
  return /\bleft\b/i.test(sentence) && /\b(?:shaft|midshaft|mid-shaft|middle)\b/i.test(sentence)
    && !/\b(right|no|without|suspected|possible|plateau|distal|proximal|negative)\b|\bnot\b/i.test(sentence)
    && tibiaEntry.words.test(sentence);
}

export function fractureBoard(treatment: boolean): Explainer {
  return { key: treatment ? "shin-fixation" : "shin-fracture",
    title: treatment ? "The treatment" : "The problem",
    headline: treatment ? "How the nail holds the shinbone" : "Where the shinbone broke",
    steps: script(treatment ? 2 : 0, treatment ? 4 : 2).steps.map(s => ({ text: s.text, partIds: s.partIds })),
    partIds: ["left_tibia"], source: "answer", askDoctor: false };
}

export function readReplay(search: URLSearchParams) {
  if (search.get("demo") !== "tibial-shaft") return null;
  const index = STEPS.findIndex(s => s.id === search.get("replay"));
  return { index, generic: search.get("illustration") === "1" };
}
export function replayUrl(at: number, sample: boolean) {
  const u = new URL(window.location.href);
  u.search = ""; u.hash = "";
  u.searchParams.set("demo", "tibial-shaft");
  u.searchParams.set("replay", STEPS[at].id);
  if (!sample) u.searchParams.set("illustration", "1");
  return u.href;
}
