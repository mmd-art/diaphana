import { useState, type ReactNode } from "react";
import { Activity, Send } from "lucide-react";
import {
  Button, Chip, CtaButton, CtaLink, DarkPanel, Eyebrow, FadeUp, Glass, LineReveal, Mono, Nav,
  PanelList, Segmented, Showcase,
} from "./index";
import styles from "./KitPreview.module.css";

// Every label here is kit sample copy, not anatomy or medical content (AGENTS.md).
const CHIPS = ["Why did this happen?", "Simpler please", "What happens next?"];
const STYLES = [
  { id: "sketch", label: "Sketch" },
  { id: "cartoon", label: "Cartoon" },
  { id: "words", label: "Words" },
] as const;
type StyleId = (typeof STYLES)[number]["id"];

const COLOURS = [
  { name: "--field", note: "page" },
  { name: "--ink", note: "text" },
  { name: "--muted", note: "secondary" },
  { name: "--faint", note: "labels" },
  { name: "--hairline", note: "rules" },
  { name: "--accent", note: "lavender" },
  { name: "--accent-alt", note: "lavender alt" },
];
const MARKS = [
  { name: "--mark-damaged", note: "damaged" },
  { name: "--mark-important", note: "important" },
  { name: "--mark-info", note: "info" },
];
const SPACES = [1, 2, 3, 4, 5, 6];
const SPACE_PX = [4, 8, 12, 18, 28, 34];

function Section({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className={styles.section}>
      <header className={styles.sectionHead}>
        <Eyebrow>{eyebrow}</Eyebrow>
        <h2 className={styles.h2}>{title}</h2>
      </header>
      {children}
    </section>
  );
}

