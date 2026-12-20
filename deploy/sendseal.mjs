#!/usr/bin/env node
/**
 * SendSeal-Installation: holt bei jedem Build die aktuelle SendSeal-Version und deployt sie in dieses
 * Cloudflare-Konto. Läuft in Cloudflare Workers Builds (Deploy-Befehl: npm run deploy), ohne Abhängigkeiten.
 *
 * Diese Datei bitte nicht ändern: Sie bleibt in deinem Repository, wie sie ist. Alles Weitere (Konfiguration,
 * Datenbank-Updates, Deploy) erledigt scripts/cloud-deploy.mjs aus der heruntergeladenen SendSeal-Version.
 *
 * Woher (Build-Variablen in Cloudflare unter Einstellungen → Build, beide optional):
 *   SENDSEAL_REPO     GitHub-Repository "owner/repo" (Standard: UPDATE_CHECK aus wrangler.jsonc, sonst das
 *                     SendSeal-Repository) – z. B. ein eigener, geprüfter Fork
 *   SENDSEAL_VERSION  feste Version "x.y.z" statt der neuesten
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const BOOTSTRAP = 1;
const DEFAULT_REPO = "pilotofpackets/contact-mail-services";
const REPO_RE = /^[\w.-]+\/[\w.-]+$/;
const site = process.cwd();
const work = join(site, ".sendseal");

function fail(msg) {
  console.error(`\n✘ ${msg}`);
  process.exit(1);
}

function repo() {
  const env = (process.env.SENDSEAL_REPO ?? "").trim();
  if (env) {
    if (!REPO_RE.test(env)) fail(`SENDSEAL_REPO muss "owner/repo" sein, ist: ${env}`);
    return env;
  }
  const cfg = existsSync(join(site, "wrangler.jsonc")) ? readFileSync(join(site, "wrangler.jsonc"), "utf8") : "";
  const fromCfg = /"UPDATE_CHECK"\s*:\s*"([^"]*)"/.exec(cfg)?.[1]?.trim();
  return fromCfg && REPO_RE.test(fromCfg) ? fromCfg : DEFAULT_REPO;
}

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": `sendseal-bootstrap/${BOOTSTRAP}` } });
      if (res.ok || res.status === 404 || attempt >= 3) return res;
    } catch (err) {
      if (attempt >= 3) throw err;
    }
    await new Promise((r) => setTimeout(r, attempt * 2000));
  }
}

async function latestVersion(r) {
  const url = `https://raw.githubusercontent.com/${r}/main/packages/embed/releases/manifest.json`;
  const res = await get(url);
  if (!res.ok) fail(`Neueste Version nicht abrufbar (${res.status}): ${url}\n  Ist das Repository öffentlich?`);
  const latest = String((await res.json()).latest ?? "");
  if (!/^\d+\.\d+\.\d+$/.test(latest)) fail(`Ungültige Versionsangabe in ${url}`);
  return latest;
}

async function download(r, version) {
  const tag = `https://codeload.github.com/${r}/tar.gz/refs/tags/v${version}`;
  let res = await get(tag);
  let fromMain = false;
  if (res.status === 404 && !process.env.SENDSEAL_VERSION) {
    // Tag (noch) nicht angelegt: der Hauptzweig ist die neueste Version – wird unten geprüft
    res = await get(`https://codeload.github.com/${r}/tar.gz/refs/heads/main`);
    fromMain = true;
  }
  if (!res.ok) fail(`Download von SendSeal ${version} fehlgeschlagen (${res.status}): ${tag}`);
  return { data: Buffer.from(await res.arrayBuffer()), fromMain };
}

const r = repo();
const pinned = (process.env.SENDSEAL_VERSION ?? "").trim().replace(/^v/, "");
if (pinned && !/^\d+\.\d+\.\d+$/.test(pinned)) fail(`SENDSEAL_VERSION muss "x.y.z" sein, ist: ${pinned}`);
const version = pinned || (await latestVersion(r));
console.log(`SendSeal ${version} aus ${r}`);

rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
let fromMain = false;
if (process.env.SENDSEAL_TARBALL) {
  writeFileSync(join(work, "src.tar.gz"), readFileSync(process.env.SENDSEAL_TARBALL)); // nur für Tests
} else {
  const dl = await download(r, version);
  writeFileSync(join(work, "src.tar.gz"), dl.data);
  fromMain = dl.fromMain;
}
const src = join(work, "src");
mkdirSync(src);
const tar = spawnSync("tar", ["-xzf", join(work, "src.tar.gz"), "-C", src, "--strip-components=1"], { stdio: "inherit" });
if (tar.status !== 0) fail("Archiv konnte nicht entpackt werden.");

const got = JSON.parse(readFileSync(join(src, "package.json"), "utf8")).version;
if (got !== version) {
  fail(`Heruntergeladen wurde ${got}, erwartet ${version}${fromMain ? " (Hauptzweig noch nicht auf dem Stand – später erneut versuchen)" : ""}.`);
}

const script = join(src, "apps/backend/scripts/cloud-deploy.mjs");
if (!existsSync(script)) fail(`SendSeal ${version} unterstützt die Installation ohne Rechner nicht (ab 0.48.0).`);
const run = spawnSync(process.execPath, [script, "--site", resolve(site), "--bootstrap", String(BOOTSTRAP), ...process.argv.slice(2)], {
  stdio: "inherit",
  cwd: src,
});
process.exit(run.status ?? 1);
