import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// Entschlüsselungsseite für den E2E-Web-Modus, ausgeliefert unter /open/.
// Bewusst NICHT hinter Cloudflare Access: Beim Login-Redirect ginge der #-Teil mit dem Chiffretext verloren.
// Die Seite braucht kein Netz – die CSP verbietet jede Verbindung (connect-src 'none').
export default defineConfig({
  base: "/open/",
  plugins: [svelte()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    sourcemap: false,
  },
  server: { port: 5174 },
});
