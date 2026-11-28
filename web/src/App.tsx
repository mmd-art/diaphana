// Placeholder shell until the app screens land; it only routes to the 3D test page.
import { useEffect, useState } from "react";
import { Body3dDemo } from "./body3d/Body3dDemo";

export function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  if (hash === "#/body3d") return <Body3dDemo />;
  return (
    <main style={{ padding: 56, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontWeight: 400 }}>Body Explained</h1>
      <p><a href="#/body3d">3D heart test page</a></p>
    </main>
  );
}
