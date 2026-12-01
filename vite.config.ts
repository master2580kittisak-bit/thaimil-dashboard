import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { buildInfo } from "./scripts/version.mjs";

const { version, commit } = buildInfo();

export default defineConfig({
  root: "web",
  define: { __APP_VERSION__: JSON.stringify(version), __APP_COMMIT__: JSON.stringify(commit) },
  plugins: [react(), tailwindcss()],
  // ห้ามฝังไฟล์เป็น data: URI เพราะ CSP ของเซิร์ฟเวอร์บล็อกฟอนต์แบบนั้น
  build: { outDir: "../dist/web", emptyOutDir: true, assetsInlineLimit: 0 },
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:3000", "/auth": "http://127.0.0.1:3000", "/healthz": "http://127.0.0.1:3000" },
  },
});
