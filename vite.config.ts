import { defineConfig } from "vite";

// base relativa: funciona igual en GitHub Pages (/teleabierta/) que servido
// desde una carpeta local o un proxy propio.
export default defineConfig({
  base: "./",
  server: {
    port: 5173,
    proxy: {
      "/proxy": "http://localhost:8787",
    },
  },
  build: {
    target: "es2020",
    sourcemap: false,
    // hls.js se carga en un chunk aparte (~580 kB) solo al abrir un canal.
    chunkSizeWarningLimit: 700,
  },
});
