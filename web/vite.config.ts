import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The API and its keys stay in server/server.mjs on :8787; the dev server only forwards to it.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { "/api": "http://localhost:8787" },
    // The 3D heart is read straight from prototype/heart.json so the frozen reference stays the one copy.
    fs: { allow: [".."] },
  },
});
