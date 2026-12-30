import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (
            id.includes("/react/") ||
            id.includes("\\react\\") ||
            id.includes("/react-dom/") ||
            id.includes("\\react-dom\\") ||
            id.includes("/scheduler/") ||
            id.includes("\\scheduler\\")
          ) {
            return "vendor-react";
          }
          if (
            id.includes("/motion/") ||
            id.includes("\\motion\\") ||
            id.includes("/framer-motion/") ||
            id.includes("\\framer-motion\\") ||
            id.includes("/motion-dom/") ||
            id.includes("\\motion-dom\\") ||
            id.includes("/motion-utils/") ||
            id.includes("\\motion-utils\\") ||
            id.includes("/bezier-easing/") ||
            id.includes("\\bezier-easing\\")
          ) {
            return "vendor-motion";
          }
          if (
            id.includes("/lucide-react/") ||
            id.includes("\\lucide-react\\") ||
            id.includes("/@tanstack/") ||
            id.includes("\\@tanstack\\") ||
            id.includes("/zustand/") ||
            id.includes("\\zustand\\") ||
            id.includes("/@tauri-apps/") ||
            id.includes("\\@tauri-apps\\")
          ) {
            return "vendor-ui";
          }
        },
      },
    },
  },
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
      ignored: ["**/src-tauri/**"],
    },
  },
});
