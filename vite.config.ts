import { defineConfig } from "vite";
export default defineConfig(({ mode }) => ({
  base: "./",
  build: { outDir: mode === "demo" ? "demo-dist" : "dist" },
  define: {
    "import.meta.env.VITE_DEMO": JSON.stringify(mode === "demo" ? "1" : "0"),
  },
}));
