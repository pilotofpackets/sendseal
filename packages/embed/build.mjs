// Baut die Browser-Skripte nach dist/ (werden vom Worker als Static Assets ausgeliefert).
import { build } from "esbuild";

const common = {
  bundle: true,
  minify: true,
  format: "iife",
  legalComments: "none",
  logLevel: "info",
};

// embed.js: klein, wird auf jeder Seite geladen
await build({ ...common, entryPoints: ["src/embed.ts"], outfile: "dist/embed.js", target: ["es2019"] });

// embed-pgp.js: enthält openpgp.js, wird nur bei E2E-Formularen nachgeladen
await build({ ...common, entryPoints: ["src/pgp.ts"], outfile: "dist/embed-pgp.js", target: ["es2020"] });
