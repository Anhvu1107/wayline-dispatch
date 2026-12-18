import { defineConfig } from "vite";
export default defineConfig(({ mode }) => ({
  base: "./",
  define: {
    "import.meta.env.VITE_DEMO": JSON.stringify(mode === "demo" ? "1" : "0"),
  },
}));
