/**
 * Konfiguration für die Installation ohne Rechner (Deploy-Button + Workers Builds), ohne Abhängigkeiten.
 *
 * Das Repository des Kunden ist eine Kopie von deploy/ und enthält nur die Einstellungen seiner Installation
 * (wrangler.jsonc). Der Code und die Infrastruktur (Bindings, Cron, Queues …) kommen bei jedem Build aus der
 * aktuellen SendSeal-Version: cloudToml() nimmt deren apps/backend/wrangler.toml als Grundlage und setzt die
 * Werte des Kunden ein. So bekommt eine Installation mit einem Update auch neue Bindings, ohne dass im
 * Repository des Kunden etwas geändert werden muss.
 *
 * Regeln:
 *  - name aus dem Kunden-Repository (Workers Builds deployt auf den Worker dieses Namens).
 *  - keep_vars = true: Variablen aus dem Cloudflare-Dashboard bleiben bei Deploys erhalten.
 *  - Installationswerte der Vorlage (z. B. MAIL_FROM) werden entfernt, dann gelten die nicht leeren [vars]
 *    des Kunden. Leere Werte bleiben weg, damit eine im Dashboard gesetzte Variable gilt.
 *  - Ressourcennamen folgen dem Worker-Namen (für "sendseal" dieselben wie bei pnpm cli setup), IDs aus dem
 *    Kunden-Repository werden übernommen. Fehlen sie, legt Wrangler die Ressourcen an bzw. erbt sie vom
 *    laufenden Worker.
 *  - routes nur, wenn der Kunde sie einträgt. Sonst verwaltet er eigene Domains im Dashboard; Wrangler
 *    lässt sie dann unverändert.
 */

/** [vars] der Vorlage, die zum Code gehören und bleiben */
export const CODE_VARS = ["ENVIRONMENT", "FORM_CACHE_TTL"];

/** Werte einer Installation: kommen aus dem Kunden-Repository oder dem Dashboard, nie aus der Vorlage */
export const INSTALL_VARS = [
  "MAIL_FROM",
  "PUBLIC_BASE_URL",
  "BOOTSTRAP_ADMIN_EMAIL",
  "ACCESS_TEAM_DOMAIN",
  "ACCESS_AUD",
  "TURNSTILE_SITE_KEY",
  "PRIVACY_URL",
  "PRIVACY_URL_EN",
  "TELEGRAM_BOT_USERNAME",
  "UPDATE_CHECK",
  "AUTO_UPDATE",
  "IMPRINT",
  "IMPRINT_NAME",
  "IMPRINT_ADDRESS",
  "IMPRINT_COUNTRY",
  "IMPRINT_EMAIL",
  "IMPRINT_EMAIL_EN",
  "IMPRINT_PHONE",
  "IMPRINT_FAX",
];

/** gehören als Secret ins Dashboard, nie als Klartext ins Repository */
export const SECRET_NAMES = ["SECRETS_KEY", "TURNSTILE_SECRET", "TELEGRAM_BOT_TOKEN", "UPDATE_DEPLOY_HOOK"];

export class CloudConfigError extends Error {}

/** JSON mit Kommentaren und abschließenden Kommas (wrangler.jsonc) */
export function parseJsonc(text) {
  let out = "";
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (inString) {
      out += c;
      if (c === "\\") {
        out += n ?? "";
        i += 2;
        continue;
      }
      if (c === '"') inString = false;
      i++;
    } else if (c === '"') {
      inString = true;
      out += c;
      i++;
    } else if (c === "/" && n === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "/" && n === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  try {
    return JSON.parse(dropTrailingCommas(out));
  } catch (err) {
    throw new CloudConfigError(`wrangler.jsonc ist kein gültiges JSON: ${err instanceof Error ? err.message : err}`);
  }
}

/** entfernt Kommas direkt vor } oder ] – nur außerhalb von Strings */
function dropTrailingCommas(text) {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === "\\") out += text[++i] ?? "";
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === ",") {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] !== "}" && text[j] !== "]") out += c;
    } else out += c;
  }
  return out;
}

const NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const VAR_KEY = /^[A-Z][A-Z0-9_]*$/;

/**
 * Liest die Einstellungen aus der wrangler.jsonc des Kunden.
 * @returns {{ name: string, vars: Record<string,string>, d1?: {name?: string, id?: string}, kvId?: string,
 *   routes?: Array<string | {pattern: string, custom_domain?: boolean, zone_name?: string}>, workersDev?: boolean,
 *   filesBucket?: string }}
 */
