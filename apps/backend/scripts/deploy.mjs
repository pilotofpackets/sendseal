#!/usr/bin/env node
/**
 * Deploy mit D1-Migrationen in der richtigen Reihenfolge (pnpm run deploy, nach pnpm run assets --strict).
 *
 *   Update (D1 existiert):  1. Migrationen   2. neuer Code
 *     Migrationen sind rein additiv (neue Tabellen/Spalten), der laufende alte Code stört sich nicht daran.
 *   Erstinstallation:       1. deploy – legt D1, KV und Queues automatisch an (Wrangler-Provisioning)
 *                           2. Migrationen
 *
 * Vorher: Ohne Impressum (Worker-Secrets IMPRINT_*, siehe checkImprint) oder IMPRINT = "off" bricht der Deploy ab.
 *
 * Umgebungsvariablen:
 *   SENDSEAL_WRANGLER_CONFIG  andere Wrangler-Konfiguration (relativ zu apps/backend), z. B. wrangler.cloud.toml
 *                          aus scripts/cloud-deploy.mjs
 *   SENDSEAL_CLOUD=1       Installation ohne Rechner (Workers Builds): fehlendes Impressum nur als Warnung,
 *                          damit Updates nie daran scheitern; das Dashboard weist Admins darauf hin.
 *   SENDSEAL_SECRETS_FILE  JSON-Datei mit Secrets, die mit dieser Version hochgeladen werden (--secrets-file).
 *                          Ergänzend: vorhandene Secrets bleiben erhalten. Wird von „pnpm cli setup" benutzt.
 *   SENDSEAL_WRANGLER      anderes Wrangler-Programm (nur für Tests)
 *
 * --dry-run zeigt nur die Schritte und baut das Worker-Bundle, ohne etwas hochzuladen.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DB_BINDING = "DB";
const dryRun = process.argv.includes("--dry-run");
const CONFIG = process.env.SENDSEAL_WRANGLER_CONFIG || "wrangler.toml";
const cloud = process.env.SENDSEAL_CLOUD === "1";

function wranglerCommand() {
  if (process.env.SENDSEAL_WRANGLER) return [process.env.SENDSEAL_WRANGLER];
  const local = resolve(BACKEND, "node_modules/.bin/wrangler");
  return [existsSync(local) ? local : "wrangler"];
}

/** Führt Wrangler aus. capture: Ausgabe zurückgeben statt durchreichen. */
function wrangler(args, { capture = false } = {}) {
  const [cmd, ...pre] = wranglerCommand();
  const withConfig = CONFIG === "wrangler.toml" ? args : [...args, "--config", CONFIG];
  const res = spawnSync(cmd, [...pre, ...withConfig], {
    cwd: BACKEND,
    encoding: "utf8",
    // CI=true: Wrangler fragt nicht nach („Ok to proceed?") und arbeitet ohne Terminal
    env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" },
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  return { ok: res.status === 0, out: `${res.stdout ?? ""}${res.stderr ?? ""}` };
}

function run(label, args) {
  console.log(`\n▶ ${label}`);
  if (dryRun && args[0] !== "deploy") {
    console.log(`  (dry-run) wrangler ${args.join(" ")}`);
    return;
  }
  if (!wrangler(args).ok) {
    console.error(`\n✘ ${label} fehlgeschlagen.`);
    process.exit(1);
  }
}

/** true: D1 existiert, false: noch nicht angelegt. Andere Fehler (Login, Netz) brechen ab. */
function databaseExists() {
  const res = wrangler(["d1", "info", DB_BINDING, "--json"], { capture: true });
  if (res.ok) return true;
  if (/not found|couldn't find|could not find|does not exist|7404|\b404\b/i.test(res.out)) return false;
  console.error(`✘ Konnte die D1-Datenbank nicht prüfen:\n${res.out.trim()}`);
  console.error("\nAngemeldet? pnpm --filter @sendseal/backend exec wrangler login");
  process.exit(1);
}

/**
 * Impressum ist Pflicht: Die Angaben gehören jeder Installation (Worker-Secrets IMPRINT_*, pnpm cli setup/imprint),
 * im Repository ist keins vorbelegt. Bewusst ohne: IMPRINT = "off" in wrangler.toml.
 */
function checkImprint() {
  const toml = readFileSync(resolve(BACKEND, CONFIG), "utf8");
  if (/^\s*IMPRINT\s*=\s*"off"/m.test(toml)) return true;
  if (/^\s*IMPRINT_NAME\s*=\s*"[^"]+"/m.test(toml)) return true; // eigene Wahl: als Variable eingetragen
  const file = process.env.SENDSEAL_SECRETS_FILE;
  if (file && existsSync(file) && JSON.parse(readFileSync(file, "utf8")).IMPRINT_NAME) return true;
  if (dryRun) return false; // ohne Verbindung zu Cloudflare nicht prüfbar
  const res = wrangler(["secret", "list", "--format", "json"], { capture: true });
  return res.ok && /"name"\s*:\s*"IMPRINT_NAME"/.test(res.out);
}

if (!checkImprint()) {
  const msg = [
    "Für diese Installation ist kein Impressum hinterlegt.",
    "  Angeben:           pnpm cli imprint        (oder pnpm cli setup)",
    '  Bewusst ohne:      IMPRINT = "off" in apps/backend/wrangler.toml',
  ].join("\n");
  if (cloud) {
    console.warn(
      "⚠ Für diese Installation ist kein Impressum hinterlegt. Im Cloudflare-Dashboard beim Worker unter\n" +
        "  Einstellungen → Variablen und Geheimnisse IMPRINT_NAME, IMPRINT_ADDRESS und IMPRINT_EMAIL eintragen\n" +
        '  (oder bewusst ohne: "IMPRINT": "off" in wrangler.jsonc). Der Deploy läuft weiter.',
    );
  } else if (!dryRun) {
    console.error(`✘ ${msg}`);
    process.exit(1);
  } else {
    console.warn(`⚠ ${msg}\n  (dry-run: geht trotzdem weiter)`);
  }
}

const deployArgs = ["deploy"];
if (process.env.SENDSEAL_SECRETS_FILE) deployArgs.push("--secrets-file", process.env.SENDSEAL_SECRETS_FILE);
if (dryRun) deployArgs.push("--dry-run", "--outdir", "dist");
const migrate = ["d1", "migrations", "apply", DB_BINDING, "--remote"];

if (dryRun) {
  console.log("Dry-run: Update-Reihenfolge wäre Migrationen → deploy (Erstinstallation: deploy → Migrationen).");
  run("Datenbank-Migrationen", migrate);
  run("Worker hochladen", deployArgs);
} else if (databaseExists()) {
  run("Datenbank-Migrationen", migrate);
  run("Worker hochladen", deployArgs);
} else {
  console.log("Erstinstallation: D1, KV und Queues werden beim ersten Deploy angelegt.");
  run("Worker hochladen (legt Ressourcen an)", deployArgs);
  run("Datenbank-Migrationen", migrate);
}
console.log("\n✔ Fertig.");
