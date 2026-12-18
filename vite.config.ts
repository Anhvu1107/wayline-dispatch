import { defineConfig } from "vite";
export default defineConfig(({ mode }) => ({
  base: "./",
  build: {
    outDir:
      mode === "overview"
        ? "site-dist"
        : mode === "demo"
          ? "demo-dist"
          : "dist",
    rollupOptions: {
      input: mode === "overview" ? "index.html" : ["index.html", "app.html"],
    },
  },
  define: {
    "import.meta.env.VITE_DEMO": JSON.stringify(mode === "demo" ? "1" : "0"),
  },
}));
