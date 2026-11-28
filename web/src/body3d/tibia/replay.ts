import { useEffect, useRef, useState } from "react";
import { loadTibia, type TibiaModel } from "./model";

// The 2D drawing and the native scene receive exactly the same playhead.
export function useTibiaReplay(active: boolean, at: number) {
  const [model, setModel] = useState<TibiaModel | null>(null);
  const [error, setError] = useState("");
  const [time, setTime] = useState(at);
  const current = useRef(at);
  const previous = useRef(at);
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    setError("");
    loadTibia(abort.signal).then(m => { if (!abort.signal.aborted) setModel(m); })
      .catch(() => { if (!abort.signal.aborted) setError("The shinbone could not load. Refresh to try again."); });
    return () => abort.abort();
  }, [active]);
  useEffect(() => {
    if (!active || !model) return;
    const from = previous.current === at
      ? Math.max(0, at - 1) : current.current;
    previous.current = at;
    const start = performance.now();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const tick = (now: number) => {
      const f = reduce ? 1 : Math.min(1, (now - start) / 1250);
      current.current = from + (at - from) * f;
      setTime(current.current);
      if (f < 1) frame = requestAnimationFrame(tick);
    };
    tick(start);
    return () => cancelAnimationFrame(frame);
  }, [active, at, model]);
  return { model, time, error };
}
