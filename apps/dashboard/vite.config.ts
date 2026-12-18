import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// Das Dashboard wird als Static Asset unter /admin/ vom Worker ausgeliefert.
// Lokal: `pnpm dev` (Worker auf :8787) und hier `pnpm --filter @sendseal/dashboard dev` – /api wird weitergereicht.
export default defineConfig({
  base: "/admin/",
  plugins: [svelte()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    sourcemap: false,
  },
  server: {
    port: 5173,
    // Origin umschreiben, sonst lehnt der CSRF-Schutz der API die Anfragen ab
    proxy: { "/api": { target: "http://localhost:8787", changeOrigin: true, headers: { origin: "http://localhost:8787" } } },
  },
});
