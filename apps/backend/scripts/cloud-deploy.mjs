#!/usr/bin/env node
/**
 * Deploy für die Installation ohne Rechner. Aufgerufen von sendseal.mjs im Repository des Kunden
 * (Kopie von deploy/) in Cloudflare Workers Builds, nachdem es diese SendSeal-Version heruntergeladen hat:
 *
 *   node apps/backend/scripts/cloud-deploy.mjs --site <Ordner mit wrangler.jsonc> [--bootstrap <n>] [--dry-run]
 *
 * 1. Abhängigkeiten installieren (pnpm, Version aus package.json → packageManager)
 * 2. wrangler.cloud.toml aus apps/backend/wrangler.toml + Einstellungen des Kunden (scripts/cloud-config.mjs)
 * 3. Static Assets bauen (embed.js, Dashboard, /open/)
 * 4. scripts/deploy.mjs: Migrationen und Worker in der richtigen Reihenfolge
 *
 * Umgebungsvariablen (nur für Tests): SENDSEAL_SKIP_INSTALL=1, SENDSEAL_SKIP_ASSETS=1, SENDSEAL_WRANGLER.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CloudConfigError, cloudToml, parseJsonc, siteSettings } from "./cloud-config.mjs";

const BACKEND = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = resolve(BACKEND, "../..");
const OUT = "wrangler.cloud.toml";
/** Bootstrap-Versionen (deploy/sendseal.mjs), die dieses Skript versteht */
const BOOTSTRAP_SUPPORTED = [1];

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const dryRun = args.includes("--dry-run");
const siteDir = resolve(opt("--site") ?? process.cwd());
const bootstrap = Number(opt("--bootstrap") ?? 1);

function fail(msg) {
  console.error(`\n✘ ${msg}`);
  process.exit(1);
}

/** Umgebung für Installation und Build: ohne die Cloudflare-Zugangsdaten, die braucht nur der Deploy selbst */
const BUILD_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLOUDFLARE|CF)_/i.test(k)));

function sh(label, cmd, cmdArgs, { base = process.env, ...opts } = {}) {
  console.log(`\n▶ ${label}`);
  const res = spawnSync(cmd, cmdArgs, { stdio: "inherit", cwd: ROOT, ...opts, env: { ...base, ...opts.env } });
  if (res.error) return { ok: false, error: res.error };
  return { ok: res.status === 0 };
}

const PKG = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
const VERSION = PKG.version;
/** Genau die pnpm-Version aus package.json – nie irgendeine neueste */
const PNPM = PKG.packageManager;
console.log(`SendSeal ${VERSION} – Installation ohne Rechner`);
if (!BOOTSTRAP_SUPPORTED.includes(bootstrap)) {
  console.warn(`⚠ Unbekannte Version von sendseal.mjs (${bootstrap}). Bitte die Datei aus deploy/ im SendSeal-Repository übernehmen.`);
}

// 1. Einstellungen lesen – zuerst, damit Fehler darin sofort auffallen
const siteFile = ["wrangler.jsonc", "wrangler.json"].map((f) => resolve(siteDir, f)).find((f) => existsSync(f));
if (!siteFile) fail(`Keine wrangler.jsonc in ${siteDir} gefunden.`);
let site;
try {
  site = siteSettings(parseJsonc(readFileSync(siteFile, "utf8")));
} catch (err) {
  if (err instanceof CloudConfigError) fail(err.message);
  throw err;
}
console.log(`  Worker: ${site.name}`);
const shown = Object.keys(site.vars);
console.log(`  Einstellungen aus dem Repository: ${shown.length ? shown.join(", ") : "keine"}`);

// 2. Abhängigkeiten
if (process.env.SENDSEAL_SKIP_INSTALL !== "1") {
  const install = ["install", "--frozen-lockfile"];
  // Workers Builds bringt pnpm über Corepack mit (wählt die Version aus packageManager); sonst npx.
  let res = sh("Abhängigkeiten installieren", "pnpm", install, { base: BUILD_ENV });
  if (!res.ok) res = sh(`Abhängigkeiten installieren (npx ${PNPM})`, "npx", ["--yes", PNPM, ...install], { base: BUILD_ENV });
  if (!res.ok) fail("Abhängigkeiten konnten nicht installiert werden.");
}

// 3. Konfiguration
let toml;
try {
  toml = cloudToml(readFileSync(resolve(BACKEND, "wrangler.toml"), "utf8"), site);
} catch (err) {
  if (err instanceof CloudConfigError) fail(err.message);
  throw err;
}
writeFileSync(resolve(BACKEND, OUT), `# Erzeugt von scripts/cloud-deploy.mjs – nicht bearbeiten\n${toml}`);
console.log(`\n▶ Konfiguration: apps/backend/${OUT}`);

// 4. Assets und Deploy
const pnpm = (label, a) => {
  let res = sh(label, "pnpm", a, { cwd: BACKEND, base: BUILD_ENV });
  if (!res.ok && res.error) res = sh(label, "npx", ["--yes", PNPM, ...a], { cwd: BACKEND, base: BUILD_ENV });
  return res;
};
if (process.env.SENDSEAL_SKIP_ASSETS !== "1" && !pnpm("Static Assets bauen", ["run", "assets", "--strict"]).ok) {
  fail("Static Assets konnten nicht gebaut werden.");
}
const deploy = sh("Deploy", process.execPath, [resolve(BACKEND, "scripts/deploy.mjs"), ...(dryRun ? ["--dry-run"] : [])], {
  cwd: BACKEND,
  env: { SENDSEAL_WRANGLER_CONFIG: OUT, SENDSEAL_CLOUD: "1" },
});
if (!deploy.ok) process.exit(1);
