/**
 * pnpm cli setup – Erstinstallation (und Wiederholung) in einem Cloudflare-Konto.
 *
 * 1. Wrangler-Anmeldung prüfen
 * 2. Einstellungen in apps/backend/wrangler.toml schreiben (MAIL_FROM, Admin, Domain, Access, R2)
 * 3. Impressum der Installation abfragen (Pflicht, außer --no-imprint) – wird als Worker-Secret gespeichert,
 *    nicht in wrangler.toml, damit im Repository niemandes Angaben vorbelegt sind
 * 4. SECRETS_KEY erzeugen – nur, wenn der Worker noch keinen hat (ein neuer Schlüssel würde alle
 *    gespeicherten Kanal-Ziele unlesbar machen)
 * 5. pnpm run deploy: legt D1, KV und Queues an, lädt den Worker samt Secrets hoch, spielt Migrationen ein
 *
 * Der Schlüssel wird einmal angezeigt und nur über eine temporäre Datei (0600) an Wrangler übergeben,
 * die danach sofort gelöscht wird.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { generateSecretsKey } from "@sendseal/shared";
import { collectImprint, describeImprint, hasImprintFlags, IMPRINT_FIELDS, imprintToDelete, type Imprint } from "./imprint.js";
import { enableR2, getVar, isHostname, setCustomDomain, setVar, unsetVar } from "./toml.js";
import { BACKEND_DIR, wranglerExec } from "./wrangler.js";

type Flags = Record<string, string | true>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// SENDSEAL_WRANGLER_TOML: andere Datei (nur für Tests)
const TOML = process.env.SENDSEAL_WRANGLER_TOML ?? join(BACKEND_DIR, "wrangler.toml");

const str = (v: string | true | undefined): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

async function ask(question: string, fallback: string | undefined, interactive: boolean): Promise<string | undefined> {
  if (!interactive) return fallback;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`${question}${fallback ? ` [${fallback}]` : ""}: `)).trim();
    return answer || fallback;
  } finally {
    rl.close();
  }
}

/** Namen der vorhandenen Secrets; null, wenn der Worker (noch) nicht existiert. */
export function existingSecrets(): string[] | null {
  const res = wranglerExec(["secret", "list", "--format", "json"]);
  if (!res.ok) return null;
  try {
    const start = res.stdout.indexOf("[");
    return (JSON.parse(res.stdout.slice(start)) as { name: string }[]).map((s) => s.name);
  } catch {
    return null;
  }
}

function step(n: number, text: string): void {
  console.log(`\n[${n}/5] ${text}`);
}

