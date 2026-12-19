import { defineConfig } from "vite";

export default defineConfig({
  base: "/space-trading-game/test/",
  build: {
    outDir: "dist-test",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: { input: "test/index.html" }
  }
});
