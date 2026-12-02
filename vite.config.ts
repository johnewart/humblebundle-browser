import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// Builds the extension into dist/. Load dist/ via chrome://extensions -> "Load unpacked".
// public/manifest.json is copied as-is.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        library: resolve(__dirname, "library.html"),
        background: resolve(__dirname, "src/background.ts"),
      },
      output: {
        // The manifest references background.js by a fixed name.
        entryFileNames: (chunk) => (chunk.name === "background" ? "background.js" : "assets/[name]-[hash].js"),
      },
    },
  },
});
