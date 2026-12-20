// Legt die aktuelle Version unveränderlich in releases/ ab:
//
//   releases/v<VERSION>/embed.js   exakt die Datei, deren Hash Webseiten per SRI festschreiben
//   releases/pgp-<hash>.js         openpgp-Bundle (nur neu, wenn es sich ändert)
//   releases/hpke-<hash>.js        HPKE-Bundle für den Web-Modus (dito)
//   releases/widget-<hash>.js      fertige Formulare (dito)
//   releases/widget-<hash>.css     deren CSS (dito)
//   releases/manifest.json         alle Versionen mit integrity-Werten
//
// Aufruf nach jedem Versionssprung:  pnpm --filter @sendseal/embed release
// Eine einmal veröffentlichte Version wird nie überschrieben – geänderter Code braucht eine neue Version.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { buildAll, sri } from "./build.mjs";

const versionTs = readFileSync(new URL("../shared/src/version.ts", import.meta.url), "utf8");
const version = /VERSION\s*=\s*"([^"]+)"/.exec(versionTs)?.[1];
if (!version) throw new Error("VERSION nicht gefunden");

const out = await buildAll();
const dir = `releases/v${version}`;
const embedPath = `${dir}/embed.js`;

if (existsSync(embedPath)) {
  const existing = readFileSync(embedPath);
  if (sri(existing) !== out.embedIntegrity) {
    console.error(`v${version} ist schon veröffentlicht – mit anderem Inhalt. Für geänderten Code die Version erhöhen.`);
    process.exit(1);
  }
  console.info(`v${version} ist bereits veröffentlicht (unverändert).`);
} else {
  mkdirSync(dir, { recursive: true });
  writeFileSync(embedPath, out.embed);
  console.info(`veröffentlicht: ${embedPath}`);
}

for (const [file, bytes] of [[out.pgpFile, out.pgp], [out.hpkeFile, out.hpke], [out.widgetFile, out.widget], [out.cssFile, out.css]]) {
  const path = `releases/${file}`;
  if (!existsSync(path)) {
    writeFileSync(path, bytes);
    console.info(`veröffentlicht: ${path}`);
  }
}

const manifestPath = "releases/manifest.json";
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : { latest: null, versions: {} };
manifest.versions[version] = {
  "embed.js": { path: `/v/${version}/embed.js`, integrity: out.embedIntegrity },
  pgp: { path: `/v/${out.pgpFile}`, integrity: out.pgpIntegrity },
  hpke: { path: `/v/${out.hpkeFile}`, integrity: out.hpkeIntegrity },
  widget: { path: `/v/${out.widgetFile}`, integrity: out.widgetIntegrity },
  "widget.css": { path: `/v/${out.cssFile}`, integrity: out.cssIntegrity },
};
const semver = (v) => v.split(".").map(Number);
const newer = (a, b) => { const [x, y] = [semver(a), semver(b)]; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
if (!manifest.latest || newer(version, manifest.latest)) manifest.latest = version;
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
console.info(`embed.js v${version}  ${out.embedIntegrity}`);