export function siteSettings(cfg) {
  if (!cfg || typeof cfg !== "object") throw new CloudConfigError("wrangler.jsonc: Objekt erwartet");
  const name = String(cfg.name ?? "").trim();
  if (!NAME.test(name)) throw new CloudConfigError(`wrangler.jsonc: "name" muss ein Worker-Name sein (Kleinbuchstaben, Ziffern, -), ist: ${JSON.stringify(cfg.name)}`);

  const vars = {};
  for (const [key, raw] of Object.entries(cfg.vars ?? {})) {
    if (!VAR_KEY.test(key)) throw new CloudConfigError(`wrangler.jsonc: ungültiger Variablenname ${key}`);
    if (SECRET_NAMES.includes(key)) {
      throw new CloudConfigError(`wrangler.jsonc: ${key} ist geheim und gehört nicht ins Repository, sondern als Secret ins Cloudflare-Dashboard (Worker → Einstellungen → Variablen und Geheimnisse).`);
    }
    if (raw === null || raw === undefined) continue;
    if (typeof raw === "object") throw new CloudConfigError(`wrangler.jsonc: ${key} muss Text sein`);
    const value = String(raw).trim();
    if (value !== "") vars[key] = value;
  }

  const s = { name, vars };
  const db = (cfg.d1_databases ?? []).find((d) => d?.binding === "DB");
  if (db) s.d1 = { name: str(db.database_name), id: str(db.database_id) };
  const kv = (cfg.kv_namespaces ?? []).find((k) => k?.binding === "FORMS_CACHE");
  if (kv && str(kv.id)) s.kvId = str(kv.id);
  const files = (cfg.r2_buckets ?? []).find((b) => b?.binding === "FILES");
  if (files) s.filesBucket = str(files.bucket_name) ?? `${name}-files`;
  const routes = cfg.routes ?? (cfg.route ? [cfg.route] : undefined);
  if (routes !== undefined) {
    if (!Array.isArray(routes)) throw new CloudConfigError("wrangler.jsonc: routes muss eine Liste sein");
    s.routes = routes.map((r) => {
      if (typeof r === "string" && r.trim()) return r.trim();
      if (r && typeof r === "object" && typeof r.pattern === "string" && r.pattern.trim()) {
        const o = { pattern: r.pattern.trim() };
        if (r.custom_domain === true) o.custom_domain = true;
        if (typeof r.zone_name === "string") o.zone_name = r.zone_name;
        return o;
      }
      throw new CloudConfigError(`wrangler.jsonc: ungültige Route ${JSON.stringify(r)}`);
    });
  }
  if (typeof cfg.workers_dev === "boolean") s.workersDev = cfg.workers_dev;
  return s;
}

