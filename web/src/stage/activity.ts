export type VisitActivity = { type: "open" | "tap"; detail: string; at: string };

const storageKey = (visitId: string) => `diaphana:visit-activity:v1:${visitId}`;

async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function rememberVisitActivity(visitId: string, writeToken: string): Promise<string | null> {
  try {
    const hash = await sha256(writeToken);
    const token = await sha256(`${storageKey(visitId)}:${hash}`);
    localStorage.setItem(storageKey(visitId), token);
    return `?activity=${encodeURIComponent(visitId)}`;
  } catch {
    return null;
  }
}

export function recordVisitActivity(visitId: string, detail?: string) {
  void fetch("/api/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(detail ? { visitId, type: "tap", detail } : { visitId, type: "open" }),
    keepalive: true,
  }).catch(() => undefined);
}

export async function readVisitActivity(visitId: string, signal: AbortSignal): Promise<VisitActivity[] | "locked" | "unavailable"> {
  try {
    const token = localStorage.getItem(storageKey(visitId));
    if (!token) return "locked";
    const response = await fetch(`/api/events?visitId=${encodeURIComponent(visitId)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    });
    if (response.status === 403) return "locked";
    if (!response.ok) return "unavailable";
    const events: VisitActivity[] = await response.json();
    return events.filter(({ type }) => type === "open" || type === "tap");
  } catch {
    return "unavailable";
  }
}
