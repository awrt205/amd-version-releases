import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { assertReactSingleton } from "./scripts/react-singleton";

// Resolve linked checkouts and Windows SUBST aliases through one physical root.
const projectRoot = fs.realpathSync.native(path.dirname(fileURLToPath(import.meta.url)));
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  root: projectRoot,
  plugins: [react(), assertReactSingleton()],
  resolve: {
    dedupe: ["react", "react-dom", "scheduler"],
    preserveSymlinks: false,
  },
  base: "./",
  esbuild: {
    drop: process.env.NODE_ENV === "production" || process.env.AMDPIT_SECURE_BUILD === "1"
      ? ["console", "debugger"]
      : [],
    legalComments: "none",
  },
  build: {
    sourcemap: false,
    minify: "esbuild",
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, "/");
          if (normalizedId.includes("/node_modules/")) {
            if (
              normalizedId.includes("/node_modules/react/") ||
              normalizedId.includes("/node_modules/react-dom/") ||
              normalizedId.includes("/node_modules/scheduler/") ||
              normalizedId.includes("/node_modules/use-sync-external-store/")
            ) {
              return "react-vendor";
            }
            if (
              normalizedId.includes("/node_modules/i18next/") ||
              normalizedId.includes("/node_modules/react-i18next/")
            ) {
              return "i18n-vendor";
            }
            if (normalizedId.includes("/node_modules/@tauri-apps/")) {
              return "tauri-vendor";
            }
            if (normalizedId.includes("/node_modules/lucide-react/")) {
              return "ui-vendor";
            }
            if (normalizedId.includes("/node_modules/@xterm/")) {
              return "xterm-vendor";
            }
            if (normalizedId.includes("/node_modules/@dnd-kit/")) {
              return "dnd-vendor";
            }
            return "vendor";
          }

          if (normalizedId.includes("/src/i18n/")) {
            return "i18n-core";
          }

          if (
            normalizedId.includes("/src/components/UpdateNotification") ||
            normalizedId.includes("/src/components/VersionJumpNotification") ||
            normalizedId.includes("/src/utils/updater")
          ) {
            return "update-flow";
          }
        },
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri` and the cargo build output
      //    (`target/`), which otherwise triggers EBUSY on Windows while compiling.
      ignored: ["**/src-tauri/**", "**/target/**"],
    },
  },
}));
