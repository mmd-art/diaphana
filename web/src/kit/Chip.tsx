import type { ButtonHTMLAttributes } from "react";
import { glassStyles } from "./Glass";
import styles from "./Chip.module.css";

export type ChipProps = ButtonHTMLAttributes<HTMLButtonElement> & { live?: boolean };

export function Chip({ live = false, className, type = "button", ...rest }: ChipProps) {
  const cls = [glassStyles.glass, live && glassStyles.live, styles.chip, className].filter(Boolean).join(" ");
  return <button type={type} aria-pressed={live} className={cls} {...rest} />;
}
