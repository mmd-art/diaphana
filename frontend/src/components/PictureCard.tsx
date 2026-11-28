import { memo, useEffect, useState, type CSSProperties } from "react";
import { safeUrl } from "../api/client";
import type { PictureStatus, Verdict } from "../api/types";
import { sanitizeSvg, type CleanSvg } from "../lib/sanitizeSvg";
import { Elapsed, formatSeconds } from "./Elapsed";

const PILL: Record<PictureStatus["status"], string> = {
  queued: "Queued",
  drawing: "Drawing",
  checking: "Checking",
  building_3d: "Building 3D",
  done: "Done",
  error: "Error",
};

function useSvg(url: string | null, prefix: string) {
  const [state, setState] = useState<{ url: string; svg: CleanSvg | null; error: boolean } | null>(null);
  useEffect(() => {
    if (!url) return;
    const ctrl = new AbortController();
    fetch(url, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((text) => {
        const svg = sanitizeSvg(text, prefix);
        setState({ url, svg, error: !svg });
      })
      .catch((e) => {
        if (e.name !== "AbortError") setState({ url, svg: null, error: true });
      });
    return () => ctrl.abort();
  }, [url, prefix]);
  return state && state.url === url ? state : null;
}

function downloadSvg(markup: string, name: string) {
  const blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${markup}`], { type: "image/svg+xml" });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

// A ring around each part the question is about (D-018). Part boxes are in the model's frame:
// centred, y up, the drawing's larger side spanning 2.0; the ring is padded so it clears the part.
function rings(status: PictureStatus, size: [number, number]) {
  const focus = new Set(status.layout?.focus ?? []);
  const [w, h] = size;
  const unit = Math.max(w, h) / 2;
  const out: { name: string; left: number; top: number; width: number; height: number }[] = [];
  for (const p of status.manifest ?? []) {
    if (!focus.has(p.name) || !Array.isArray(p.bbox)) continue;
    const [[x0, y0], [x1, y1]] = p.bbox;
    if (![x0, y0, x1, y1].every(Number.isFinite)) continue;
    const pad = 0.35 * Math.max(x1 - x0, y1 - y0) + 0.02;
    out.push({
      name: p.name,
      left: (((x0 - pad) * unit + w / 2) / w) * 100,
      top: ((h / 2 - (y1 + pad) * unit) / h) * 100,
      width: (((x1 - x0 + 2 * pad) * unit) / w) * 100,
      height: (((y1 - y0 + 2 * pad) * unit) / h) * 100,
    });
  }
  return out;
}

const CHECKING_LINE = "Checking the picture and arranging the parts…";

// A missing verdict (no Gemini key, or an older backend) shows nothing rather than
// implying the picture was checked.
function CheckLine({ check, onRedraw }: { check: Verdict; onRedraw?: () => void }) {
  const missing = Array.isArray(check.missing) ? check.missing : [];
  const note = check.note?.trim();
  if (check.usable === false) {
    return (
      <div className="check-warn" role="status">
        <p className="check-warn-text">
          <strong>This picture may not show what was planned.</strong>
          {note && <span> {note}</span>}
        </p>
        {missing.length > 0 && <MissingChips names={missing} />}
        <div className="check-warn-actions">
          <span className="muted small">Edit the request in the plan, or draw it again.</span>
          {onRedraw && (
            <button type="button" className="btn btn-small btn-quiet" onClick={onRedraw}>
              Redraw
            </button>
          )}
        </div>
      </div>
    );
  }
  if (missing.length > 0) {
    return (
      <div className="check-line">
        <MissingChips names={missing} />
        {note && <p className="check-note">{note}</p>}
      </div>
    );
  }
  if (check.ok) {
    return (
      <p className="check-line check-ok">
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
          <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Shows everything planned
      </p>
    );
  }
  return note ? <p className="check-line check-note">{note}</p> : null;
}

function MissingChips({ names }: { names: string[] }) {
  return (
    <div className="check-missing">
      <span className="check-label">Not shown:</span>
      <ul className="chips small" aria-label="Planned but not shown">
        {names.map((n) => (
          <li key={n} className="chip chip-quiet">
            {n}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface Props {
  index: number;
  status: PictureStatus;
  hasViewer: boolean;
  viewerActive: boolean;
  onShow3d: () => void;
  // Set when this picture is the side view of another one (D-016).
  sideOf?: string | null;
  // The slot id, which a redraw job's status may not echo back.
  slotId?: string;
  onRedraw?: (id: string) => void;
}

export const PictureCard = memo(function PictureCard({ index, status, hasViewer, viewerActive, onShow3d, sideOf, slotId, onRedraw }: Props) {
  const svgUrl = safeUrl(status.svg_url);
  const photoUrl = safeUrl(status.photo_url);
  // svg_id changes per job, so a redraw never reuses the old picture's ids.
  const prefix = `pic-${(status.svg_id || status.id).replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const svg = useSvg(svgUrl, prefix);
  const [mix, setMix] = useState(0);
  const waiting = status.status === "queued" || status.status === "drawing" || (!svg && status.status !== "error");

  return (
    <article className="card picture-card" aria-busy={waiting}>
      <header className="card-head">
        <span className="index">{index + 1}</span>
        <span className="kind">{status.kind}</span>
        {status.mock && <span className="badge-sample">Sample data</span>}
        <span className={`pill pill-${status.status}`}>
          {status.status !== "done" && status.status !== "error" && <span className="pulse" aria-hidden />}
          {PILL[status.status] ?? status.status}
        </span>
      </header>

      <div className="frame">
        {/* Over the frame rather than above it, so every card's picture stays on one line. */}
        {sideOf && <span className="tag tag-quiet frame-tag">Side view · used to measure depth</span>}
        {svg?.svg ? (
          <div className="stack" style={{ "--ar": svg.svg.size[0] / svg.svg.size[1] } as CSSProperties}>
            <div className="svg-layer" style={{ opacity: photoUrl ? 1 - mix / 100 : 1 }} dangerouslySetInnerHTML={{ __html: svg.svg.markup }} />
            {rings(status, svg.svg.size).map((r) => (
              <span key={r.name} className="ask-ring" style={{ left: `${r.left}%`, top: `${r.top}%`, width: `${r.width}%`, height: `${r.height}%` }}>
                <span className="ask-ring-label">Asked about</span>
              </span>
            ))}
            {photoUrl && (
              <img className="photo-layer" src={photoUrl} alt="Generated photo-style version of the drawing" style={{ opacity: mix / 100 }} />
            )}
          </div>
        ) : status.status === "error" ? (
          <div className="frame-message error-text" role="alert">
            <strong>This picture could not be drawn.</strong>
            <span>{status.error || "No reason was given."}</span>
            <span className="muted">Edit the request in the plan above and press Redraw.</span>
          </div>
        ) : svg?.error ? (
          <div className="frame-message error-text">The drawing arrived but could not be shown.</div>
        ) : (
          <div className="placeholder">
            <div className="shimmer" aria-hidden />
            <p className="wait-line" aria-live="polite">
              {status.status === "queued" ? (
                "Waiting for its turn…"
              ) : status.status === "checking" ? (
                CHECKING_LINE
              ) : (
                <Elapsed
                  startedAt={status.started_at}
                  render={(s) => `Drawing… ${formatSeconds(s)}. Detailed pictures can take a couple of minutes.`}
                />
              )}
            </p>
          </div>
        )}
      </div>

      {status.check && <CheckLine check={status.check} onRedraw={onRedraw ? () => onRedraw(slotId ?? status.id) : undefined} />}

      <p className="request-line">{status.request}</p>

      <footer className="card-foot">
        {photoUrl && svg?.svg && (
          <label className="mix">
            <span>Drawing</span>
            <input type="range" min={0} max={100} value={mix} onChange={(e) => setMix(Number(e.target.value))} aria-label="Fade between drawing and photo" />
            <span>Photo</span>
          </label>
        )}
        <div className="foot-row">
          <span className="muted small">
            {status.status === "checking" ? (
              CHECKING_LINE
            ) : status.status === "building_3d" ? (
              <Elapsed startedAt={status.started_at} render={(s) => `Building 3D… ${formatSeconds(s)}`} />
            ) : status.timings?.total_s != null ? (
              `Ready in ${formatSeconds(Math.round(status.timings.total_s))}${status.cached ? " (cached)" : ""}`
            ) : null}
          </span>
          <span className="foot-actions">
            {hasViewer && (
              <button type="button" className={`btn btn-small ${viewerActive ? "btn-live" : "btn-quiet"}`} onClick={onShow3d} aria-pressed={viewerActive}>
                {viewerActive ? "Showing in 3D" : "View in 3D"}
              </button>
            )}
            {svg?.svg && (
              <button type="button" className="btn btn-small btn-quiet" onClick={() => downloadSvg(svg.svg!.markup, `${status.id}.svg`)}>
                Download SVG
              </button>
            )}
          </span>
        </div>
        {photoUrl && <p className="fineprint">Generated image, not real anatomy.</p>}
      </footer>
    </article>
  );
});
