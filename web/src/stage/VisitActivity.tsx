import { useEffect, useState } from "react";
import { partOf } from "../body3d/atlas";
import { Pill } from "../kit/Pill";
import { readVisitActivity, type VisitActivity as Activity } from "./activity";
import styles from "./VisitActivity.module.css";

const clock = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function VisitActivity({ visitId }: { visitId: string }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Activity[] | "locked" | "unavailable" | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void readVisitActivity(visitId, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult(data);
    });
    return () => controller.abort();
  }, [visitId, attempt]);

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="activity-title">
        <a href={window.location.pathname}>Home</a>
        <h1 id="activity-title">Visit activity</h1>
        {result === "locked" ? <p>Open this link in the browser that created the patient visit.</p> :
          result === "unavailable" ? <p role="status">Visit activity is unavailable. Try refreshing.</p> :
          result === null ? <p role="status">Loading visit activity...</p> :
          result.length === 0 ? <p role="status">No patient activity yet.</p> :
          <ol className={styles.events}>
            {result.map(({ type, detail, at }, index) => {
              const part = partOf("knee", detail) ?? partOf("body", detail);
              return <li key={`${at}:${index}`}><span>{type === "open" ? "Opened the take-home" : `Explored ${part?.label ?? detail}`}</span><time dateTime={at}>{clock.format(new Date(at))}</time></li>;
            })}
          </ol>}
        {result !== "locked" && (
          <Pill tone="glass" disabled={result === null} onClick={() => { setResult(null); setAttempt((value) => value + 1); }}>Refresh activity</Pill>
        )}
      </section>
    </main>
  );
}
