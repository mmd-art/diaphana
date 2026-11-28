import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";

// docs/DESIGN.md 7: entrances use the 1321 ease, fade up 4-6px, 320 ms.
export const EASE_ENTER = [0.22, 1, 0.36, 1] as const;
export const EASE = [0.25, 0.1, 0.25, 1] as const;
export const DURATION = { fast: 0.14, mid: 0.22, slow: 0.32 } as const;

export function FadeUp({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? 0 : DURATION.slow, ease: EASE_ENTER, delay: reduce ? 0 : delay }}
    >
      {children}
    </motion.div>
  );
}

// Board text: words follow the frame by 120 ms, then 20 ms per line (docs/DESIGN.md 7).
export function LineReveal({ lines, frameDelay = 0, className }: { lines: string[]; frameDelay?: number; className?: string }) {
  return (
    <div className={className}>
      {lines.map((line, i) => (
        <FadeUp key={i} delay={frameDelay + 0.12 + i * 0.02}>
          {line}
        </FadeUp>
      ))}
    </div>
  );
}
