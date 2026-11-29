import { useState } from "react";
import { Globe } from "lucide-react";
import { iconOf, nameOf, TAVILY_ICON } from "./sourceIcon";
import styles from "./SourceChips.module.css";

/** A page a slide's sentences were checked against (D-023). */
export interface ChipSource { title: string; url: string; publisher?: string }

/** Who found the pages: Tavily's search, for the summary's and an answer's sources (docs/CONTRACTS.md, `sources`). */
export type FoundBy = "tavily" | null;

// The site's own icon, asked of the site without saying which page of ours shows it (no referrer: a visit's
// address stays here). A site that gives none gets the same neutral globe as a page with no icon to ask for.
function SiteIcon({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <Globe className={styles.icon} size={13} strokeWidth={1.9} aria-hidden="true" />;
  return <img className={styles.icon} src={src} alt="" width={14} height={14} loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} onError={() => setFailed(true)} />;
}

// Where to read on, on the slide itself and under a presentation in the overview (captain, 2026-11-29): one
// quiet word that says what the row is, then one small calm chip per page, the site's icon and its
// publisher's name, opening in a new tab; and one quiet mark when Tavily's search found them. No other word (D-031).
export function SourceChips({ sources, foundBy, label, className }: { sources: readonly ChipSource[]; foundBy: FoundBy; /** Names the list for someone who cannot see it. */ label: string; className?: string }) {
  const [noMark, setNoMark] = useState(false);
  if (!sources.length) return null;
  return (
    <ul className={`${styles.chips}${className ? ` ${className}` : ""}`} aria-label={label}>
      {/* The list is already named for someone who cannot see it */}
      <li className={styles.label} aria-hidden="true">Sources</li>
      {sources.map((source) => (
        <li key={source.url}>
          {/* A press on a chip is not a press on the slide under it */}
          <a className={styles.chip} data-source-chip href={source.url} target="_blank" rel="noreferrer" title={source.title} onClick={(e) => e.stopPropagation()}>
            <SiteIcon src={iconOf(source.url)} />
            <span>{nameOf(source)}</span>
          </a>
        </li>
      ))}
      {foundBy === "tavily" && (
        <li className={styles.via} data-source-via>
          {!noMark && <img className={styles.icon} src={TAVILY_ICON} alt="" width={12} height={12} loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} onError={() => setNoMark(true)} />}
          via Tavily
        </li>
      )}
    </ul>
  );
}
