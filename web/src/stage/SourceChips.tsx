import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Globe } from "lucide-react";
import { iconOf, nameOf, restOf, SHOWN, TAVILY_ICON } from "./sourceIcon";
import styles from "./SourceChips.module.css";

/** A page a slide's sentences were checked against (D-023). */
export interface ChipSource { title: string; url: string; publisher?: string }

/** Who found the pages: Tavily's search, for the summary's and an answer's sources (docs/CONTRACTS.md, `sources`). */
export type FoundBy = "tavily" | null;

// The site's own icon, asked of the site without saying which page of ours shows it (no referrer: a visit's
// address stays here). A site that gives none gets the same neutral globe as a page with no icon to ask for.
// An icon that did not come is not asked for again: the list `+N` opens shows the globe at once, not a gap first.
const MISSING = new Set<string>();
function SiteIcon({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(() => !!src && MISSING.has(src));
  if (!src || failed) return <Globe className={styles.icon} size={13} strokeWidth={1.9} aria-hidden="true" />;
  return <img className={styles.icon} src={src} alt="" width={14} height={14} loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} onError={() => { MISSING.add(src); setFailed(true); }} />;
}

/** How far the list keeps from its chip and from the window's edges. */
const GAP = 8;

// Every source of the row, as a small list that opens from the `+N` chip. It stands in the page itself, not in
// the slide: a slide is drawn scaled and tilted and the overview is a canvas that cuts off what leaves it, and
// the list is to be read at one size everywhere. It opens over the chip, or under it when there is no room.
function AllSources({ id, sources, foundBy, anchor, onClose }: { id: string; sources: readonly ChipSource[]; foundBy: FoundBy; anchor: HTMLElement; onClose: () => void }) {
  const box = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const a = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    const view = window.visualViewport;
    const width = view?.width ?? window.innerWidth, height = view?.height ?? window.innerHeight;
    const above = a.top - GAP - h;
    setAt({
      left: Math.max(GAP, Math.min(width - w - GAP, a.left)),
      top: above >= GAP ? above : Math.min(height - h - GAP, a.bottom + GAP),
    });
  }, [anchor, sources]);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !anchor.contains(t)) onClose();
    };
    // Esc closes the list and nothing else: the stage's own Esc (all slides) does not hear this one.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
      anchor.focus();
    };
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key, true);
    // The chip the list hangs on has moved or gone: the list goes with it.
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", onClose);
    };
  }, [anchor, onClose]);
  // What happens in the list stays in it: it is a child of the slide for React, and the slide and the
  // overview's canvas both take presses.
  const own = { onClick: stop, onPointerDown: stop, onPointerMove: stop, onPointerUp: stop };
  return createPortal(
    <ul ref={box} id={id} className={styles.all} data-source-list aria-label="All sources" style={at ? { left: at.left, top: at.top } : { visibility: "hidden" }} {...own}>
      {sources.map((source) => (
        <li key={source.url}>
          <a href={source.url} target="_blank" rel="noreferrer" title={source.title}>
            <SiteIcon src={iconOf(source.url)} />
            <span>{nameOf(source)}</span>
          </a>
        </li>
      ))}
      {/* Who found them is said here too: a row too narrow for the mark leaves it to the list */}
      {foundBy === "tavily" && <li className={styles.allVia}><TavilyMark /></li>}
    </ul>,
    document.body,
  );
}
const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

/** Tavily's icon and the two words; the words alone when its site gives no icon. */
function TavilyMark() {
  const [noIcon, setNoIcon] = useState(false);
  return (
    <>
      {!noIcon && <img className={styles.icon} src={TAVILY_ICON} alt="" width={12} height={12} loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} onError={() => setNoIcon(true)} />}
      via Tavily
    </>
  );
}

// Where to read on, on the slide itself and under a presentation in the overview (captain, 2026-11-29): one
// row that never breaks. One quiet word that says what the row is; a small calm chip for each of the first
// two pages, the site's icon and its publisher's name, opening in a new tab; `+N` for the rest, which opens
// the list of all of them; and one quiet mark when Tavily's search found them, which a row with no room for
// it leaves to that list. No other word (D-031).
export function SourceChips({ sources, foundBy, label, className }: { sources: readonly ChipSource[]; foundBy: FoundBy; /** Names the list for someone who cannot see it. */ label: string; className?: string }) {
  // The `+N` chip its list hangs on, while the list is open.
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = anchor !== null;
  const listId = useId();
  const rest = restOf(sources.length);
  // A row whose pages have changed has a new list: the old one does not stay open over it.
  const pages = sources.map((s) => s.url).join("\n");
  const [was, setWas] = useState(pages);
  if (was !== pages) {
    setWas(pages);
    setAnchor(null);
  }
  if (!sources.length) return null;
  return (
    <div className={`${styles.row}${className ? ` ${className}` : ""}`}>
    <ul className={styles.chips} data-more={rest > 0 || undefined} aria-label={label}>
      {/* The list is already named for someone who cannot see it */}
      <li className={styles.label} aria-hidden="true">Sources</li>
      {sources.slice(0, SHOWN).map((source) => (
        <li key={source.url} className={styles.page}>
          {/* A press on a chip is not a press on the slide under it */}
          <a className={styles.chip} data-source-chip href={source.url} target="_blank" rel="noreferrer" title={source.title} onClick={stop}>
            <SiteIcon src={iconOf(source.url)} />
            <span>{nameOf(source)}</span>
          </a>
        </li>
      ))}
      {rest > 0 && (
        <li className={styles.fixed}>
          <button type="button" className={`${styles.chip} ${styles.more}`} data-source-more aria-label={`All ${sources.length} sources`} aria-expanded={open} aria-controls={open ? listId : undefined} onClick={(e) => { e.stopPropagation(); const chip = e.currentTarget; setAnchor((a) => (a ? null : chip)); }}>
            +{rest}
          </button>
          {anchor && <AllSources id={listId} sources={sources} foundBy={foundBy} anchor={anchor} onClose={() => setAnchor(null)} />}
        </li>
      )}
      {foundBy === "tavily" && <li className={styles.via} data-source-via><TavilyMark /></li>}
    </ul>
    </div>
  );
}
