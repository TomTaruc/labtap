import { build } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");
const distDir = resolve(rootDir, "dist");

if (existsSync(distDir)) {
  rmSync(distDir, { recursive: true, force: true });
}
mkdirSync(distDir, { recursive: true });

// 1. Build Side Panel React App
await build({
  root: rootDir,
  base: "./",
  plugins: [react()],
  build: {
    outDir: distDir,
    emptyOutDir: false,
    sourcemap: false,
    rollupOptions: {
      input: {
        sidepanel: resolve(rootDir, "sidepanel.html"),
      },
    },
  },
});

// 2. Build Background Service Worker (self-contained ES module)
await build({
  root: rootDir,
  configFile: false,
  build: {
    outDir: distDir,
    emptyOutDir: false,
    sourcemap: false,
    lib: {
      entry: resolve(rootDir, "src/background/index.ts"),
      name: "LabPilotBackground",
      formats: ["es"],
      fileName: () => "background.js",
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});

// 3. Build Content Script (self-contained IIFE for classic injection)
await build({
  root: rootDir,
  configFile: false,
  build: {
    outDir: distDir,
    emptyOutDir: false,
    sourcemap: false,
    lib: {
      entry: resolve(rootDir, "src/content/index.ts"),
      name: "LabPilotContent",
      formats: ["iife"],
      fileName: () => "content.js",
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});

// 4. Copy manifest.json and icons
cpSync(resolve(rootDir, "public/manifest.json"), resolve(distDir, "manifest.json"));
if (existsSync(resolve(rootDir, "public/icons"))) {
  cpSync(resolve(rootDir, "public/icons"), resolve(distDir, "icons"), { recursive: true });
}

console.log("[LabPilot] Production unpacked extension built in:", distDir);
