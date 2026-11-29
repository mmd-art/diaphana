// The stage's calls to the server. Each one is optional: without the route the stage still works on the
// plain rules of body3d/findings.js and on labelled samples (docs/CONTRACTS.md).
import { summaryFrom, type Summary } from "./summary";
import { sourcesOf, type BoardStep, type Source } from "./visit";

/** `label` is the route's name for it, kept when given: for the lumbar spine it says the level ("L4-L5 disc"). */
export interface RouteMark { id: string; kind: "damaged" | "important"; note: string; label?: string }

/** What POST /api/live/prompt found in the transcript so far (docs/CONTRACTS.md "Transcript to the structures to point at"). */
export interface RouteFindings {
  /** Where the marks are: a region of regions.json, "body" for anywhere on the whole body (D-026), or "" when nothing was named. Read from the answer: it can differ from what was asked. */
  region: string;
  /** The manifest the ids come from: "knee" or "body". */
  pack: string;
  marks: RouteMark[];
  facts: { head: string; body: string }[];
  /** The structures to keep visible, faded, around the marks. */
  context: string[];
  /** "gemini", or "sample" when the server has no key and used its word rules. */
  source: string;
  /** Someone told how the injury happened: the cue for stage 0 (D-032). `text` is their sentence, `trigger` what the chapter has a sentence for, or null. */
  cause: { trigger: string | null; text: string } | null;
  /** The doctor has turned to what will be done: the cue to open the treatment part by voice (D-028). `text` is the sentence that told it. */
  treatment: { kind: "surgery" | "rehabilitation" | "other"; graft: "hamstring" | "patellar-tendon" | null; text: string } | null;
  /** What the last sentence is about: the live visit follows it between its two parts. null for anything else. */
  topic: "problem" | "treatment" | null;
  /** The transcript this answer read, set by the stage: what is acted on once per answer is keyed on it. */
  heard?: string;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

function treatmentOf(v: unknown): RouteFindings["treatment"] {
  const t = (v ?? {}) as Record<string, unknown>, text = str(t.text);
  if (!text || (t.kind !== "surgery" && t.kind !== "rehabilitation" && t.kind !== "other")) return null;
  return { kind: t.kind, graft: t.graft === "hamstring" || t.graft === "patellar-tendon" ? t.graft : null, text };
}

/** Reads the route's answer defensively: a field of the wrong kind is dropped, never passed on. */
export function parseRouteFindings(json: unknown): RouteFindings {
  const j = (json ?? {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  return {
    region: str(j.region),
    pack: str(j.pack),
    marks: list(j.marks).filter((m) => str(m?.id)).map((m) => ({ id: str(m.id), kind: m.kind === "important" ? "important" : "damaged", note: str(m.note), ...(str(m.label) ? { label: str(m.label) } : {}) })),
    facts: list(j.facts).map((f) => ({ head: str(f?.head), body: str(f?.body) })).filter((f) => f.head),
    context: (Array.isArray(j.context) ? j.context : []).filter((id): id is string => typeof id === "string"),
    source: str(j.source),
    cause: str((j.cause as Record<string, unknown> | null)?.text) ? { trigger: str((j.cause as Record<string, unknown>).trigger) || null, text: str((j.cause as Record<string, unknown>).text) } : null,
    treatment: treatmentOf(j.treatment),
    topic: j.topic === "problem" || j.topic === "treatment" ? j.topic : null,
  };
}

/** null when the route is not reachable or fails: the stage then works on the plain rules alone. */
export async function routeFindings(visitId: string, transcript: string, region: string, signal?: AbortSignal): Promise<RouteFindings | null> {
  try {
    const res = await fetch("/api/live/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitId, transcript, region, level: "adult", language: "en" }),
      signal,
    });
    return res.ok ? parseRouteFindings(await res.json()) : null;
  } catch {
    return null;
  }
}

/**
 * The sourced sentences of how it happened (D-032, docs/CONTRACTS.md "Treatment scripts"): the one for the
 * trigger that was told, then what holds for every injury. Empty when the route does not answer: the
 * movement then plays without words, never with words of our own.
 */
export async function howItHappened(trigger: string | null, signal?: AbortSignal): Promise<BoardStep[]> {
  try {
    const res = await fetch(`/api/treatments?pack=knee&chapter=how-it-happened${trigger ? `&trigger=${encodeURIComponent(trigger)}` : ""}`, { signal });
    if (!res.ok) return [];
    const steps = ((await res.json()) as { steps?: unknown }).steps;
    return (Array.isArray(steps) ? (steps as Record<string, unknown>[]) : [])
      .map((s) => ({ text: str(s?.text), partIds: (Array.isArray(s?.partIds) ? s.partIds : []).filter((id): id is string => typeof id === "string") }))
      .filter((s) => s.text);
  } catch {
    return [];
  }
}

const post = (url: string, body: unknown, signal?: AbortSignal) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });

