import type { ElementType, HTMLAttributes, ReactNode } from "react";
import styles from "./Glass.module.css";

export type GlassProps = HTMLAttributes<HTMLElement> & {
  as?: ElementType;
  live?: boolean;
  children?: ReactNode;
};

// Light glass is for floating things only; tables get hairlines (docs/DESIGN.md 6).
export function Glass({ as: Tag = "div", live = false, className, ...rest }: GlassProps) {
  const cls = [styles.glass, live && styles.live, className].filter(Boolean).join(" ");
  return <Tag className={cls} {...rest} />;
}

export { styles as glassStyles };
