import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const r = (p: string) => path.resolve(import.meta.dirname, p);
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "./",
  root: r("client/demo"),
  define: { "process.env": "{}" },
  resolve: {
    alias: [
      { find: "@shared", replacement: r("shared") },
      { find: "@", replacement: r("client/src") },
      { find: "node:fs", replacement: r("client/demo/shims/fs.ts") },
      { find: "node:path", replacement: r("client/demo/shims/path.ts") },
      { find: "node:crypto", replacement: r("client/demo/shims/crypto.ts") },
      { find: /^\.\.\/db$/, replacement: r("client/demo/shims/db.ts") },
    ],
  },
  build: { outDir: r("dist-demo"), emptyOutDir: true, chunkSizeWarningLimit: 4000 },
});