export function KitPreview() {
  const [chip, setChip] = useState(CHIPS[0]);
  const [nav, setNav] = useState("type");
  const [style, setStyle] = useState<StyleId>("sketch");
  const [row, setRow] = useState("overview");
  const [replay, setReplay] = useState(0);

  return (
    <div className={styles.page}>
      <div className={styles.navBar}>
        <Nav
          mark={<Activity size={20} strokeWidth={1.6} />}
          markLabel="Body Explained home"
          current={nav}
          onSelect={(id) => { setNav(id); document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }); }}
          items={[
            { id: "type", label: "Type" },
            { id: "glass", label: "Glass" },
            { id: "dark", label: "Dark" },
            { id: "motion", label: "Motion" },
          ]}
        />
      </div>

      <FadeUp className={styles.hero}>
        <Eyebrow>Body Explained · UI kit</Eyebrow>
        <h1 className={styles.h1}>Calm, light glass<br />for a body you can read.</h1>
        <p className={styles.lede}>Tokens and components from docs/DESIGN.md sections 3 to 7. Everything on this page is sample copy.</p>
      </FadeUp>

      <Section id="type" eyebrow="3 · Type" title="Figtree and IBM Plex Mono">
        <div className={styles.typeGrid}>
          <p className={styles.display300}>Figtree 300 headline</p>
          <p className={styles.display400}>Figtree 400 headline</p>
          <p className={styles.body500}>Figtree 500 for emphasis. Never above 500.</p>
          <p className={styles.body400}>Figtree 400 body. Sentence case, calm, second person, short.</p>
          <Mono>IBM Plex Mono 400 · part_id · 1.42 s</Mono>
          <Eyebrow>Eyebrow · mono 500 uppercase .14em</Eyebrow>
        </div>
      </Section>

      <Section id="colour" eyebrow="4 · Colour" title="Seorak field, ink and lavender">
        <div className={styles.swatches}>
          {COLOURS.map((c) => (
            <div key={c.name} className={styles.swatch}>
              <span className={styles.chipColour} style={{ background: `var(${c.name})` }} />
              <Mono>{c.name}</Mono>
              <span className={styles.note}>{c.note}</span>
            </div>
          ))}
        </div>
        <Eyebrow>Medical marks: marks only, never chrome</Eyebrow>
        <div className={styles.swatches}>
          {MARKS.map((c) => (
            <div key={c.name} className={styles.swatch}>
              <span className={styles.chipColour} style={{ background: `var(${c.name})` }} />
              <Mono>{c.name}</Mono>
              <span className={styles.note}>{c.note}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section id="glass" eyebrow="5 · Liquid glass" title="Light glass for buttons and chips">
        <div className={styles.glassRow}>
          <Glass className={styles.glassTile}><Mono>.glass</Mono></Glass>
          <Glass live className={styles.glassTile}><Mono>.glass.is-live</Mono></Glass>
        </div>

        <Eyebrow>5.1 · Buttons</Eyebrow>
        <div className={styles.row}>
          <Button variant="primary"><Send size={16} strokeWidth={1.8} />Send to patient</Button>
          <Button variant="quiet">Change style</Button>
          <Button variant="quiet" disabled>Disabled</Button>
        </div>

        <Eyebrow>Question chips · the selected one is live</Eyebrow>
        <div className={styles.chipColumn}>
          {CHIPS.map((c) => (
            <Chip key={c} live={c === chip} onClick={() => setChip(c)}>{c}</Chip>
          ))}
        </div>

        <Eyebrow>5.2 · Nav pill and CTA</Eyebrow>
        <div className={styles.row}>
          <CtaButton>Start the visit</CtaButton>
          <CtaLink href="#motion">Jump to motion</CtaLink>
        </div>
      </Section>

      <Section id="dark" eyebrow="5.3 · Dark glass" title="Dark panels over the 3D scene">
        <div className={styles.scene}>
          <div className={styles.sceneSide}>
            <Segmented label="Board style" options={[...STYLES]} value={style} onChange={setStyle} />
            <PanelList
              active={row}
              onSelect={setRow}
              items={[
                { id: "overview", label: "Overview", dot: "var(--accent-alt)" },
                { id: "marks", label: "Marks", dot: "var(--mark-damaged)" },
                { id: "notes", label: "Notes", dot: "var(--mark-important)" },
                { id: "sources", label: "Sources", dot: "var(--mark-info)" },
              ]}
            />
          </div>
          <Showcase className={styles.showcase}>
            <Eyebrow className={styles.darkEyebrow}>Sample card</Eyebrow>
            <p className={styles.showcaseTitle}>Dark glass info card</p>
            <p className={styles.showcaseBody}>Sits on top of the body in live doctor mode. Sample text only.</p>
          </Showcase>
          <DarkPanel className={styles.pillBar}>
            <Mono className={styles.darkMono}>Stand-in backdrop, not the 3D body · blur 18 · saturate 150%</Mono>
          </DarkPanel>
        </div>
      </Section>

      <Section id="shape" eyebrow="6 · Shape and space" title="Radii and spacing">
        <div className={styles.row}>
          <div className={styles.radius} style={{ borderRadius: "var(--radius-card)" }}><Mono>14px</Mono></div>
          <div className={styles.radius} style={{ borderRadius: "var(--radius-control)" }}><Mono>10px</Mono></div>
          <div className={styles.radius} style={{ borderRadius: "var(--radius-pill)" }}><Mono>999px</Mono></div>
        </div>
        <div className={styles.spaces}>
          {SPACES.map((n, i) => (
            <div key={n} className={styles.space}>
              <span className={styles.spaceBar} style={{ width: `var(--space-${n})` }} />
              <Mono>--space-{n} · {SPACE_PX[i]}px</Mono>
            </div>
          ))}
        </div>
      </Section>

      <Section id="motion" eyebrow="7 · Motion" title="Fade up, press, words after the frame">
        <div className={styles.row}>
          <Button variant="quiet" onClick={() => setReplay((r) => r + 1)}>Replay</Button>
          <Mono>140 / 220 / 320 ms · enter cubic-bezier(.22,1,.36,1)</Mono>
        </div>
        <div key={replay} className={styles.motionDemo}>
          <FadeUp><Glass className={styles.frame}><Mono>frame</Mono></Glass></FadeUp>
          <LineReveal
            className={styles.lines}
            lines={["Sample line one follows the frame by 120 ms.", "Each next line waits 20 ms more.", "Reduced motion turns this into a plain fade."]}
          />
        </div>
      </Section>
    </div>
  );
}
