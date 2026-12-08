import path from "node:path";
import fs from "node:fs";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

const version = JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8")).version;
const releaseNotesDirectory = path.join(__dirname, "docs/releases");
const compareVersions = (left: string, right: string) => {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
};
const releaseHistory = fs.readdirSync(releaseNotesDirectory)
  .filter((file) => /^v\d+\.\d+\.\d+\.md$/.test(file))
  .map((file) => ({ version: file.slice(1, -3), notes: fs.readFileSync(path.join(releaseNotesDirectory, file), "utf8") }))
  .filter((entry) => compareVersions(entry.version, version) <= 0)
  .sort((left, right) => compareVersions(right.version, left.version));

export default defineConfig({
  define: { __SUYAN_RELEASE_HISTORY__: JSON.stringify(releaseHistory) },
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // Dynamic feature chunks must resolve the exact same React instance as
      // the entry chunk. Without explicit aliases, pnpm's nested dependency
      // paths can make a lazy chunk bundle its own React copy; hooks then see
      // a null dispatcher when that chunk renders under react-dom.
      react: path.resolve(__dirname, "node_modules/react"),
      "react-dom": path.resolve(__dirname, "node_modules/react-dom"),
      "react/jsx-runtime": path.resolve(__dirname, "node_modules/react/jsx-runtime.js"),
      "react/jsx-dev-runtime": path.resolve(__dirname, "node_modules/react/jsx-dev-runtime.js"),
    },
    dedupe: ["react", "react-dom"],
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        voiceStatus: path.resolve(__dirname, "voice-status.html"),
      },
    },
  },
});
