import { describe, expect, it, vi } from "vitest";
import { suggestionCache } from "./suggest";

const slide = { headline: "Your ACL is torn", steps: ["The ligament in the middle of the knee is torn."] };
const answer = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe("suggestionCache", () => {
  it("asks once per slide id and hands every caller the same questions", async () => {
    const fetcher = vi.fn(() => answer(200, { questions: ["Can I still walk?", "How long to heal?", "Do I need surgery?", "A fourth?"] }));
    const cache = suggestionCache(fetcher);
    expect(cache.peek("a")).toBeUndefined();
    const [x, y] = await Promise.all([cache.get("a", "stage-1", slide, []), cache.get("a", "stage-1", slide, [])]);
    expect(x).toEqual(["Can I still walk?", "How long to heal?", "Do I need surgery?"]);
    expect(y).toBe(x);
    await cache.get("a", "stage-1", slide, []);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(cache.peek("a")).toBe(x);
  });

  it("asks again for another slide", async () => {
    const fetcher = vi.fn(() => answer(200, { questions: ["Why?"] }));
    const cache = suggestionCache(fetcher);
    await cache.get("a", "stage-1", slide, []);
    await cache.get("b", "stage-1", slide, []);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("keeps a failure as null so the templates stay and the model is not asked again", async () => {
    const failing = vi.fn(() => answer(503, { error: { code: "no_key" } }));
    const cache = suggestionCache(failing);
    expect(await cache.get("a", "stage-1", slide, [])).toBeNull();
    expect(cache.peek("a")).toBeNull();
    await cache.get("a", "stage-1", slide, []);
    expect(failing).toHaveBeenCalledTimes(1);
    const thrown = suggestionCache(() => Promise.reject(new Error("offline")));
    expect(await thrown.get("a", "stage-1", slide, [])).toBeNull();
    const empty = suggestionCache(() => answer(200, { questions: [] }));
    expect(await empty.get("a", "stage-1", slide, [])).toBeNull();
  });
});
