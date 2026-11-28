import { defineConfig } from "vite";
// base "./" so the built app works from any sub-path (GitHub Pages, Netlify…)
export default defineConfig({ base: "./", build: { outDir: "dist", target: "es2022" } });
