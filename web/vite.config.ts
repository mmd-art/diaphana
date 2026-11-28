import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The API and every vendor key live in server/server.mjs; the browser only ever talks to /api (docs/ARCHITECTURE.md).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:8787" },
  },
});
