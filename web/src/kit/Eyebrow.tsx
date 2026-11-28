import type { HTMLAttributes } from "react";
import styles from "./Eyebrow.module.css";

export function Eyebrow({ className, ...rest }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={[styles.eyebrow, className].filter(Boolean).join(" ")} {...rest} />;
}

// Ids, timings and code read in mono (docs/DESIGN.md 3).
export function Mono({ className, ...rest }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={[styles.mono, className].filter(Boolean).join(" ")} {...rest} />;
}
