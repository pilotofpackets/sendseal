/**
 * SendSeal CLI – Einrichtung ohne Dashboard (Meilenstein 1).
 *
 *   pnpm cli help
 *
 * Standard ist die lokale Datenbank (wrangler dev). Mit --remote wird die echte D1 auf Cloudflare benutzt.
 * Kanal-Konfigurationen werden mit SENDSEAL_SECRETS_KEY verschlüsselt (derselbe Wert wie das Worker-Secret SECRETS_KEY).
 */
import { chmodSync, readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKey, readKey } from "openpgp";
import { getAdapter, registerBuiltinAdapters } from "@sendseal/channels";
import {
  buildConfigFile,
  CHANNEL_TYPES,
  decryptJson,
  encryptJson,
  EXISTING_SQL,
  EXPORT_SQL,
  compareVersions,
  generateSecretsKey,
  importSecretsKey,
  inlineSql,
  parseConfigFile,
  planImport,
  randomId,
  referencedIds,
  SECRETS_MODES,
  updateSource,
  VERSION,
  type ChannelType,
  type ExistingRows,
  type ExportRows,
  type SecretsMode,
} from "@sendseal/shared";
import { d1, d1File, invalidateForm, q, wranglerExec, type Target } from "./wrangler.js";
import { deleteSecret, existingSecrets, setup } from "./setup.js";
import { collectImprint, describeImprint, imprintToDelete } from "./imprint.js";
import { createInterface } from "node:readline/promises";
import { getVar, setVar, unsetVar } from "./toml.js";

registerBuiltinAdapters();

type Flags = Record<string, string | true>;

function parseArgs(argv: string[]): { cmd: string; flags: Flags; rest: string[] } {
  const [cmd = "help", ...args] = argv;
  const flags: Flags = {};
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=", 2) as [string, string | undefined];
      if (v !== undefined) flags[k] = v;
      else if (args[i + 1] && !args[i + 1]!.startsWith("--")) flags[k] = args[++i]!;
      else flags[k] = true;
    } else rest.push(a);
  }
  return { cmd, flags, rest };
}

function need(flags: Flags, key: string): string {
  const v = flags[key];
  if (typeof v !== "string" || !v) throw new Error(`--${key} fehlt`);
  return v;
}

function list(v: string | true | undefined): string[] {
  return typeof v === "string" ? v.split(",").map((s) => s.trim()).filter(Boolean) : [];
}

async function secretsKey(): Promise<CryptoKey> {
  const s = process.env.SENDSEAL_SECRETS_KEY;
  if (!s) throw new Error("SENDSEAL_SECRETS_KEY ist nicht gesetzt (gleicher Wert wie das Worker-Secret SECRETS_KEY)");
  return importSecretsKey(s);
}

function userIdByEmail(t: Target, email: string): string {
  const row = d1<{ id: string }>(t, `SELECT id FROM users WHERE email = ${q(email)}`)[0];
  if (!row) throw new Error(`Benutzer ${email} nicht gefunden (erst: pnpm cli user:add --email ${email})`);
  return row.id;
}

