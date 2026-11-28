import type { HTMLAttributes } from "react";
import styles from "./DarkGlass.module.css";

const join = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

export function DarkPanel({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={join(styles.panel, className)} {...rest} />;
}

export function Showcase({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={join(styles.showcase, className)} {...rest} />;
}

export type SegmentedProps<T extends string> = {
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
};

export function Segmented<T extends string>({ options, value, onChange, label }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className={join(styles.panel, styles.segmented)}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={o.id === value}
          className={join(styles.segment, o.id === value && styles.isActive)}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export type PanelListItem = { id: string; label: string; dot?: string };

export type PanelListProps = {
  items: PanelListItem[];
  active?: string;
  onSelect?: (id: string) => void;
};

export function PanelList({ items, active, onSelect }: PanelListProps) {
  return (
    <ul className={join(styles.panel, styles.list)}>
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            aria-current={item.id === active ? "true" : undefined}
            className={join(styles.row, item.id === active && styles.isActive)}
            onClick={() => onSelect?.(item.id)}
          >
            <span className={styles.dot} style={item.dot ? { background: item.dot } : undefined} />
            {item.label}
          </button>
        </li>
      ))}
    </ul>
  );
}
