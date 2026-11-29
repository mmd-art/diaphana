/**
 * Three questions the slide that is up raises, from POST /api/takehome/suggest (captain, 2026-11-29). Asked
 * once per slide and kept per slide id; a failed ask is kept as a failure too, so the templates stay and the
 * model is not asked again for that slide.
 */
export interface SlideText { headline: string; steps: string[] }

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export function suggestionCache(fetcher: Fetcher = (url, init) => fetch(url, init)) {
  const done = new Map<string, string[] | null>();
  const asking = new Map<string, Promise<string[] | null>>();
  const ask = async (visitId: string, slide: SlideText, asked: readonly string[]): Promise<string[] | null> => {
    try {
      const res = await fetcher("/api/takehome/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visitId, slide, asked }),
      });
      if (!res.ok) return null;
      const out = (await res.json()) as { questions?: unknown };
      const questions = Array.isArray(out.questions) ? out.questions.filter((q): q is string => typeof q === "string" && q.trim() !== "").slice(0, 3) : [];
      return questions.length ? questions : null;
    } catch {
      return null;
    }
  };
  return {
    /** What is known for this slide: its questions, null when the ask failed, undefined while unasked or asking. */
    peek: (id: string) => done.get(id),
    /** Asks for this slide unless it was asked already; resolves to the same answer for every caller. */
    get(id: string, visitId: string, slide: SlideText, asked: readonly string[]): Promise<string[] | null> {
      if (done.has(id)) return Promise.resolve(done.get(id)!);
      let pending = asking.get(id);
      if (!pending) {
        pending = ask(visitId, slide, asked).then((q) => {
          done.set(id, q);
          asking.delete(id);
          return q;
        });
        asking.set(id, pending);
      }
      return pending;
    },
  };
}
