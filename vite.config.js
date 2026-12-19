import { defineConfig } from "vite";

export default defineConfig({
  base: "/space-trading-game/",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: { input: "index.html" }
  }
});