function str(v) {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

/** TOML-String (Basic String) */
export function q(value) {
  const control = [...value].some((ch) => {
    const c = ch.charCodeAt(0);
    return (c < 0x20 && c !== 0x09 && c !== 0x0a) || c === 0x7f;
  });
  if (control) throw new CloudConfigError(`Steuerzeichen in Wert: ${JSON.stringify(value)}`);
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t")}"`;
}

const SECTION = /^\s*\[/;

/** Index der ersten Abschnittszeile (Ende der obersten Ebene) */
function topEnd(lines) {
  const i = lines.findIndex((l) => SECTION.test(l));
  return i < 0 ? lines.length : i;
}

/** Bereich [start, end) des Abschnitts mit genau dieser Kopfzeile, bei [[…]] den n-ten, dessen Zeilen match erfüllen */
function findBlock(lines, header, match = () => true) {
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() !== header) continue;
    let end = i + 1;
    while (end < lines.length && !SECTION.test(lines[end])) end++;
    if (match(lines.slice(i + 1, end))) return [i, end];
  }
  return null;
}

/** Setzt key = value in einem Bereich (vorhandene aktive Zeile ersetzen, sonst nach der Kopfzeile einfügen) */
function setInBlock(lines, [start, end], key, value) {
  const re = new RegExp(`^\\s*${key}\\s*=`);
  for (let i = start + 1; i < end; i++) {
    if (re.test(lines[i])) {
      lines[i] = `${key} = ${value}`;
      return;
    }
  }
  lines.splice(start + 1, 0, `${key} = ${value}`);
}

function setTop(lines, key, value) {
  const end = topEnd(lines);
  const re = new RegExp(`^\\s*${key}\\s*=`);
  for (let i = 0; i < end; i++) {
    if (re.test(lines[i])) {
      lines[i] = `${key} = ${value}`;
      return;
    }
  }
  const nameAt = lines.findIndex((l, i) => i < end && /^\s*name\s*=/.test(l));
  lines.splice(nameAt >= 0 ? nameAt + 1 : 0, 0, `${key} = ${value}`);
}

const hasLine = (re) => (block) => block.some((l) => re.test(l));

/** [vars]-Zeilen: aktive Schlüssel der Vorlage */
export function activeVars(toml) {
  const lines = toml.split("\n");
  const b = findBlock(lines, "[vars]");
  if (!b) return [];
  return lines
    .slice(b[0] + 1, b[1])
    .map((l) => /^\s*([A-Z][A-Z0-9_]*)\s*=/.exec(l)?.[1])
    .filter(Boolean);
}

function tomlRoute(r) {
  if (typeof r === "string") return q(r);
  const parts = [`pattern = ${q(r.pattern)}`];
  if (r.custom_domain) parts.push("custom_domain = true");
  if (r.zone_name) parts.push(`zone_name = ${q(r.zone_name)}`);
  return `{ ${parts.join(", ")} }`;
}

/**
 * Baut die wrangler.toml für den Build aus der Vorlage (apps/backend/wrangler.toml) und den Einstellungen.
 * @param {string} base
 * @param {ReturnType<typeof siteSettings>} site
 */
export function cloudToml(base, site) {
  const unknown = activeVars(base).filter((k) => !CODE_VARS.includes(k) && !INSTALL_VARS.includes(k));
  if (unknown.length) throw new CloudConfigError(`Vorlage: Variable(n) ${unknown.join(", ")} weder CODE_VARS noch INSTALL_VARS zugeordnet`);

  const lines = base.split("\n");
  setTop(lines, "name", q(site.name));
  setTop(lines, "keep_vars", "true");
  if (site.workersDev !== undefined) setTop(lines, "workers_dev", String(site.workersDev));
  // auskommentierte Beispiel-Routen der Vorlage stören nicht; aktive ersetzen
  const end = topEnd(lines);
  for (let i = end - 1; i >= 0; i--) if (/^\s*routes?\s*=/.test(lines[i])) lines.splice(i, 1);
  if (site.routes?.length) setTop(lines, "routes", `[${site.routes.map(tomlRoute).join(", ")}]`);

  // [vars]: Installationswerte der Vorlage raus, dann die des Kunden
  let vars = findBlock(lines, "[vars]");
  if (!vars) {
    lines.push("", "[vars]");
    vars = [lines.length - 1, lines.length];
  }
  for (let i = vars[1] - 1; i > vars[0]; i--) {
    const key = /^\s*([A-Z][A-Z0-9_]*)\s*=/.exec(lines[i])?.[1];
    if (key && INSTALL_VARS.includes(key)) lines.splice(i, 1);
  }
  for (const [key, value] of Object.entries(site.vars)) {
    const b = findBlock(lines, "[vars]");
    const re = new RegExp(`^\\s*${key}\\s*=`);
    const at = lines.slice(b[0] + 1, b[1]).findIndex((l) => re.test(l));
    if (at >= 0) lines[b[0] + 1 + at] = `${key} = ${q(value)}`;
    else {
      let pos = b[1];
      while (pos > b[0] + 1 && lines[pos - 1].trim() === "") pos--;
      lines.splice(pos, 0, `${key} = ${q(value)}`);
    }
  }

  // Ressourcen
  const db = findBlock(lines, "[[d1_databases]]", hasLine(/^\s*binding\s*=\s*"DB"/));
  if (!db) throw new CloudConfigError('Vorlage: [[d1_databases]] mit binding = "DB" fehlt');
  setInBlock(lines, db, "database_name", q(site.d1?.name ?? site.name));
  if (site.d1?.id) setInBlock(lines, findBlock(lines, "[[d1_databases]]", hasLine(/^\s*binding\s*=\s*"DB"/)), "database_id", q(site.d1.id));
  if (site.kvId) {
    const kv = findBlock(lines, "[[kv_namespaces]]", hasLine(/^\s*binding\s*=\s*"FORMS_CACHE"/));
    if (!kv) throw new CloudConfigError('Vorlage: [[kv_namespaces]] mit binding = "FORMS_CACHE" fehlt');
    setInBlock(lines, kv, "id", q(site.kvId));
  }

  let text = lines.join("\n");
  if (site.name !== "sendseal") {
    text = text
      .replace(/"sendseal-delivery-dlq"/g, q(`${site.name}-delivery-dlq`))
      .replace(/"sendseal-delivery"/g, q(`${site.name}-delivery`))
      .replace(/"sendseal_events"/g, q(`${site.name.replace(/-/g, "_")}_events`));
  }
  if (site.filesBucket) text = enableFiles(text, site.filesBucket);
  return text;
}

/** Schaltet den auskommentierten R2-Block der Vorlage ein */
function enableFiles(text, bucket) {
  const re = /^#\s*\[\[r2_buckets\]\]\s*\n#\s*binding\s*=\s*"FILES"\s*\n#\s*bucket_name\s*=\s*"[^"]*"\s*$/m;
  if (!re.test(text)) throw new CloudConfigError("Vorlage: auskommentierter R2-Block für FILES nicht gefunden");
  return text.replace(re, `[[r2_buckets]]\nbinding = "FILES"\nbucket_name = ${q(bucket)}`);
}