const commands: Record<string, (f: Flags, t: Target, rest: string[]) => Promise<void> | void> = {
  help() {
    console.log(`SendSeal CLI v${VERSION}

Allgemein:  --remote  echte D1 auf Cloudflare statt lokal

Einrichtung im eigenen Cloudflare-Konto (Erstinstallation, gefahrlos wiederholbar):
  setup        [--mail-from A] [--admin E] [--domain f.example.de] [--files]
               [--access-team T.cloudflareaccess.com --access-aud AUD]
               [--imprint-name N --imprint-address "Straße 1|12345 Ort" --imprint-email E [--imprint-phone P …] | --no-imprint]
               [--dry-run] [--no-deploy] [--yes]   ohne Flags: fragt nach

  imprint      Impressum der Installation ändern (Worker-Secrets, nicht im Repository)
               [--imprint-name … --imprint-address … --imprint-email … --imprint-country DE
                --imprint-email-en … --imprint-phone … --imprint-fax …]   ohne Flags: fragt nach
               --off   bewusst ohne Impressum (IMPRINT = "off", danach deployen)

  status                              Version und offene Datenbank-Migrationen (mit --remote: Cloudflare)
  secrets-key                         neuen SECRETS_KEY erzeugen
  user:add     --email E [--admin]
  form:add     --user E --name N [--origins https://a,https://b] [--redirect URL] [--turnstile]
  form:set     --form ID [--active true|false] [--origins …] [--redirect URL] [--turnstile true|false]
               [--e2e off|pgp|hpke] [--plain email,…]
  channel:add  --user E --type ${CHANNEL_TYPES.join("|")} --label L --config '{…}'
  route:add    --form ID --channel ID [--fallback ID]
  key:add      --form ID --file public.asc [--label L] [--enable]
  keygen       --name N --email E [--out ./keys]   PGP-Schlüsselpaar erzeugen
  telegram:chat-id                    zeigt Chat-IDs (TELEGRAM_BOT_TOKEN, vorher dem Bot schreiben)
  list                                Formulare, Kanäle und Routen anzeigen
  snippet      --form ID [--base https://f.sendseal.de] [--strict-csp]

Konfiguration als Datei (Sicherung, Umzug, Versionsverwaltung):
  config:export --user E [--secrets encrypted|plain|none] [--out sendseal.json]
               encrypted (Standard): nur mit demselben SECRETS_KEY wieder lesbar; plain braucht SENDSEAL_SECRETS_KEY
  config:apply  --user E --file sendseal.json [--dry-run]
               legt an oder überschreibt nach ID; Routen und Schlüssel der Formulare gelten wie in der Datei

Kanal-Konfigurationen:
  email     {"to":"du@sendseal.de"}  oder  {"to":["a@…","b@…"],"cc":["c@…"]}   (alle in Cloudflare als Destination Address bestätigen!)
  telegram  {"chatId":"123456789"}                      (optional "threadId")
  slack     {"webhookUrl":"https://hooks.slack.com/services/…"}
  teams     {"webhookUrl":"https://….logic.azure.com/workflows/…"}
  discord   {"webhookUrl":"https://discord.com/api/webhooks/…"}
  webhook   {"url":"https://…","secret":"mind. 16 Zeichen"}
  smtp      {"host":"smtp.example.de","security":"starttls","username":"…","password":"…",
             "from":"formular@example.de","to":"du@example.de"}   (security: tls|starttls, Port 465/587; "to"/"cc" auch als Liste)
  ntfy      {"topic":"sendseal-k7Qp2x…","priority":4}          (optional "server", "token")
  signal    {"apiUrl":"https://signal.example.de","number":"+49151…","recipients":["+49170…"]}`);
  },

  async setup(f) {
    await setup(f);
  },

  async status(_f, t) {
    console.log(`SendSeal v${VERSION} (Code in diesem Ordner)`);
    await printUpdate();
    console.log("");
    const res = wranglerExec(["d1", "migrations", "list", "DB", t.remote ? "--remote" : "--local"]);
    // eslint-disable-next-line no-control-regex -- ANSI-Farbcodes aus der Wrangler-Ausgabe entfernen
    const out = res.out.replace(/\u001b\[[0-9;]*m/g, "");
    const pending = [...out.matchAll(/(\d{4}_[\w-]+\.sql)/g)].map((m) => m[1]);
    if (!res.ok) throw new Error(`Migrationen konnten nicht geprüft werden:\n${out.trim()}`);
    if (/no migrations to apply/i.test(out) || pending.length === 0) {
      console.log(`Datenbank (${t.remote ? "Cloudflare" : "lokal"}): auf dem neuesten Stand`);
    } else {
      console.log(`Datenbank (${t.remote ? "Cloudflare" : "lokal"}): ${pending.length} Migration(en) offen`);
      for (const p of new Set(pending)) console.log(`   - ${p}`);
      console.log(`\nEinspielen: pnpm --filter @sendseal/backend db:migrate:${t.remote ? "remote" : "local"}` + (t.remote ? "\n(oder komplett: pnpm --filter @sendseal/backend run deploy)" : ""));
    }
  },

  "secrets-key"() {
    console.log(generateSecretsKey());
    console.log("\nSetzen mit:  pnpm --filter @sendseal/backend exec wrangler secret put SECRETS_KEY");
    console.log("Für das CLI: export SENDSEAL_SECRETS_KEY=<derselbe Wert>");
  },

  "user:add"(f, t) {
    const id = randomId(16, "u_");
    d1(t, `INSERT INTO users (id, email, role_id) VALUES (${q(id)}, ${q(need(f, "email"))}, ${f.admin ? 0 : 1})`);
    console.log(`Benutzer angelegt: ${id}`);
  },

  "form:add"(f, t) {
    const userId = userIdByEmail(t, need(f, "user"));
    const id = randomId(16);
    const origins = JSON.stringify(list(f.origins));
    d1(
      t,
      `INSERT INTO forms (id, user_id, name, allowed_origins, redirect_url, turnstile_required)
       VALUES (${q(id)}, ${q(userId)}, ${q(need(f, "name"))}, ${q(origins)}, ${q(typeof f.redirect === "string" ? f.redirect : null)}, ${f.turnstile ? 1 : 0})`,
    );
    console.log(`Formular angelegt: ${id}\nAls Nächstes: Kanal anlegen (channel:add) und verbinden (route:add).`);
  },

  "form:set"(f, t) {
    const id = need(f, "form");
    const sets: string[] = [];
    const bool = (v: string | true) => (v === true || v === "true" || v === "1" ? 1 : 0);
    if (f.active !== undefined) sets.push(`is_active = ${bool(f.active)}`);
    if (f.origins !== undefined) sets.push(`allowed_origins = ${q(JSON.stringify(list(f.origins)))}`);
    if (f.redirect !== undefined) sets.push(`redirect_url = ${q(typeof f.redirect === "string" ? f.redirect : null)}`);
    if (f.turnstile !== undefined) sets.push(`turnstile_required = ${bool(f.turnstile)}`);
    if (f.e2e !== undefined) {
      if (f.e2e !== "off" && f.e2e !== "pgp" && f.e2e !== "hpke") throw new Error("--e2e muss off, pgp oder hpke sein");
      if (f.e2e === "hpke") console.log("Hinweis: Web-Schlüssel werden im Dashboard erzeugt (der private Schlüssel entsteht im Browser).");
      sets.push(`e2e_mode = ${q(f.e2e)}`);
    }
    if (f.plain !== undefined) sets.push(`e2e_plain_fields = ${q(JSON.stringify(list(f.plain)))}`);
    if (sets.length === 0) throw new Error("nichts zu ändern");
    sets.push(`updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`);
    d1(t, `UPDATE forms SET ${sets.join(", ")} WHERE id = ${q(id)}`);
    invalidateForm(t, id);
    console.log(`Formular ${id} aktualisiert.`);
  },

  async "channel:add"(f, t) {
    const userId = userIdByEmail(t, need(f, "user"));
    const type = need(f, "type") as ChannelType;
    const adapter = getAdapter(type);
    if (!adapter) throw new Error(`Unbekannter Kanal-Typ: ${type}`);
    const config = adapter.parseConfig(JSON.parse(need(f, "config")));
    const id = randomId(16, "ch_");
    const encrypted = await encryptJson(await secretsKey(), config, `channel:${id}`);
    // Ziele gehören dem Betreiber selbst; E-Mail-Adressen bestätigt Cloudflare selbst
    d1(
      t,
      `INSERT INTO channels (id, user_id, type, label, config_encrypted, verified_at)
       VALUES (${q(id)}, ${q(userId)}, ${q(type)}, ${q(need(f, "label"))}, ${q(encrypted)}, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
    );
    console.log(`Kanal angelegt: ${id}`);
    if (type === "email") console.log("Hinweis: Die Adresse muss in Cloudflare (Email Service) als Destination Address bestätigt sein.");
  },

  async imprint(f) {
    const toml = new URL("../../apps/backend/wrangler.toml", import.meta.url);
    if (f.off === true) {
      writeFileSync(toml, setVar(readFileSync(toml, "utf8"), "IMPRINT", "off"));
      console.log('IMPRINT = "off" in apps/backend/wrangler.toml gesetzt. Wirksam nach: pnpm --filter @sendseal/backend run deploy');
      return;
    }
    const secrets = existingSecrets();
    if (secrets === null) throw new Error("Der Worker existiert noch nicht (oder Wrangler ist nicht angemeldet). Erst: pnpm cli setup");
    const interactive = process.stdin.isTTY === true && f.yes !== true;
    const rl = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : null;
    let imprint;
    try {
      const ask = rl ? async (q: string, d: string | undefined) => (await rl.question(`${q}${d ? ` [${d}]` : ""}: `)).trim() || d : null;
      if (secrets.includes("IMPRINT_NAME")) console.log("Ein Impressum ist hinterlegt. Secrets lassen sich nicht auslesen – bitte alle Angaben neu eingeben.");
      imprint = await collectImprint(f, ask, {}, "--off");
    } finally {
      rl?.close();
    }
    const dir = mkdtempSync(join(tmpdir(), "sendseal-"));
    try {
      const file = join(dir, "imprint.json");
      writeFileSync(file, JSON.stringify(imprint), { mode: 0o600 });
      const res = wranglerExec(["secret", "bulk", file]);
      if (!res.ok) throw new Error(`Hochladen fehlgeschlagen:\n${res.out.trim()}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    for (const k of imprintToDelete(imprint, secrets)) deleteSecret(k);
    // falls vorher abgeschaltet: wieder einschalten
    const text = readFileSync(toml, "utf8");
    if (getVar(text, "IMPRINT") === "off") {
      writeFileSync(toml, unsetVar(text, "IMPRINT"));
      console.log('IMPRINT = "off" aus wrangler.toml entfernt – nach dem nächsten Deploy ist die Seite wieder da.');
    }
    console.log(`Impressum gespeichert: ${describeImprint(imprint)}\nSofort sichtbar unter /impressum und /imprint.`);
  },

  async "config:export"(f, t) {
    const userId = userIdByEmail(t, need(f, "user"));
    const secrets = (typeof f.secrets === "string" ? f.secrets : "encrypted") as SecretsMode;
    if (!SECRETS_MODES.includes(secrets)) throw new Error(`--secrets: erlaubt sind ${SECRETS_MODES.join(", ")}`);
    const sql = (s: string) => inlineSql({ sql: s, params: [userId] });
    let settings: ExportRows["settings"];
    try {
      settings = d1<{ key: string; value: string }>(t, EXPORT_SQL.settings);
    } catch {
      settings = null; // Migration 0008 fehlt
    }
    const key = secrets === "plain" ? await secretsKey() : null;
    const file = await buildConfigFile(
      {
        channels: d1(t, sql(EXPORT_SQL.channels)),
        forms: d1(t, sql(EXPORT_SQL.forms)),
        keys: d1(t, sql(EXPORT_SQL.keys)),
        routes: d1(t, sql(EXPORT_SQL.routes)),
        settings,
      },
      {
        secrets,
        app: VERSION,
        decrypt: key ? (enc, id) => decryptJson(key, enc, `channel:${id}`) : undefined,
        onSecretError: (id) => console.error(`Hinweis: Kanal ${id} lässt sich nicht entschlüsseln – ohne config exportiert.`),
      },
    );
    const json = `${JSON.stringify(file, null, 2)}\n`;
    if (typeof f.out !== "string") {
      process.stdout.write(json);
      return;
    }
    // Klartext-Geheimnisse: nur für den eigenen Benutzer lesbar
    const mode = secrets === "plain" ? 0o600 : 0o644;
    writeFileSync(f.out, json, { mode });
    chmodSync(f.out, mode); // mode oben gilt nur für neue Dateien
    console.log(`Gespeichert: ${f.out} (${file.forms.length} Formulare, ${file.channels.length} Kanäle, Geheimnisse: ${secrets})`);
    if (secrets === "plain") console.log("Achtung: Die Datei enthält Zugangsdaten im Klartext – nicht einchecken, sicher aufbewahren.");
  },

  async "config:apply"(f, t) {
    const userId = userIdByEmail(t, need(f, "user"));
    let file;
    try {
      file = parseConfigFile(JSON.parse(readFileSync(need(f, "file"), "utf8")));
    } catch (err) {
      if (err instanceof SyntaxError) throw new Error(`Keine gültige JSON-Datei: ${err.message}`, { cause: err });
      throw err;
    }
    const ids = referencedIds(file);
    const lookup = <T>(s: string, list: string[]) => (list.length ? d1<T>(t, inlineSql({ sql: s, params: [JSON.stringify(list)] })) : []);
    const existing: ExistingRows = {
      forms: lookup(EXISTING_SQL.forms, ids.forms),
      channels: lookup(EXISTING_SQL.channels, ids.channels),
      keys: lookup(EXISTING_SQL.keys, ids.keys),
    };
    let key: CryptoKey | null = null;
    const getKey = async () => (key ??= await secretsKey());
    // Probelauf ohne SENDSEAL_SECRETS_KEY: Klartext-Konfigurationen trotzdem prüfen (verschlüsselte nicht)
    const dryNoKey = f["dry-run"] === true && !process.env.SENDSEAL_SECRETS_KEY;
    const plan = await planImport(file, {
      userId,
      allowSettings: true,
      filesAvailable: filesBinding(),
      existing,
      parseChannelConfig: (type, raw) => {
        const adapter = getAdapter(type);
        if (!adapter) throw new Error(`unbekannter Kanal-Typ ${type}`);
        return adapter.parseConfig(raw);
      },
      encrypt: async (config, id) => (dryNoKey ? "dry-run" : encryptJson(await getKey(), config, `channel:${id}`)),
      decrypt: async (enc, id) => decryptJson(await getKey(), enc, `channel:${id}`),
    });
    const s = plan.summary;
    const line = (name: string, x: { created: string[]; updated: string[] }) => `  ${name}: ${x.created.length} neu, ${x.updated.length} aktualisiert`;
    console.log(`${f["dry-run"] ? "Probelauf – es wird nichts geändert" : "Übernehme"} (${t.remote ? "Cloudflare" : "lokal"}):`);
    console.log([line("Kanäle", s.channels), line("Formulare", s.forms), `  Schlüssel: ${s.keys}, Routen: ${s.routes}`, `  Einstellungen: ${s.settings ? "ja" : "nein"}`].join("\n"));
    for (const w of plan.warnings) console.log(`  Hinweis: ${w}`);
    if (f["dry-run"] || plan.statements.length === 0) return;

    const dir = mkdtempSync(join(tmpdir(), "sendseal-"));
    const path = join(dir, "apply.sql");
    try {
      writeFileSync(path, plan.statements.map((st) => `${inlineSql(st)};`).join("\n"), { mode: 0o600 });
      d1File(t, path);
    } finally {
      // enthält verschlüsselte Kanal-Konfigurationen – nicht liegen lassen
      rmSync(dir, { recursive: true, force: true });
    }
    for (const id of plan.formIds) invalidateForm(t, id);
    console.log(`Fertig: ${plan.statements.length} Anweisungen ausgeführt.`);
  },

  "route:add"(f, t) {
    const form = need(f, "form");
    const id = randomId(16, "r_");
    const fb = typeof f.fallback === "string" ? f.fallback : null;
    d1(t, `INSERT INTO form_routes (id, form_id, channel_id, fallback_channel_id) VALUES (${q(id)}, ${q(form)}, ${q(need(f, "channel"))}, ${q(fb)})`);
    invalidateForm(t, form);
    console.log(`Route angelegt: ${id}`);
  },

  async "key:add"(f, t) {
    const form = need(f, "form");
    const armored = readFileSync(need(f, "file"), "utf8");
    const key = await readKey({ armoredKey: armored });
    if (key.isPrivate()) throw new Error("Das ist ein PRIVATER Schlüssel! Nur den öffentlichen Schlüssel hochladen.");
    const fp = key.getFingerprint().toUpperCase();
    const id = randomId(12, "k_");
    d1(
      t,
      `INSERT INTO form_keys (id, form_id, alg, public_key, fingerprint, label)
       VALUES (${q(id)}, ${q(form)}, 'pgp', ${q(key.armor())}, ${q(fp)}, ${q(typeof f.label === "string" ? f.label : null)})`,
    );
    if (f.enable) d1(t, `UPDATE forms SET e2e_mode = 'pgp' WHERE id = ${q(form)}`);
    invalidateForm(t, form);
    console.log(`Schlüssel hinterlegt: ${id}\nFingerprint: ${fp.replace(/(.{4})/g, "$1 ").trim()}`);
    console.log(`Im HTML festlegen: data-fingerprint="${fp}"`);
    if (!f.enable) console.log(`E2E einschalten: pnpm cli form:set --form ${form} --e2e pgp`);
  },

  async keygen(f) {
    const out = typeof f.out === "string" ? f.out : "./keys";
    if (!existsSync(out)) mkdirSync(out, { recursive: true });
    // Nie überschreiben: Ohne den alten privaten Schlüssel sind alle bisherigen Nachrichten verloren
    if (existsSync(join(out, "private.asc"))) throw new Error(`${join(out, "private.asc")} gibt es schon – anderen Ordner angeben (--out) oder die Datei selbst verschieben.`);
    const passphrase = process.env.SENDSEAL_KEY_PASSPHRASE;
    const { publicKey, privateKey } = await generateKey({
      type: "curve25519",
      userIDs: [{ name: need(f, "name"), email: need(f, "email") }],
      format: "armored",
      ...(passphrase ? { passphrase } : {}),
    });
    const fp = (await readKey({ armoredKey: publicKey })).getFingerprint().toUpperCase();
    writeFileSync(join(out, "private.asc"), privateKey, { mode: 0o600, flag: "wx" });
    writeFileSync(join(out, "public.asc"), publicKey);
    console.log(`Schlüsselpaar erzeugt in ${out}/\nFingerprint: ${fp.replace(/(.{4})/g, "$1 ").trim()}`);
    console.log(`
⚠️  private.asc ist dein Generalschlüssel:
   - in Thunderbird importieren (Konten-Einstellungen → Ende-zu-Ende-Verschlüsselung → Schlüssel hinzufügen → Importieren)
   - sicher sichern (z. B. Passwort-Manager) und danach aus diesem Ordner löschen
   - geht er verloren, sind alle verschlüsselten Nachrichten unwiederbringlich unlesbar
   ${passphrase ? "Passphrase aus SENDSEAL_KEY_PASSPHRASE gesetzt." : "Ohne Passphrase erzeugt (SENDSEAL_KEY_PASSPHRASE setzen für eine Passphrase)."}

Öffentlichen Schlüssel hinterlegen:  pnpm cli key:add --form <ID> --file ${out}/public.asc --enable`);
  },

  async "telegram:chat-id"() {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) throw new Error("TELEGRAM_BOT_TOKEN ist nicht gesetzt");
    const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
    const data = (await res.json()) as { ok: boolean; result?: { message?: { chat: { id: number; title?: string; username?: string; type: string } } }[] };
    if (res.status === 409) {
      throw new Error("Für den Bot ist ein Webhook aktiv (Telegram per Link im Dashboard) – dann lieber dort verbinden. Abruf wieder erlauben: https://api.telegram.org/bot<TOKEN>/deleteWebhook");
    }
    if (!data.ok) throw new Error("Telegram hat die Anfrage abgelehnt (Token prüfen)");
    const chats = new Map<number, string>();
    for (const u of data.result ?? []) {
      const c = u.message?.chat;
      if (c) chats.set(c.id, `${c.type} ${c.title ?? c.username ?? ""}`.trim());
    }
    if (chats.size === 0) console.log("Keine Nachrichten gefunden. Schreib dem Bot zuerst eine Nachricht (oder füge ihn zur Gruppe hinzu).");
    for (const [id, label] of chats) console.log(`${id}\t${label}`);
  },

  list(_f, t) {
    const forms = d1<{ id: string; name: string; is_active: number; e2e_mode: string; allowed_origins: string }>(
      t,
      "SELECT id, name, is_active, e2e_mode, allowed_origins FROM forms ORDER BY created_at",
    );
    const routes = d1<{ form_id: string; label: string; type: string; channel_id: string }>(
      t,
      "SELECT r.form_id, c.label, c.type, c.id AS channel_id FROM form_routes r JOIN channels c ON c.id = r.channel_id ORDER BY r.position",
    );
    for (const fm of forms) {
      console.log(`${fm.id}  ${fm.name}  ${fm.is_active ? "aktiv" : "inaktiv"}  E2E:${fm.e2e_mode}  Origins:${fm.allowed_origins}`);
      for (const r of routes.filter((x) => x.form_id === fm.id)) console.log(`   → ${r.type.padEnd(8)} ${r.label} (${r.channel_id})`);
    }
    if (forms.length === 0) console.log("Noch keine Formulare.");
  },

  snippet(f) {
    const id = need(f, "form");
    const base = (typeof f.base === "string" ? f.base : "https://f.sendseal.de").replace(/\/+$/, "");
    const pin = embedPin();
    const scriptTag = pin
      ? `<script src="${base}${pin.path}" integrity="${pin.integrity}" crossorigin="anonymous" defer></script>`
      : `<script src="${base}/embed.js" defer></script>`;
    console.log(`<!-- Ohne JavaScript -->
<form action="${base}/f/${id}" method="POST">
  <input type="text" name="name" required>
  <input type="email" name="email" required>
  <textarea name="message" required></textarea>
  <input type="text" name="_gotcha" style="display:none" tabindex="-1" autocomplete="off">
  <button type="submit">Senden</button>
</form>

<!-- Mit embed.js (AJAX, bei E2E-Formularen zusätzlich data-fingerprint="…" setzen; method="dialog": ohne embed.js wird nichts gesendet)${pin ? `, v${pin.version} per SRI festgeschrieben` : ""} -->
${scriptTag}
<form data-sendseal="${id}" method="dialog">
  …
</form>

<!-- Kontakt-Widget (schwebender Button mit fertigem Formular)${f["strict-csp"] ? ", CSS als Datei für strenge CSP" : ""} -->
${scriptTag.replace("></script>", ` data-widget="${id}" data-widget-title="Schreib uns"${f["strict-csp"] ? ' data-css="link"' : ""}></script>`)}`);
  },
};

/** Neuere Version im Repository? (gleiche Quelle wie der Hinweis im Dashboard, still bei Fehlern) */
async function printUpdate(): Promise<void> {
  const toml = new URL("../../apps/backend/wrangler.toml", import.meta.url);
  const source = updateSource(existsSync(toml) ? getVar(readFileSync(toml, "utf8"), "UPDATE_CHECK") : undefined);
  if (!source) return;
  try {
    const res = await fetch(source.manifestUrl, { signal: AbortSignal.timeout(4000) });
    const latest = res.ok ? ((await res.json()) as { latest?: string }).latest : undefined;
    if (typeof latest !== "string") return;
    if (compareVersions(latest, VERSION) > 0) {
      console.log(`Neue Version verfügbar: v${latest}${source.changelogUrl ? ` (${source.changelogUrl})` : ""}`);
      console.log("Aktualisieren: git pull && pnpm install && pnpm --filter @sendseal/backend run deploy");
    } else {
      console.log("Neueste Version: ja");
    }
  } catch {
    // offline oder privates Repository – kein Hinweis
  }
}

/** Ist in apps/backend/wrangler.toml ein R2-Bucket FILES eingetragen (nicht auskommentiert)? */
function filesBinding(): boolean {
  const toml = new URL("../../apps/backend/wrangler.toml", import.meta.url);
  return existsSync(toml) && /^\s*binding\s*=\s*"FILES"/m.test(readFileSync(toml, "utf8"));
}

/** Neueste veröffentlichte embed.js-Version mit SRI-Hash (packages/embed/releases/manifest.json). */
function embedPin(): { version: string; path: string; integrity: string } | null {
  const file = new URL("../../packages/embed/releases/manifest.json", import.meta.url);
  if (!existsSync(file)) return null;
  const m = JSON.parse(readFileSync(file, "utf8")) as { latest: string | null; versions: Record<string, { "embed.js": { path: string; integrity: string } }> };
  const entry = m.latest ? m.versions[m.latest]?.["embed.js"] : undefined;
  return m.latest && entry ? { version: m.latest, ...entry } : null;
}

async function main(): Promise<void> {
  const { cmd, flags, rest } = parseArgs(process.argv.slice(2));
  const run = commands[cmd];
  if (!run) {
    console.error(`Unbekannter Befehl: ${cmd}\n`);
    commands.help!(flags, { remote: false }, rest);
    process.exit(1);
  }
  await run(flags, { remote: flags.remote === true }, rest);
}

main().catch((err: unknown) => {
  console.error(`Fehler: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
