import type { ButtonHTMLAttributes } from "react";
import styles from "./Button.module.css";

// DESIGN.md 5.1 names a button-accent too but gives it no CSS, so it is not built yet.
export type ButtonVariant = "primary" | "quiet";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant };

export function Button({ variant = "primary", className, type = "button", ...rest }: ButtonProps) {
  const cls = [styles.button, styles[variant], className].filter(Boolean).join(" ");
  return <button type={type} className={cls} {...rest} />;
}
