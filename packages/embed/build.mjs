// Baut die Browser-Skripte nach dist/ (werden vom Worker als Static Assets ausgeliefert).
//
//   dist/embed.js              aktuelle Version (ohne SRI einbindbar)
//   dist/embed-pgp.js          openpgp für E2E (Kompatibilität mit embed.js < 0.22)
//   dist/v/pgp-<hash>.js       dasselbe unter Inhalts-Hash – embed.js lädt es MIT SRI
//   dist/v/hpke-<hash>.js      HPKE für den E2E-Web-Modus, ebenfalls nur mit SRI
//   dist/v/widget-<hash>.js    Kontakt-Widget (schwebender Button), nur mit SRI
//
// `node build.mjs --release` legt zusätzlich unveränderliche Kopien in releases/ ab (siehe release.mjs).
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const common = {
  bundle: true,
  minify: true,
  format: "iife",
  legalComments: "none",
  logLevel: "warning",
  write: false,
};

export const sri = (bytes) => `sha384-${createHash("sha384").update(bytes).digest("base64")}`;
const shortHash = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 12);

export async function buildAll() {
  // 1. Krypto-Bundles zuerst: ihre Hashes werden in embed.js eingebaut
  const pgp = (await build({ ...common, entryPoints: ["src/pgp.ts"], target: ["es2020"] })).outputFiles[0].contents;
  const pgpFile = `pgp-${shortHash(pgp)}.js`;
  const pgpIntegrity = sri(pgp);
  const hpke = (await build({ ...common, entryPoints: ["src/hpke.ts"], target: ["es2020"] })).outputFiles[0].contents;
  const hpkeFile = `hpke-${shortHash(hpke)}.js`;
  const hpkeIntegrity = sri(hpke);
  const widget = (await build({ ...common, entryPoints: ["src/widget.ts"], target: ["es2019"] })).outputFiles[0].contents;
  const widgetFile = `widget-${shortHash(widget)}.js`;
  const widgetIntegrity = sri(widget);

  // 2. embed.js: klein, wird auf jeder Seite geladen
  const embed = (
    await build({
      ...common,
      entryPoints: ["src/embed.ts"],
      target: ["es2019"],
      define: {
        __PGP_PATH__: JSON.stringify(`/v/${pgpFile}`),
        __PGP_INTEGRITY__: JSON.stringify(pgpIntegrity),
        __HPKE_PATH__: JSON.stringify(`/v/${hpkeFile}`),
        __HPKE_INTEGRITY__: JSON.stringify(hpkeIntegrity),
        __WIDGET_PATH__: JSON.stringify(`/v/${widgetFile}`),
        __WIDGET_INTEGRITY__: JSON.stringify(widgetIntegrity),
      },
    })
  ).outputFiles[0].contents;

  return { embed, pgp, pgpFile, pgpIntegrity, hpke, hpkeFile, hpkeIntegrity, widget, widgetFile, widgetIntegrity, embedIntegrity: sri(embed) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
const out = await buildAll();
mkdirSync("dist/v", { recursive: true });
writeFileSync("dist/embed.js", out.embed);
writeFileSync("dist/embed-pgp.js", out.pgp);
writeFileSync(`dist/v/${out.pgpFile}`, out.pgp);
writeFileSync(`dist/v/${out.hpkeFile}`, out.hpke);
writeFileSync(`dist/v/${out.widgetFile}`, out.widget);
console.info(
  `embed.js ${(out.embed.length / 1024).toFixed(1)} KB · ${out.pgpFile} ${(out.pgp.length / 1024).toFixed(0)} KB · ${out.hpkeFile} ${(out.hpke.length / 1024).toFixed(0)} KB · ${out.widgetFile} ${(out.widget.length / 1024).toFixed(1)} KB`,
);
}
