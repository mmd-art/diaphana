import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import { Menu } from "lucide-react";
import { glassStyles } from "./Glass";
import styles from "./Nav.module.css";

const join = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

export type NavItem = { id: string; label: string; href?: string };

export type NavProps = {
  mark: ReactNode;
  markLabel: string;
  items: NavItem[];
  current?: string;
  onSelect?: (id: string) => void;
  onMenu?: () => void;
};

export function Nav({ mark, markLabel, items, current, onSelect, onMenu }: NavProps) {
  return (
    <nav className={styles.nav}>
      <button type="button" aria-label={markLabel} className={join(glassStyles.glass, styles.square)}>
        {mark}
      </button>
      <div className={join(glassStyles.glass, styles.pill)}>
        {items.map((item) => (
          <a
            key={item.id}
            href={item.href ?? `#${item.id}`}
            className={styles.link}
            aria-current={item.id === current ? "page" : undefined}
            onClick={onSelect ? (e) => { e.preventDefault(); onSelect(item.id); } : undefined}
          >
            {item.label}
          </a>
        ))}
      </div>
      <button type="button" aria-label="Menu" onClick={onMenu} className={join(glassStyles.glass, styles.square)}>
        <Menu size={20} strokeWidth={1.6} />
      </button>
    </nav>
  );
}

export function CtaLink({ className, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a className={join(styles.cta, className)} {...rest} />;
}

export function CtaButton({ className, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={join(styles.cta, className)} {...rest} />;
}