export async function setup(flags: Flags): Promise<void> {
  const dryRun = flags["dry-run"] === true;
  const interactive = flags.yes !== true && process.stdin.isTTY === true;

  step(1, "Cloudflare-Anmeldung");
  const who = wranglerExec(["whoami"]);
  if (!who.ok || /not authenticated|not logged in/i.test(who.out)) {
    throw new Error("Wrangler ist nicht angemeldet. Erst:  pnpm --filter @sendseal/backend exec wrangler login");
  }
  const account = /associated with the email (\S+?)\.?\s/i.exec(who.out + " ")?.[1];
  console.log(account ? `  angemeldet als ${account}` : "  angemeldet");

  step(2, "Einstellungen (apps/backend/wrangler.toml)");
  let toml = readFileSync(TOML, "utf8");
  const before = toml;

  const mailFrom = str(flags["mail-from"]) ?? (await ask("  Absender-Adresse (Domain in Cloudflare Email Sending)", getVar(toml, "MAIL_FROM"), interactive));
  if (!mailFrom || !EMAIL.test(mailFrom)) throw new Error("--mail-from: gültige Absender-Adresse angeben, z. B. formular@example.de");
  toml = setVar(toml, "MAIL_FROM", mailFrom);

  const admin = str(flags.admin) ?? (await ask("  E-Mail des ersten Admins (Login über Cloudflare Access)", getVar(toml, "BOOTSTRAP_ADMIN_EMAIL"), interactive));
  if (admin) {
    if (!EMAIL.test(admin)) throw new Error("--admin: gültige E-Mail-Adresse angeben");
    toml = setVar(toml, "BOOTSTRAP_ADMIN_EMAIL", admin.toLowerCase());
  }

  const currentDomain = /^https:\/\/([^/]+)/.exec(getVar(toml, "PUBLIC_BASE_URL") ?? "")?.[1];
  const domain = str(flags.domain) ?? (await ask("  Eigene Domain für den Worker (leer: nur workers.dev)", currentDomain, interactive));
  if (domain) {
    if (!isHostname(domain)) throw new Error("--domain: Hostname ohne https://, z. B. f.example.de");
    toml = setCustomDomain(toml, domain);
    toml = setVar(toml, "PUBLIC_BASE_URL", `https://${domain.toLowerCase()}`);
  }

  const team = str(flags["access-team"]);
  const aud = str(flags["access-aud"]);
  if (team || aud) {
    if (!team || !aud) throw new Error("--access-team und --access-aud gehören zusammen (docs/setup.md, Abschnitt 11)");
    if (!isHostname(team)) throw new Error("--access-team: z. B. meinteam.cloudflareaccess.com");
    toml = setVar(toml, "ACCESS_TEAM_DOMAIN", team);
    toml = setVar(toml, "ACCESS_AUD", aud);
  }
  if (flags.files === true) toml = enableR2(toml);

  // Impressum: aus früheren Versionen noch als Variable eingetragen? Dann als Vorschlag übernehmen und entfernen,
  // sonst kollidiert die Variable mit dem gleichnamigen Secret.
  const legacy: Imprint = {};
  for (const f of IMPRINT_FIELDS) {
    const v = getVar(toml, f.key);
    if (v) legacy[f.key] = v;
    toml = unsetVar(toml, f.key);
  }

  step(3, "Impressum (/impressum, /imprint)");
  const secrets = existingSecrets();
  let imprint: Imprint | null = null;
  if (flags["no-imprint"] === true) {
    toml = setVar(toml, "IMPRINT", "off");
    console.log('  bewusst ohne Impressum (IMPRINT = "off") – SendSeal zeigt dann keine Impressumsseite');
  } else {
    const offBefore = getVar(toml, "IMPRINT") === "off";
    const online = secrets?.includes("IMPRINT_NAME") ?? false;
    let change = hasImprintFlags(flags) || Object.keys(legacy).length > 0 || (!online && !offBefore);
    if (!change && interactive) {
      const answer = await ask(online ? "  Impressum ist hinterlegt. Ändern? (j/N)" : '  Impressum ist abgeschaltet (IMPRINT = "off"). Jetzt angeben? (j/N)', undefined, true);
      change = /^j|^y/i.test(answer ?? "");
    }
    if (change) {
      console.log("  Pflicht für Webseiten in Deutschland (§ 5 DDG). Gezeigt unter /impressum und /imprint, gespeichert als Secret im eigenen Cloudflare-Konto.");
      imprint = await collectImprint(flags, interactive ? (q, d) => ask(q, d, true) : null, legacy);
      toml = unsetVar(toml, "IMPRINT");
      console.log(`  Impressum: ${describeImprint(imprint)}`);
    } else {
      console.log(online ? "  vorhanden – bleibt unverändert (ändern: pnpm cli imprint)" : '  abgeschaltet (IMPRINT = "off")');
    }
  }

  if (toml === before) console.log("  keine Änderungen");
  else if (dryRun) console.log("  (dry-run) würde wrangler.toml ändern:\n" + changedLines(before, toml));
  else {
    writeFileSync(TOML, toml);
    console.log("  gespeichert:\n" + changedLines(before, toml));
  }

  step(4, "SECRETS_KEY");
  let key: string | undefined;
  if (secrets?.includes("SECRETS_KEY")) {
    console.log("  vorhanden – bleibt unverändert (ein neuer Schlüssel würde alle Kanal-Ziele unlesbar machen)");
  } else {
    key = generateSecretsKey();
    console.log(secrets === null ? "  Worker existiert noch nicht – neuer Schlüssel wird erzeugt" : "  fehlt – neuer Schlüssel wird erzeugt");
  }

  // Secrets, die mit diesem Deploy hochgeladen werden
  const upload: Record<string, string> = { ...(key ? { SECRETS_KEY: key } : {}), ...(imprint ?? {}) };
  const names = Object.keys(upload);

  step(5, dryRun ? "Deploy (dry-run)" : "Deploy: Ressourcen, Worker, Migrationen");
  if (dryRun) {
    console.log("  (dry-run) pnpm --filter @sendseal/backend run deploy" + (names.length ? `  mit ${names.join(", ")} per --secrets-file` : ""));
    return;
  }
  if (flags["no-deploy"] === true) {
    console.log("  übersprungen (--no-deploy). Später: pnpm --filter @sendseal/backend run deploy");
    if (imprint) console.log("  Hinweis: Das Impressum wird erst mit dem Deploy hochgeladen – setup ohne --no-deploy erneut ausführen oder pnpm cli imprint.");
    if (key) printKey(key, false);
    return;
  }
  if (key) printKey(key, true);
  const dir = names.length ? mkdtempSync(join(tmpdir(), "sendseal-")) : undefined;
  try {
    const env: Record<string, string> = {};
    if (dir) {
      const file = join(dir, "secrets.json");
      writeFileSync(file, JSON.stringify(upload), { mode: 0o600 });
      env.SENDSEAL_SECRETS_FILE = file;
    }
    const res = spawnSync("pnpm", ["--filter", "@sendseal/backend", "run", "deploy"], {
      cwd: join(BACKEND_DIR, "../.."),
      stdio: "inherit",
      env: { ...process.env, ...env },
    });
    if (res.status !== 0) throw new Error("Deploy fehlgeschlagen (Ausgabe oben). Erneut ausführen ist gefahrlos.");
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
  // geleerte optionale Felder (z. B. Fax) auch online entfernen
  if (imprint && secrets) for (const k of imprintToDelete(imprint, secrets)) deleteSecret(k);
  nextSteps(mailFrom, admin?.toLowerCase(), domain, Boolean(team));
}

/** Löscht ein Worker-Secret (ohne Rückfrage). */
export function deleteSecret(name: string): void {
  const res = wranglerExec(["secret", "delete", name], { env: { CI: "true" } });
  console.log(res.ok ? `  ${name} entfernt` : `  ${name} konnte nicht entfernt werden: ${res.out.trim().split("\n").at(-1)}`);
}

function changedLines(a: string, b: string): string {
  const old = new Set(a.split("\n"));
  const now = new Set(b.split("\n"));
  const removed = a.split("\n").filter((l) => l.trim() && !now.has(l)).map((l) => `    - ${l}`);
  const added = b.split("\n").filter((l) => !old.has(l)).map((l) => `    + ${l}`);
  return [...removed, ...added].join("\n");
}

function printKey(key: string, uploading: boolean): void {
  console.log(`
  ┌──────────────────────────────────────────────────────────────────────┐
  │ SECRETS_KEY (wird nur jetzt angezeigt):                              │
  │   ${key.padEnd(67)}│
  └──────────────────────────────────────────────────────────────────────┘
  - im Passwort-Manager sichern: ohne ihn sind gespeicherte Kanal-Ziele verloren
  - für das CLI:  export SENDSEAL_SECRETS_KEY=<Schlüssel>
  ${uploading ? "- wird jetzt als Worker-Secret hochgeladen" : "- hochladen: pnpm --filter @sendseal/backend exec wrangler secret put SECRETS_KEY"}`);
}

function nextSteps(mailFrom: string, admin: string | undefined, domain: string | undefined, access: boolean): void {
  const domainOf = mailFrom.split("@")[1];
  console.log(`
✔ SendSeal läuft. Noch von Hand im Cloudflare-Dashboard (docs/installation.md):

  1. Email Sending für ${domainOf} einrichten, Email preview ausschalten und jede Ziel-Adresse als „Destination Address" bestätigen
  2. ${access ? "Cloudflare Access ist eingetragen – Anwendung für /admin/* und /api/* prüfen" : "Cloudflare Access für /admin/* und /api/* einrichten, dann:\n       pnpm cli setup --access-team <team>.cloudflareaccess.com --access-aud <AUD>"}
  3. Dashboard öffnen: ${domain ? `https://${domain}/admin/` : "https://sendseal.<dein-subdomain>.workers.dev/admin/"}${admin ? `\n     Anmelden mit ${admin} – der erste Login legt das Admin-Konto an.` : ""}
  4. Optional: Turnstile (TURNSTILE_SITE_KEY, TURNSTILE_SECRET), Telegram (TELEGRAM_BOT_TOKEN)

Updates später:  git pull && pnpm install && pnpm --filter @sendseal/backend run deploy`);
}
