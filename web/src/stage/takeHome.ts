// The patient's address of a visit (Artem's bug, 2026-11-29): the take-home lived only in the doctor's tab, so
// the same address opened on a phone landed on the menu. The stage now saves what the take-home is drawn from
// when the visit is finished, and `?visit=<visitId>` brings it back on any device once the code is entered
// (server/routes/takehome.mjs). The code goes in a request body, never in the address.
import type { RouteFindings } from "./api";
import type { MriRead } from "./mri";
import type { Choice } from "./treatment";
import type { Trigger } from "./liveAnimation";
import type { Visit } from "./visit";

/** What the take-home is drawn from: the doctor's side of the visit, as it stood when the visit was finished. */
export interface TakeHome<Turn = unknown> {
  visit: Visit;
  route: RouteFindings | null;
  choice: Choice | null;
  /** Every option named in the visit, in the order discussed, `choice` being the last; absent in older saves (spine/useSpineVisit.ts). */
  choices?: Choice[];
  turns: Turn[];
  mriRead: MriRead | null;
  trigger: Trigger | null;
}

const VISIT_ID = /^stage-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The visit the address asks for, or null when it asks for none (or for something that is not a visit). */
export function visitInAddress(search: string, parameter: "visit" | "activity" = "visit"): string | null {
  const id = new URLSearchParams(search).get(parameter);
  return id && VISIT_ID.test(id) ? id : null;
}

/** The same address with the visit put in, or taken out with null; every other parameter (?demo) stays. */
export function addressWith(href: string, visitId: string | null): string {
  const url = new URL(href);
  if (visitId) url.searchParams.set("visit", visitId);
  else url.searchParams.delete("visit");
  return url.pathname + url.search + url.hash;
}

type VisitError = { error: string; code?: string };
type Handover = { sample: true } | { phone: string };

async function request<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T | VisitError> {
  try {
    const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    const result = await response.json();
    if (!response.ok) return { error: result.error?.message ?? "The visit could not be opened. Try again.", code: result.error?.code };
    if (result.ok === false) return { error: "That SMS code is not right. Check the message and try again." };
    return result as T;
  } catch {
    return { error: "The visit service could not be reached. Try again." };
  }
}

/**
 * Saves the take-home under the visit. The first save hands back the visit's write token, which only this
 * browser holds: every later save of the same visit needs it (server/routes/takehome.mjs); the patient's PIN
 * and SMS code never write.
 */
export const saveTakeHome = <Turn>(visitId: string, saveKey: string, handover: Handover, takeHome: TakeHome<Turn>, writeToken: string | null = null) =>
  request<{ accessPin: string; writeToken?: string }>("/api/takehome", { visitId, saveKey, ...handover, takeHome, ...(writeToken ? { writeToken } : {}) });

export const startTakeHome = (visitId: string, accessPin: string) =>
  request<{ sent: true } | { opened: true }>("/api/verify/start", { visitId, accessPin });

export const checkTakeHome = (visitId: string, code: string) =>
  request<{ ok: true }>("/api/verify/check", { visitId, code });

export const openTakeHome = <Turn>(visitId: string, signal?: AbortSignal) =>
  request<{ takeHome: TakeHome<Turn> }>("/api/takehome/open", { visitId }, signal);
