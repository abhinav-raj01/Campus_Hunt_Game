import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

// Camera + GPS need HTTPS on phones. For local testing run:
//   cloudflared tunnel --url http://localhost:5173
export default defineConfig({
  plugins: [preact()],
  worker: { format: "iife" }, // classic worker so MediaPipe's importScripts works
  server: { port: 5173, allowedHosts: true },
});
