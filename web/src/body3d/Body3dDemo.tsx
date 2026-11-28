// A test page for ParticleBody, at #/body3d: mark parts by chip, by typed name or by tapping the
// heart, and watch the glow and the camera framing. Not a product screen.
import { useState, type FormEvent } from "react";
import { ParticleBody, type PartTap } from "./ParticleBody";
import type { MarkKind } from "./bodyScene";
import { GROUP_IDS, GROUP_LABEL, partName } from "./parts";
import styles from "./Body3dDemo.module.css";

export function Body3dDemo() {
  const [marked, setMarked] = useState<string[]>([]);
  const [kind, setKind] = useState<MarkKind>("damaged");
  const [typed, setTyped] = useState("");
  const [lastTap, setLastTap] = useState<PartTap | null>(null);
  const [unmatched, setUnmatched] = useState<string[]>([]);

  const toggle = (name: string) =>
    setMarked((m) => (m.includes(name) ? m.filter((x) => x !== name) : [...m, name]));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const name = typed.trim();
    if (name) toggle(name);
    setTyped("");
  };

  return (
    <main className={styles.page}>
      <section className={styles.stage}>
        <ParticleBody
          marked={marked.map((part) => ({ part, kind }))}
          onPartTap={(tap) => {
            setLastTap(tap);
            if (tap) toggle(tap.part);
          }}
          onUnmatched={setUnmatched}
        />
      </section>
      <aside className={styles.panel}>
        <p className={styles.eyebrow}>3D component test page</p>
        <h1 className={styles.title}>Mark a part</h1>
        <p className={styles.hint}>Tap the heart, a chip, or type a name the way F13 or the atlas writes it.</p>

        <div className={styles.chips}>
          {GROUP_IDS.map((id) => {
            const name = partName(id);
            return (
              <button key={id} type="button" className={styles.chip} aria-pressed={marked.includes(name)} onClick={() => toggle(name)}>
                {GROUP_LABEL[id]}
              </button>
            );
          })}
        </div>

        <form className={styles.row} onSubmit={submit}>
          <input className={styles.input} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="left-atrium, Mitral valve, Arch of aorta…" aria-label="Part name" />
          <button className={styles.chip} type="submit">Mark</button>
        </form>

        <div className={styles.row} role="radiogroup" aria-label="Mark colour">
          {(["damaged", "important", "info"] as const).map((k) => (
            <button key={k} type="button" role="radio" className={styles.chip} aria-checked={kind === k} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k}
            </button>
          ))}
          <button type="button" className={styles.chip} onClick={() => setMarked([])}>Clear</button>
        </div>

        <dl className={styles.facts}>
          <dt>Marked</dt>
          <dd>{marked.length ? marked.join(", ") : "nothing"}</dd>
          <dt>Last tap</dt>
          <dd>{lastTap ? `${lastTap.part} (${lastTap.label})` : "none"}</dd>
          {unmatched.length > 0 && (
            <>
              <dt>Not in the heart data</dt>
              <dd>{unmatched.join(", ")}</dd>
            </>
          )}
        </dl>
      </aside>
    </main>
  );
}