/** The visit as the summary needs it: the whole transcript, and its sentences with their times. */
export interface VisitSaid { visitId: string; transcript: string; region: string; segments?: { t: number; text: string }[] }

/**
 * The visit in plain words: POST /api/live/summary. The route reads the latest transcript call of the
 * visit, and the last one of the live phase may have been cut short by "Finish visit", so the whole
 * transcript is sent once more first, now with its times, which lets the summary say when a topic was
 * spoken. null without a model key (the summary route would answer 503) or when either call fails: the
 * report then falls back to what it already has.
 */
export async function summaryFor(visit: VisitSaid, signal?: AbortSignal): Promise<Summary | null> {
  try {
    const told = await post("/api/live/prompt", { visitId: visit.visitId, transcript: visit.transcript, region: visit.region, level: "adult", language: "en", ...(visit.segments ? { segments: visit.segments } : {}) }, signal);
    if (!told.ok || parseRouteFindings(await told.json()).source !== "gemini") return null;
    const res = await post("/api/live/summary", { visitId: visit.visitId, level: "adult", language: "en" }, signal);
    return res.ok ? summaryFrom(await res.json()) : null;
  } catch {
    return null;
  }
}

export interface AnswerJson {
  head: string;
  body: string;
  askDoctor: boolean;
  /** The structure the answer is about, by its manifest id, or "". */
  partId: string;
  /** The answer drawn step by step, when the route did (2 to 4 steps); null when it left the board out. */
  board: { headline: string; steps: BoardStep[] } | null;
  sources: Source[];
  speech?: string;
}

/** Reads the route's board defensively: fewer than two usable steps is no board, as the contract says. */
export function boardFrom(json: unknown): AnswerJson["board"] {
  const j = (json ?? {}) as Record<string, unknown>;
  const steps = (Array.isArray(j.steps) ? (j.steps as Record<string, unknown>[]) : [])
    .map((x) => ({ text: str(x?.text).replace(/\s+/g, " ").trim().slice(0, 200), partIds: (Array.isArray(x?.partIds) ? x.partIds : []).filter((id): id is string => typeof id === "string") }))
    .filter((x) => x.text)
    .slice(0, 4);
  return steps.length >= 2 ? { headline: str(j.headline).trim().slice(0, 80), steps } : null;
}

/** The model and its source search take up to about 35 s on the server; past this the question is asked once more (D-042). */
const ANSWER_MS = 45_000;

/**
 * POST /api/live/answer, grounded on the server in what the prompt route was told for this visit id.
 * null when the route is not reachable, has no key or does not know the visit: the caller then falls back
 * to the labelled sample.
 */
export async function answerFor(visitId: string, question: string, partId: string | null = null, voiceSignal?: AbortSignal): Promise<AnswerJson | null> {
  try {
    const timeout = AbortSignal.timeout(ANSWER_MS);
    const res = await post(voiceSignal ? "/api/assistant" : "/api/live/answer", { visitId, question, partId, level: "adult", language: "en" },
      voiceSignal ? AbortSignal.any([voiceSignal, timeout]) : timeout);
    if (!res.ok) return null;
    const j = (await res.json()) as Record<string, unknown>;
    const part = str(j.partId);
    const body = str(j.body);
    return body ? {
      head: str(j.head), body, askDoctor: j.askDoctor === true, partId: part === "none" ? "" : part,
      board: j.askDoctor === true ? null : boardFrom(j.board), sources: sourcesOf(j.sources),
      ...(voiceSignal ? { speech: str(j.speech) } : {}),
    } : null;
  } catch {
    return null;
  }
}

/**
 * GET /api/sources: a few patient pages about the diagnosis from the agreed medical sites. Empty when the
 * route has none, has no key for this diagnosis, or is not reachable: the answers then carry no links.
 */
export async function sourcesFor(diagnosis: string, signal?: AbortSignal): Promise<Source[]> {
  if (!diagnosis) return [];
  try {
    const res = await fetch(`/api/sources?diagnosis=${encodeURIComponent(diagnosis.slice(0, 200))}`, { signal });
    return res.ok ? sourcesOf(await res.json()) : [];
  } catch {
    return [];
  }
}
