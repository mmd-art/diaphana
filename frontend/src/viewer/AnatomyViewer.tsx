import { Bounds, ContactShadows, OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, safeUrl } from "../api/client";
import { THICKNESS_MAX, THICKNESS_MIN, type Layout, type LayoutPart, type Part } from "../api/types";
import { disposeModel, FOCUS_COLOR, loadModel, tissueColors, type LoadedModel } from "./loadModel";
import { ModelScene } from "./ModelScene";
import { PinTracker } from "./Pins";

export interface ViewerSource {
  // Changes when a different picture (or a redraw of it) is shown; the camera refits then.
  key: string;
  glbUrl: string;
  manifest: Part[];
  svgId: string | null;
  svgUrl: string | null;
  mock: boolean;
  // Gemini's front-to-back arrangement the model was built with (D-016); null means flat stacking.
  layout: Layout | null;
}

const RELIEF = (35 * Math.PI) / 180;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function useModel(url: string | null, manifest: Part[], key: string) {
  const [model, setModel] = useState<(LoadedModel & { key: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const manifestRef = useRef(manifest);
  manifestRef.current = manifest;
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    setError(null);
    loadModel(url, manifestRef.current)
      .then((loaded) => {
        const m = { ...loaded, key };
        if (cancelled) disposeModel(m);
        // The previous model stays on screen until this one is ready, so a swap never flashes empty.
        else setModel(m);
      })
      .catch(() => !cancelled && setError("The 3D model could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [url, key]);
  // Each model's GPU buffers are freed once a newer one replaces it or the viewer unmounts.
  useEffect(() => () => void (model && disposeModel(model)), [model]);
  return { model, error };
}

function depthLine(layout: Layout | null): string {
  if (!layout) return "Depth from flat stacking";
  return layout.source.includes("side_view")
    ? "Depth measured from the side view where available, estimated elsewhere"
    : "Depth estimated by Gemini";
}

export const AnatomyViewer = memo(function AnatomyViewer({ source }: { source: ViewerSource }) {
  // useLayout records which build the override is, so the depth notes describe the
  // model on screen rather than the one still being requested.
  const [override, setOverride] = useState<{ key: string; glbUrl: string; manifest: Part[]; useLayout: boolean } | null>(null);
  const [wantLayout, setWantLayout] = useState(true);
  const [partOrder, setPartOrder] = useState<"drawing" | "depth">("drawing");
  const [thickness, setThickness] = useState(1);
  const [rebuilding, setRebuilding] = useState(false);
  const [rebuildError, setRebuildError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  // With real depth the back is worth seeing, so a layout starts on a full turn.
  const [relief, setRelief] = useState(() => !source.layout);
  const [wireframe, setWireframe] = useState(false);
  const [labels, setLabels] = useState(true);
  // Drawings often paint different tissues alike (ligament and cartilage in one grey); colouring
  // by tissue is what lets skin, bone, cartilage and ligament be told apart in 3D (D-018).
  const [byTissue, setByTissue] = useState(true);

  const current =
    override && override.key === source.key ? override : { glbUrl: source.glbUrl, manifest: source.manifest, useLayout: true };
  const glbUrl = safeUrl(current.glbUrl);
  const manifest = current.manifest;
  const { model, error } = useModel(glbUrl, manifest, source.key);
  const layout = source.layout && current.useLayout ? source.layout : null;
  // Only a picture with a layout can be rebuilt either way; without one the field is left
  // out so a backend that predates D-016 still accepts the request.
  const canSwitch = !!source.layout && !!source.svgId;

  // From the picture's own layout even in flat relief: what a part is made of does not depend on depth.
  const tissue = useMemo(() => tissueColors(manifest, source.layout), [manifest, source.layout]);
  const tints = byTissue ? tissue : null;
  const focus = useMemo(() => new Set((source.layout?.focus ?? []).filter((n) => typeof n === "string")), [source.layout]);
  const depthByName = useMemo(() => {
    const m = new Map<string, LayoutPart>();
    for (const p of layout?.parts ?? []) if (p && typeof p.name === "string" && Number.isFinite(p.z)) m.set(p.name, p);
    return m;
  }, [layout]);
  const listed = useMemo(() => {
    if (!layout || partOrder !== "depth") return manifest;
    // Parts the layout does not place go last, in drawing order.
    const z = (p: Part) => depthByName.get(p.name)?.z ?? -Infinity;
    return [...manifest].sort((a, b) => z(b) - z(a));
  }, [manifest, layout, partOrder, depthByName]);

  // A new picture starts from a clean slate; a thickness swap does not come through here.
  useEffect(() => {
    setThickness(1);
    setWantLayout(true);
    setPartOrder("drawing");
    setSelected(null);
    setHovered(null);
    setRebuildError(null);
  }, [source.key]);
  // Keyed on the layout's arrival too: the bare viewer's layout file can land after the model.
  const hasLayout = !!source.layout;
  useEffect(() => setRelief(!hasLayout), [source.key, hasLayout]);

  // Selection is kept by part name across swaps, and dropped if the new model lacks it.
  useEffect(() => {
    if (selected && !manifest.some((p) => p.name === selected)) setSelected(null);
  }, [manifest, selected]);

  const reqId = useRef(0);
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Thickness and depth mode go through one rebuild, so each request carries both and
  // only the newest answer is shown.
  const rebuild = (value: number, useLayout: boolean, delay: number, failure: string) => {
    if (!source.svgId) return;
    clearTimeout(debounce.current);
    const svgId = source.svgId;
    const key = source.key;
    const shown = current.useLayout;
    debounce.current = setTimeout(async () => {
      const id = ++reqId.current;
      setRebuilding(true);
      setRebuildError(null);
      try {
        const res = await api.model(svgId, value, canSwitch ? useLayout : null);
        if (id === reqId.current) setOverride({ key, glbUrl: res.glb_url, manifest: res.manifest, useLayout: canSwitch ? useLayout : true });
      } catch {
        if (id === reqId.current) {
          setRebuildError(failure);
          // The toggle falls back to the model still on screen.
          setWantLayout(shown);
        }
      } finally {
        if (id === reqId.current) setRebuilding(false);
      }
    }, delay);
  };
  const changeThickness = (value: number) => {
    setThickness(value);
    rebuild(value, wantLayout, 450, "Could not rebuild at this thickness.");
  };
  const changeDepthMode = (useLayout: boolean) => {
    if (useLayout === wantLayout) return;
    setWantLayout(useLayout);
    rebuild(thickness, useLayout, 0, useLayout ? "Could not rebuild with estimated depth." : "Could not rebuild as a flat relief.");
  };
  useEffect(() => () => clearTimeout(debounce.current), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === "Escape" && !(t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.getAttribute("type") !== "range")) {
        setSelected(null);
        setHovered(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const down = useRef<[number, number]>([0, 0]);
  const pins = useRef(new Map<string, HTMLElement>());
  const pickNear = useRef<((x: number, y: number) => string | null) | null>(null);
  const select = useCallback((name: string) => setSelected((cur) => (cur === name ? null : name)), []);
  const hover = useCallback((name: string | null) => setHovered(name), []);
  const svgHref = safeUrl(source.svgUrl);
  const active = selected ?? hovered;

  return (
    <div className={`viewer ${layout ? "has-depth" : ""}`}>
      <aside className="parts" aria-label="Body parts">
        <div className="parts-head">
          <span className="eyebrow">Parts</span>
          {source.mock && <span className="badge-sample">Sample data</span>}
        </div>
        {layout && (
          <div className="parts-tools">
            <div className="segmented segmented-small" role="group" aria-label="Order of parts">
              <button type="button" className={partOrder === "drawing" ? "is-on" : ""} aria-pressed={partOrder === "drawing"} onClick={() => setPartOrder("drawing")}>
                As drawn
              </button>
              <button type="button" className={partOrder === "depth" ? "is-on" : ""} aria-pressed={partOrder === "depth"} onClick={() => setPartOrder("depth")}>
                Front to back
              </button>
            </div>
            <div className="depth-legend" aria-hidden>
              <span>front</span>
              <span>back</span>
            </div>
          </div>
        )}
        <ul className="parts-list">
          {listed.map((p) => {
            const d = layout ? depthByName.get(p.name) : undefined;
            return (
            <li key={p.name}>
              <button
                type="button"
                className={`part ${p.name === selected ? "is-selected" : ""} ${p.name === active && p.name !== selected ? "is-hover" : ""}`}
                aria-pressed={p.name === selected}
                onMouseEnter={() => setHovered(p.name)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered(p.name)}
                onBlur={() => setHovered(null)}
                onClick={() => select(p.name)}
              >
                <span className="swatch" style={{ background: focus.has(p.name) ? FOCUS_COLOR : (tints?.get(p.name) ?? p.color) }} aria-hidden />
                <span className="part-text">
                  <span className="part-label">{p.label}</span>
                  {focus.has(p.name) && <span className="asked">asked about</span>}
                  {d?.source === "side_view" && <span className="measured" title="Depth measured from the side view">measured</span>}
                </span>
                {d && (
                  <span className="depth-mark" title={d.source === "side_view" ? "Depth measured from the side view" : "Estimated depth"}>
                    {/* Left is front, matching the legend; z runs from -1 (back) to +1 (front). */}
                    <span style={{ left: `${((1 - Math.max(-1, Math.min(1, d.z))) / 2) * 100}%` }} />
                  </span>
                )}
                {d && <span className="sr-only">{`, ${d.z > 0.33 ? "towards the front" : d.z < -0.33 ? "towards the back" : "in the middle"}`}</span>}
              </button>
            </li>
            );
          })}
        </ul>
        <p className="parts-hint muted small">Click a part to focus it. Esc or a click on empty space clears.</p>
      </aside>

      <div className="stage-col">
        <div className="toolbar" role="toolbar" aria-label="3D view options">
          <div className="segmented" role="group" aria-label="Rotation">
            <button type="button" className={relief ? "is-on" : ""} aria-pressed={relief} onClick={() => setRelief(true)}>
              Relief
            </button>
            <button type="button" className={!relief ? "is-on" : ""} aria-pressed={!relief} onClick={() => setRelief(false)}>
              Full turn
            </button>
          </div>
          {tissue && (
            <div className="segmented" role="group" aria-label="Colours">
              <button type="button" className={byTissue ? "is-on" : ""} aria-pressed={byTissue} onClick={() => setByTissue(true)}>
                Tissue colours
              </button>
              <button type="button" className={!byTissue ? "is-on" : ""} aria-pressed={!byTissue} onClick={() => setByTissue(false)}>
                As drawn
              </button>
            </div>
          )}
          <button type="button" className={`toggle ${labels ? "is-on" : ""}`} aria-pressed={labels} onClick={() => setLabels((v) => !v)}>
            Labels
          </button>
          <button type="button" className={`toggle ${wireframe ? "is-on" : ""}`} aria-pressed={wireframe} onClick={() => setWireframe((v) => !v)}>
            Wireframe
          </button>
          {source.svgId && (
            <label className="thickness">
              <span>Thickness</span>
              <input
                type="range"
                min={THICKNESS_MIN}
                max={THICKNESS_MAX}
                step={0.1}
                value={thickness}
                onChange={(e) => changeThickness(Number(e.target.value))}
              />
              <span className="mono">{thickness.toFixed(1)}</span>
            </label>
          )}
          <span className="toolbar-spacer" />
          {glbUrl && (
            <a className="btn btn-small btn-quiet" href={glbUrl} download>
              GLB
            </a>
          )}
          {svgHref && (
            <a className="btn btn-small btn-quiet" href={svgHref} download>
              SVG
            </a>
          )}
        </div>

        {/* The depth switch sits on the line that says where the depth came from. */}
        <div className="depth-row">
          {canSwitch && (
            <div className="segmented segmented-small" role="group" aria-label="Depth">
              <button type="button" className={wantLayout ? "is-on" : ""} aria-pressed={wantLayout} onClick={() => changeDepthMode(true)}>
                Estimated depth
              </button>
              <button type="button" className={!wantLayout ? "is-on" : ""} aria-pressed={!wantLayout} onClick={() => changeDepthMode(false)}>
                Flat relief
              </button>
            </div>
          )}
          <p className={`depth-line ${layout ? "is-estimated" : ""}`}>
            <span className="depth-dot" aria-hidden />
            {depthLine(layout)}
          </p>
        </div>

        <div
          className="stage"
          onPointerDown={(e) => {
            down.current = [e.clientX, e.clientY];
          }}
          style={{ cursor: hovered ? "pointer" : undefined }}
        >
          <Canvas
            dpr={[1, 2]}
            camera={{ position: [0, 0.2, 5], fov: 32, near: 0.05, far: 100 }}
            gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
            onPointerMissed={(e) => {
              const [x, y] = down.current;
              // A drag that ends off the model is an orbit, not a "clear" click.
              if (Math.hypot(e.clientX - x, e.clientY - y) >= 5) return;
              setSelected(pickNear.current?.(e.clientX, e.clientY) ?? null);
            }}
          >
            <hemisphereLight args={["#ffffff", "#c9c3b8", 1.1]} />
            <directionalLight position={[2.5, 3.5, 4]} intensity={1.6} />
            <directionalLight position={[-3, 1, 2]} intensity={0.45} />
            <directionalLight position={[0, 2, -4]} intensity={0.35} />
            <Bounds margin={1.2} maxDuration={reducedMotion() ? 0.01 : 0.9}>
              {model && (
                <ModelScene
                  model={model}
                  fitKey={model.key}
                  selected={selected}
                  hovered={hovered}
                  wireframe={wireframe}
                  tints={tints}
                  focus={focus}
                  onHover={hover}
                  onSelect={select}
                  pickNear={pickNear}
                />
              )}
            </Bounds>
            {model && labels && <PinTracker manifest={manifest} pins={pins} priority={selected ?? hovered} />}
            {model && <ContactShadows position={[0, model.floorY - 0.02, 0]} opacity={0.28} scale={4} blur={2.6} far={1.5} resolution={512} />}
            <OrbitControls
              makeDefault
              enableDamping={!reducedMotion()}
              minAzimuthAngle={relief ? -RELIEF : -Infinity}
              maxAzimuthAngle={relief ? RELIEF : Infinity}
              minDistance={0.6}
              maxDistance={14}
            />
          </Canvas>
          {model && labels && (
            <div className="pins" aria-hidden>
              {manifest.map((p) => (
                <span
                  key={p.name}
                  ref={(el) => {
                    if (el) pins.current.set(p.name, el);
                    else pins.current.delete(p.name);
                  }}
                  className={`pin ${p.name === selected ? "pin-on" : ""} ${active && p.name !== active ? "pin-dim" : ""}`}
                >
                  {p.label}
                </span>
              ))}
            </div>
          )}
          {!model && !error && <div className="stage-note">Loading 3D model…</div>}
          {error && (
            <div className="stage-note error-text" role="alert">
              {error}
            </div>
          )}
          {rebuilding && <div className="stage-chip">Rebuilding…</div>}
          {rebuildError && <div className="stage-chip error-text">{rebuildError}</div>}
        </div>
        <p className="fineprint">
          {layout
            ? "Not medical advice. Front-to-back depth is estimated from the drawings, not measured on a body; read the 3D shape as an approximation."
            : "Not medical advice. 3D depth is estimated from a flat drawing; the back is a mirror of the front."}
        </p>
      </div>
    </div>
  );
});
