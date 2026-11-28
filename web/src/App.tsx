import { KitPreview } from "./kit/KitPreview";
import { CtaLink, Eyebrow } from "./kit";
import styles from "./App.module.css";

// The screens (D-009) come in later tasks; until then the root only points at the kit.
export function App() {
  if (window.location.pathname.replace(/\/$/, "") === "/kit") return <KitPreview />;
  return (
    <main className={styles.home}>
      <Eyebrow>Body Explained</Eyebrow>
      <h1 className={styles.title}>The screens are on their way.</h1>
      <CtaLink href="/kit">Open the UI kit</CtaLink>
    </main>
  );
}
