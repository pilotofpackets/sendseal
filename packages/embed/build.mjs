// Baut embed.js als einzelne, minifizierte Datei nach dist/ (wird vom Worker als Static Asset ausgeliefert).
import { build } from "esbuild";

await build({
  entryPoints: ["src/embed.ts"],
  outfile: "dist/embed.js",
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2019"],
  legalComments: "none",
  logLevel: "info",
});
