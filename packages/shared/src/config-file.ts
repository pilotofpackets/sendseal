/**
 * Konfiguration als Datei (ab v0.44): Export, Prüfung und Import-Plan.
 *
 * Eine Datei beschreibt Kanäle, Formulare (mit Routen, Filtern, Spam-Score, Gestaltung und öffentlichen
 * Schlüsseln) und optional die Systemeinstellungen. IDs bleiben erhalten, damit eingebundene Formulare
 * nach einem Umzug weiter funktionieren.
 *
 * Import = Upsert nach ID: Neue Objekte werden angelegt, vorhandene überschrieben, nichts wird gelöscht,
 * was nicht in der Datei steht – außer Routen und Schlüsseln eines Formulars aus der Datei: die gelten
 * vollständig so, wie sie in der Datei stehen.
 *
 * Das Modul ist rein: Es erzeugt SQL mit Parametern (?1, ?2, …). Der Worker führt die Liste als einen
 * D1-Batch aus (atomar), die CLI schreibt sie mit eingesetzten Werten in eine Datei für wrangler d1 execute.
 * Kanal-Geheimnisse: "encrypted" (mit SECRETS_KEY verschlüsselt, nur auf Installationen mit demselben
 * Schlüssel lesbar), "plain" (Klartext, nur die CLI exportiert so) oder gar nicht ("none").
 */
import { CHANNEL_TYPES, type ChannelType, type E2eMode } from "./types.js";
import { ConditionError, hiddenFields, parseCondition, readCondition, type RouteCondition } from "./routing.js";
import { parseFilters, readFilters, type FormFilter } from "./filters.js";
import { parseTemplate, readTemplate, TemplateError } from "./template.js";
import { FileSettingsError, parseFileSettings, readFileSettings, type FileSettings } from "./files.js";
import { parseUiSettings, readUiSettings, UiSettingsError, type UiSettings } from "./ui.js";
import { DEFAULT_SPAM, parseSpamSettings, readSpamSettings, SpamSettingsError, type SpamSettings } from "./spam.js";
import { algForMode, HPKE_ALG, KeyError, parseHpkePublicKey, parsePgpPublicKey } from "./keys.js";
import { randomId } from "./crypto.js";

export const CONFIG_FILE_VERSION = 1;
export const CONFIG_LIMITS = { channels: 100, forms: 100, keysPerForm: 20, routesPerForm: 50 } as const;
/** Grenzen der Systemeinstellungen (gleich wie in der Admin-API) */
export const SETTINGS_LIMITS = { failureRetentionHours: { min: 0, max: 168 }, alertThreshold: { min: 1, max: 20 } } as const;

export type SecretsMode = "encrypted" | "plain" | "none";
export const SECRETS_MODES = ["encrypted", "plain", "none"] as const;

export interface ChannelEntry {
  id: string;
  type: ChannelType;
  label: string;
  /** Klartext-Konfiguration (wird beim Import geprüft und verschlüsselt) */
  config?: unknown;
  /** mit SECRETS_KEY verschlüsselt (Kontext channel:<id>) */
  configEncrypted?: string;
}

export interface KeyEntry {
  id?: string;
  alg: "pgp" | typeof HPKE_ALG;
  publicKey: string;
  label: string | null;
  active: boolean;
}

export interface RouteEntry {
  channel: string;
  fallback: string | null;
  condition: RouteCondition | null;
  template: unknown;
}

export interface FormEntry {
  id: string;
  name: string;
  isActive: boolean;
  redirectUrl: string | null;
  allowedOrigins: string[];
  turnstileRequired: boolean;
  e2eMode: E2eMode;
  e2ePlainFields: string[];
  files: FileSettings | null;
  ui: UiSettings | null;
  filters: FormFilter[];
  spam: SpamSettings | null;
  keys: KeyEntry[];
  routes: RouteEntry[];
}

export interface SettingsEntry {
  alertChannelId: string | null;
  reportChannelId: string | null;
  failureRetentionHours: number;
  alertThreshold: number;
}

export interface ConfigFile {
  sendseal: "config";
  version: number;
  exportedAt?: string;
  app?: string;
  channels: ChannelEntry[];
  forms: FormEntry[];
  settings?: SettingsEntry;
}

export class ConfigFileError extends Error {}

// ---------- Export ----------

/** Abfragen für den Export eines Benutzers (?1 = user_id). Worker und CLI nutzen dieselben. */
export const EXPORT_SQL = {
  channels: "SELECT id, type, label, config_encrypted FROM channels WHERE user_id = ?1 ORDER BY created_at, id",
  forms: `SELECT id, name, is_active, redirect_url, allowed_origins, turnstile_required, e2e_mode, e2e_plain_fields,
                 file_settings, ui_settings, filters, spam_settings
            FROM forms WHERE user_id = ?1 ORDER BY created_at, id`,
  keys: `SELECT k.id, k.form_id, k.alg, k.public_key, k.label, k.active
           FROM form_keys k JOIN forms f ON f.id = k.form_id WHERE f.user_id = ?1 ORDER BY k.created_at, k.id`,
  routes: `SELECT r.form_id, r.channel_id, r.fallback_channel_id, r.condition, r.template, r.position
             FROM form_routes r JOIN forms f ON f.id = r.form_id WHERE f.user_id = ?1 ORDER BY r.position, r.id`,
  settings: "SELECT key, value FROM settings",
} as const;

export interface ExportRows {
  channels: { id: string; type: string; label: string; config_encrypted: string }[];
  forms: {
    id: string;
    name: string;
    is_active: number;
    redirect_url: string | null;
    allowed_origins: string;
    turnstile_required: number;
    e2e_mode: E2eMode;
    e2e_plain_fields: string;
    file_settings: string | null;
    ui_settings: string | null;
    filters: string | null;
    spam_settings: string | null;
  }[];
  keys: { id: string; form_id: string; alg: string; public_key: string; label: string | null; active: number }[];
  routes: { form_id: string; channel_id: string; fallback_channel_id: string | null; condition: string | null; template: string | null; position: number }[];
  /** nur bei Admins/CLI; null = Einstellungen nicht exportieren */
  settings: { key: string; value: string }[] | null;
}

export interface ExportOptions {
  secrets: SecretsMode;
  /** nötig für secrets = "plain" */
  decrypt?: (encrypted: string, channelId: string) => Promise<unknown>;
  /** Kanal ohne lesbare Konfiguration: ohne config exportieren statt abzubrechen */
  onSecretError?: (channelId: string, err: unknown) => void;
  app?: string;
  now?: Date;
}

export async function buildConfigFile(rows: ExportRows, opts: ExportOptions): Promise<ConfigFile> {
  if (opts.secrets === "plain" && !opts.decrypt) throw new ConfigFileError("Für Klartext-Export wird SECRETS_KEY gebraucht.");
  const channels: ChannelEntry[] = [];
  for (const ch of rows.channels) {
    const entry: ChannelEntry = { id: ch.id, type: ch.type as ChannelType, label: ch.label };
    if (opts.secrets === "encrypted") entry.configEncrypted = ch.config_encrypted;
    if (opts.secrets === "plain") {
      try {
        entry.config = await opts.decrypt!(ch.config_encrypted, ch.id);
      } catch (err) {
        if (!opts.onSecretError) throw err;
        opts.onSecretError(ch.id, err);
      }
    }
    channels.push(entry);
  }
  const forms: FormEntry[] = rows.forms.map((f) => ({
    id: f.id,
    name: f.name,
    isActive: f.is_active === 1,
    redirectUrl: f.redirect_url,
    allowedOrigins: jsonList(f.allowed_origins),
    turnstileRequired: f.turnstile_required === 1,
    e2eMode: f.e2e_mode,
    e2ePlainFields: jsonList(f.e2e_plain_fields),
    files: readFileSettings(f.file_settings),
    ui: f.ui_settings ? readUiSettings(f.ui_settings) : null,
    filters: readFilters(f.filters),
    spam: f.spam_settings ? readSpamSettings(f.spam_settings) : null,
    keys: rows.keys
      .filter((k) => k.form_id === f.id)
      .map((k) => ({ id: k.id, alg: k.alg as KeyEntry["alg"], publicKey: k.public_key, label: k.label, active: k.active === 1 })),
    routes: rows.routes
      .filter((r) => r.form_id === f.id)
      .sort((a, b) => a.position - b.position)
      .map((r) => ({ channel: r.channel_id, fallback: r.fallback_channel_id, condition: readCondition(r.condition), template: readTemplate(r.template) })),
  }));
  const file: ConfigFile = {
    sendseal: "config",
    version: CONFIG_FILE_VERSION,
    exportedAt: (opts.now ?? new Date()).toISOString(),
    ...(opts.app ? { app: opts.app } : {}),
    channels,
    forms,
  };
  if (rows.settings) {
    const map = new Map(rows.settings.map((s) => [s.key, s.value]));
    const int = (k: keyof typeof SETTINGS_LIMITS, fallback: number) => {
      const n = Number(map.get(k));
      return Number.isInteger(n) && n >= SETTINGS_LIMITS[k].min && n <= SETTINGS_LIMITS[k].max ? n : fallback;
    };
    file.settings = {
      alertChannelId: map.get("alertChannelId") || null,
      reportChannelId: map.get("reportChannelId") || null,
      failureRetentionHours: int("failureRetentionHours", 0),
      alertThreshold: int("alertThreshold", 3),
    };
  }
  return file;
}

// ---------- Datei prüfen ----------

const ID = /^[0-9A-Za-z_-]{4,64}$/;
const FIELD_NAME = /^[A-Za-z0-9][A-Za-z0-9_.[\]-]{0,63}$/;
type Obj = Record<string, unknown>;

function fail(path: string, message: string): never {
  throw new ConfigFileError(`${path}: ${message}`);
}

function obj(v: unknown, path: string): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) fail(path, "Objekt erwartet");
  return v as Obj;
}

function list(v: unknown, path: string, max: number): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) fail(path, "Liste erwartet");
  if (v.length > max) fail(path, `höchstens ${max} Einträge`);
  return v;
}

function idOf(v: unknown, path: string): string {
  if (typeof v !== "string" || !ID.test(v)) fail(path, "ungültige ID");
  return v;
}

function textOf(v: unknown, path: string, max: number): string {
  if (typeof v !== "string" || v.trim() === "") fail(path, "Text fehlt");
  const t = v.trim();
  if (t.length > max) fail(path, `höchstens ${max} Zeichen`);
  return t;
}

function optText(v: unknown, path: string, max: number): string | null {
  return v === undefined || v === null || v === "" ? null : textOf(v, path, max);
}

function boolOf(v: unknown, path: string, fallback: boolean): boolean {
  if (v === undefined) return fallback;
  if (typeof v !== "boolean") fail(path, "true oder false erwartet");
  return v;
}

function strings(v: unknown, path: string, max: number): string[] {
  const l = list(v, path, max);
  if (l.some((x) => typeof x !== "string")) fail(path, "Liste von Texten erwartet");
  return [...new Set((l as string[]).map((s) => s.trim()).filter(Boolean))];
}

function origins(v: unknown, path: string): string[] {
  return strings(v, path, 20).map((o) => {
    let u: URL;
    try {
      u = new URL(o);
    } catch {
      fail(path, `"${o}" ist keine URL`);
    }
    if (u.protocol !== "https:" && u.protocol !== "http:") fail(path, `"${o}" muss mit https:// beginnen`);
    if ((u.pathname !== "/" && u.pathname !== "") || u.search || u.hash) fail(path, `"${o}" darf keinen Pfad enthalten`);
    return u.origin;
  });
}

function redirect(v: unknown, path: string): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || v.length > 2048) fail(path, "URL erwartet");
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    fail(path, "keine gültige URL");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") fail(path, "muss mit https:// beginnen");
  return u.toString();
}

/** Fehler der geteilten Parser mit Pfad versehen */
function wrap<T>(path: string, fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (
      err instanceof ConditionError ||
      err instanceof TemplateError ||
      err instanceof FileSettingsError ||
      err instanceof UiSettingsError ||
      err instanceof SpamSettingsError
    ) {
      fail(path, err.message);
    }
    throw err;
  }
}

/** Prüft Aufbau und Inhalt einer Konfigurationsdatei (ohne Datenbank). */
export function parseConfigFile(input: unknown): ConfigFile {
  const root = obj(input, "Datei");
  if (root.sendseal !== "config") fail("Datei", 'keine SendSeal-Konfiguration (erwartet "sendseal": "config")');
  if (root.version !== CONFIG_FILE_VERSION) fail("version", `nur Version ${CONFIG_FILE_VERSION} wird unterstützt`);

  const channelIds = new Set<string>();
  const channels = list(root.channels, "channels", CONFIG_LIMITS.channels).map((raw, i): ChannelEntry => {
    const p = `channels[${i}]`;
    const c = obj(raw, p);
    const id = idOf(c.id, `${p}.id`);
    if (channelIds.has(id)) fail(`${p}.id`, `${id} kommt doppelt vor`);
    channelIds.add(id);
    if (typeof c.type !== "string" || !CHANNEL_TYPES.includes(c.type as ChannelType)) fail(`${p}.type`, `erlaubt: ${CHANNEL_TYPES.join(", ")}`);
    const entry: ChannelEntry = { id, type: c.type as ChannelType, label: textOf(c.label, `${p}.label`, 100) };
    if (c.config !== undefined && c.configEncrypted !== undefined) fail(p, "entweder config oder configEncrypted, nicht beides");
    if (c.config !== undefined) entry.config = obj(c.config, `${p}.config`);
    if (c.configEncrypted !== undefined) {
      if (typeof c.configEncrypted !== "string" || c.configEncrypted.length > 64 * 1024) fail(`${p}.configEncrypted`, "Text erwartet");
      entry.configEncrypted = c.configEncrypted;
    }
    return entry;
  });

  const formIds = new Set<string>();
  const forms = list(root.forms, "forms", CONFIG_LIMITS.forms).map((raw, i): FormEntry => {
    const p = `forms[${i}]`;
    const f = obj(raw, p);
    const id = idOf(f.id, `${p}.id`);
    if (formIds.has(id)) fail(`${p}.id`, `${id} kommt doppelt vor`);
    formIds.add(id);
    const e2eMode = (f.e2eMode ?? "off") as E2eMode;
    if (!["off", "pgp", "hpke"].includes(e2eMode)) fail(`${p}.e2eMode`, "erlaubt: off, pgp, hpke");
    const plain = strings(f.e2ePlainFields, `${p}.e2ePlainFields`, 20);
    for (const n of plain) if (!FIELD_NAME.test(n)) fail(`${p}.e2ePlainFields`, `ungültiger Feldname "${n}"`);
    const visible = (cond: RouteCondition | null, path: string) => {
      if (e2eMode === "off") return;
      const hidden = hiddenFields(cond, plain);
      if (hidden.length) fail(path, `${hidden.join(", ")} bei E2E verschlüsselt – als Klartext freigeben oder Bedingung ändern`);
    };

    const filters = wrap(`${p}.filters`, () => parseFilters(f.filters ?? []));
    filters.forEach((x, j) => visible(x.condition, `${p}.filters[${j}]`));

    const keys = list(f.keys, `${p}.keys`, CONFIG_LIMITS.keysPerForm).map((rawKey, j): KeyEntry => {
      const kp = `${p}.keys[${j}]`;
      const k = obj(rawKey, kp);
      const alg = (k.alg ?? "pgp") as KeyEntry["alg"];
      if (alg !== "pgp" && alg !== HPKE_ALG) fail(`${kp}.alg`, `erlaubt: pgp, ${HPKE_ALG}`);
      const entry: KeyEntry = {
        alg,
        publicKey: textOf(k.publicKey, `${kp}.publicKey`, 32 * 1024),
        label: optText(k.label, `${kp}.label`, 100),
        active: boolOf(k.active, `${kp}.active`, true),
      };
      if (k.id !== undefined && k.id !== null) entry.id = idOf(k.id, `${kp}.id`);
      return entry;
    });
    if (e2eMode !== "off" && !keys.some((k) => k.active && k.alg === algForMode(e2eMode))) {
      fail(`${p}.e2eMode`, `E2E „${e2eMode}“ braucht einen aktiven passenden Schlüssel in keys`);
    }

    const routeChannels = new Set<string>();
    const routes = list(f.routes, `${p}.routes`, CONFIG_LIMITS.routesPerForm).map((rawRoute, j): RouteEntry => {
      const rp = `${p}.routes[${j}]`;
      const r = obj(rawRoute, rp);
      const channel = idOf(r.channel, `${rp}.channel`);
      if (routeChannels.has(channel)) fail(`${rp}.channel`, `Kanal ${channel} ist schon verbunden`);
      routeChannels.add(channel);
      const fallback = r.fallback === undefined || r.fallback === null ? null : idOf(r.fallback, `${rp}.fallback`);
      if (fallback === channel) fail(`${rp}.fallback`, "muss ein anderer Kanal sein");
      const condition = wrap(`${rp}.condition`, () => parseCondition(r.condition ?? null));
      visible(condition, `${rp}.condition`);
      const template = wrap(`${rp}.template`, () => parseTemplate(r.template ?? null));
      return { channel, fallback, condition, template };
    });

    return {
      id,
      name: textOf(f.name, `${p}.name`, 100),
      isActive: boolOf(f.isActive, `${p}.isActive`, true),
      redirectUrl: redirect(f.redirectUrl, `${p}.redirectUrl`),
      allowedOrigins: origins(f.allowedOrigins, `${p}.allowedOrigins`),
      turnstileRequired: boolOf(f.turnstileRequired, `${p}.turnstileRequired`, false),
      e2eMode,
      e2ePlainFields: plain,
      files: f.files === undefined || f.files === null ? null : wrap(`${p}.files`, () => parseFileSettings(f.files)),
      ui: f.ui === undefined || f.ui === null ? null : wrap(`${p}.ui`, () => parseUiSettings(f.ui)),
      filters,
      spam: f.spam === undefined || f.spam === null ? null : wrap(`${p}.spam`, () => parseSpamSettings(f.spam)),
      keys,
      routes,
    };
  });

  const file: ConfigFile = { sendseal: "config", version: CONFIG_FILE_VERSION, channels, forms };
  if (typeof root.exportedAt === "string") file.exportedAt = root.exportedAt.slice(0, 40);
  if (typeof root.app === "string") file.app = root.app.slice(0, 40);
  if (root.settings !== undefined && root.settings !== null) {
    const s = obj(root.settings, "settings");
    const int = (k: keyof typeof SETTINGS_LIMITS, fallback: number) => {
      const v = s[k] ?? fallback;
      const { min, max } = SETTINGS_LIMITS[k];
      if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) fail(`settings.${k}`, `Ganzzahl ${min}–${max}`);
      return v;
    };
    file.settings = {
      alertChannelId: s.alertChannelId === undefined || s.alertChannelId === null ? null : idOf(s.alertChannelId, "settings.alertChannelId"),
      reportChannelId: s.reportChannelId === undefined || s.reportChannelId === null ? null : idOf(s.reportChannelId, "settings.reportChannelId"),
      failureRetentionHours: int("failureRetentionHours", 0),
      alertThreshold: int("alertThreshold", 3),
    };
  }
  return file;
}

// ---------- Import-Plan ----------

/** IDs, die der Aufrufer vor dem Planen in der Datenbank nachschlagen muss */
export function referencedIds(file: ConfigFile): { forms: string[]; channels: string[]; keys: string[] } {
  const channels = new Set(file.channels.map((c) => c.id));
  for (const f of file.forms) for (const r of f.routes) [r.channel, r.fallback].forEach((id) => id && channels.add(id));
  if (file.settings) [file.settings.alertChannelId, file.settings.reportChannelId].forEach((id) => id && channels.add(id));
  return {
    forms: file.forms.map((f) => f.id),
    channels: [...channels],
    keys: file.forms.flatMap((f) => f.keys.map((k) => k.id).filter((id): id is string => Boolean(id))),
  };
}

/** Abfragen dazu (?1 = JSON-Liste der IDs) */
export const EXISTING_SQL = {
  forms: "SELECT id, user_id FROM forms WHERE id IN (SELECT value FROM json_each(?1))",
  channels: "SELECT id, user_id, type FROM channels WHERE id IN (SELECT value FROM json_each(?1))",
  keys: "SELECT id, form_id FROM form_keys WHERE id IN (SELECT value FROM json_each(?1))",
} as const;

export interface ExistingRows {
  forms: { id: string; user_id: string }[];
  channels: { id: string; user_id: string; type: string }[];
  keys: { id: string; form_id: string }[];
}

export interface ImportContext {
  /** Besitzer aller importierten Objekte */
  userId: string;
  existing: ExistingRows;
  /** Systemeinstellungen übernehmen (nur Admins/CLI) */
  allowSettings: boolean;
  /** R2-Bucket für Datei-Uploads vorhanden? false = Hinweis bei Formularen mit Uploads */
  filesAvailable?: boolean;
  /**
   * Probelauf: Neue Kanäle ohne lesbare Zugangsdaten nicht ablehnen, sondern in missingConfig melden,
   * damit das Dashboard danach fragen kann. Beim echten Import bleibt es ein Fehler.
   */
  collectMissingConfig?: boolean;
  /** Klartext-Konfiguration eines Kanals prüfen (Adapter.parseConfig); wirft bei Fehlern */
  parseChannelConfig: (type: ChannelType, raw: unknown) => unknown;
  encrypt: (config: unknown, channelId: string) => Promise<string>;
  /** verschlüsselte Konfiguration entschlüsseln; wirft, wenn SECRETS_KEY nicht passt */
  decrypt: (encrypted: string, channelId: string) => Promise<unknown>;
}

export type SqlParam = string | number | null;
export interface SqlStatement {
  sql: string;
  params: SqlParam[];
}

/** Kanal, für den beim Import Zugangsdaten fehlen */
export interface MissingConfig {
  id: string;
  type: ChannelType;
  label: string;
  /** none: Datei ohne Zugangsdaten; other_key: mit einem anderen SECRETS_KEY verschlüsselt */
  reason: "none" | "other_key";
}

export interface ImportPlan {
  statements: SqlStatement[];
  missingConfig: MissingConfig[];
  summary: {
    channels: { created: string[]; updated: string[] };
    forms: { created: string[]; updated: string[] };
    keys: number;
    routes: number;
    settings: boolean;
  };
  warnings: string[];
  /** Formulare, deren Cache danach geleert werden muss */
  formIds: string[];
}

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/** Prüft die Datei gegen den Datenbank-Stand und erzeugt die SQL-Anweisungen. Wirft ConfigFileError. */
export async function planImport(file: ConfigFile, ctx: ImportContext): Promise<ImportPlan> {
  const st: SqlStatement[] = [];
  const add = (sql: string, ...params: SqlParam[]) => st.push({ sql, params });
  const warnings: string[] = [];
  const summary: ImportPlan["summary"] = {
    channels: { created: [], updated: [] },
    forms: { created: [], updated: [] },
    keys: 0,
    routes: 0,
    settings: false,
  };
  const existingForms = new Map(ctx.existing.forms.map((f) => [f.id, f.user_id]));
  const existingChannels = new Map(ctx.existing.channels.map((c) => [c.id, c]));
  const existingKeys = new Map(ctx.existing.keys.map((k) => [k.id, k.form_id]));
  const missingConfig: MissingConfig[] = [];

  // Kanäle
  for (const [i, ch] of file.channels.entries()) {
    const p = `channels[${i}] (${ch.id})`;
    const old = existingChannels.get(ch.id);
    if (old && old.user_id !== ctx.userId) fail(p, "die ID gehört einem anderen Benutzer");
    let encrypted: string | null = null;
    let otherKey = false;
    if (ch.config !== undefined) {
      encrypted = await ctx.encrypt(checkConfig(ctx, ch.type, ch.config, p), ch.id);
    } else if (ch.configEncrypted !== undefined) {
      let plain: unknown;
      try {
        plain = await ctx.decrypt(ch.configEncrypted, ch.id);
      } catch {
        otherKey = true;
      }
      if (!otherKey) {
        checkConfig(ctx, ch.type, plain, p);
        encrypted = ch.configEncrypted;
      }
    }
    if (old) {
      if (old.type !== ch.type && encrypted === null) fail(p, `Typ ${old.type} → ${ch.type} geht nur mit neuer config`);
      if (otherKey) warnings.push(`${ch.id}: Zugangsdaten mit einem anderen SECRETS_KEY verschlüsselt – die vorhandenen bleiben erhalten.`);
      if (encrypted === null) add("UPDATE channels SET label = ?1 WHERE id = ?2", ch.label, ch.id);
      else add("UPDATE channels SET type = ?1, label = ?2, config_encrypted = ?3 WHERE id = ?4", ch.type, ch.label, encrypted, ch.id);
      summary.channels.updated.push(ch.id);
    } else {
      if (encrypted === null) {
        if (ctx.collectMissingConfig) {
          missingConfig.push({ id: ch.id, type: ch.type, label: ch.label, reason: otherKey ? "other_key" : "none" });
          summary.channels.created.push(ch.id);
          continue;
        }
        fail(
          p,
          otherKey
            ? "Zugangsdaten mit einem anderen SECRETS_KEY verschlüsselt – im Dashboard beim Import neu eingeben oder als Klartext-config ergänzen"
            : "neuer Kanal ohne Zugangsdaten – im Dashboard beim Import eingeben oder config in der Datei ergänzen",
        );
      }
      // wie beim Anlegen über Dashboard/CLI: Ziele gehören dem Betreiber selbst
      add(
        `INSERT INTO channels (id, user_id, type, label, config_encrypted, verified_at) VALUES (?1, ?2, ?3, ?4, ?5, ${NOW})`,
        ch.id,
        ctx.userId,
        ch.type,
        ch.label,
        encrypted,
      );
      summary.channels.created.push(ch.id);
    }
  }

  // Kanäle, die nach dem Import dem Benutzer gehören
  const usable = new Set(file.channels.map((c) => c.id));
  for (const c of ctx.existing.channels) if (c.user_id === ctx.userId) usable.add(c.id);

  // Formulare
  const usedKeyIds = new Set<string>();
  for (const [i, f] of file.forms.entries()) {
    const p = `forms[${i}] (${f.id})`;
    const owner = existingForms.get(f.id);
    if (owner !== undefined && owner !== ctx.userId) fail(p, "die ID gehört einem anderen Benutzer");
    const values: SqlParam[] = [
      f.name,
      f.isActive ? 1 : 0,
      f.redirectUrl,
      JSON.stringify(f.allowedOrigins),
      f.turnstileRequired ? 1 : 0,
      f.e2eMode,
      JSON.stringify(f.e2ePlainFields),
      f.files ? JSON.stringify(f.files) : null,
      f.ui ? JSON.stringify(f.ui) : null,
      f.filters.length ? JSON.stringify(f.filters) : null,
      f.spam && !(f.spam.mode === "off" && f.spam.threshold === DEFAULT_SPAM.threshold) ? JSON.stringify(f.spam) : null,
    ];
    if (owner !== undefined) {
      add(
        `UPDATE forms SET name = ?1, is_active = ?2, redirect_url = ?3, allowed_origins = ?4, turnstile_required = ?5, e2e_mode = ?6,
                e2e_plain_fields = ?7, file_settings = ?8, ui_settings = ?9, filters = ?10, spam_settings = ?11, updated_at = ${NOW}
          WHERE id = ?12`,
        ...values,
        f.id,
      );
      add("DELETE FROM form_keys WHERE form_id = ?1", f.id);
      add("DELETE FROM form_routes WHERE form_id = ?1", f.id);
      summary.forms.updated.push(f.id);
    } else {
      add(
        `INSERT INTO forms (name, is_active, redirect_url, allowed_origins, turnstile_required, e2e_mode, e2e_plain_fields,
                            file_settings, ui_settings, filters, spam_settings, id, user_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
        ...values,
        f.id,
        ctx.userId,
      );
      summary.forms.created.push(f.id);
    }
    if (f.files && ctx.filesAvailable === false) warnings.push(`${f.id}: Datei-Uploads brauchen auf dieser Installation den R2-Bucket (Binding FILES).`);

    const fingerprints = new Set<string>();
    for (const [j, k] of f.keys.entries()) {
      const kp = `${p}.keys[${j}]`;
      let parsed: { publicKey: string; fingerprint: string };
      try {
        if (k.alg === "pgp") {
          const pgp = await parsePgpPublicKey(k.publicKey);
          parsed = { publicKey: pgp.armored, fingerprint: pgp.fingerprint };
        } else {
          parsed = await parseHpkePublicKey(k.publicKey);
        }
      } catch (err) {
        if (err instanceof KeyError) fail(kp, err.message);
        throw err;
      }
      if (fingerprints.has(parsed.fingerprint)) fail(kp, "derselbe Schlüssel steht doppelt drin");
      fingerprints.add(parsed.fingerprint);
      // ID behalten (= kid im Envelope), außer sie ist schon vergeben
      const taken = (id: string) => usedKeyIds.has(id) || (existingKeys.has(id) && existingKeys.get(id) !== f.id);
      const id = k.id && !taken(k.id) ? k.id : randomId(12, "k_");
      usedKeyIds.add(id);
      add(
        "INSERT INTO form_keys (id, form_id, alg, public_key, fingerprint, label, active) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        id,
        f.id,
        k.alg,
        parsed.publicKey,
        parsed.fingerprint,
        k.label,
        k.active ? 1 : 0,
      );
      summary.keys++;
    }

    for (const [j, r] of f.routes.entries()) {
      const rp = `${p}.routes[${j}]`;
      // Kanäle müssen dem Besitzer des Formulars gehören
      for (const cid of r.fallback ? [r.channel, r.fallback] : [r.channel]) if (!usable.has(cid)) fail(rp, `Kanal ${cid} nicht gefunden`);
      add(
        "INSERT INTO form_routes (id, form_id, channel_id, fallback_channel_id, condition, template, position) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        randomId(16, "r_"),
        f.id,
        r.channel,
        r.fallback,
        r.condition ? JSON.stringify(r.condition) : null,
        r.template ? JSON.stringify(r.template) : null,
        j,
      );
      summary.routes++;
    }
    if (f.routes.length === 0) warnings.push(`${f.id}: keine Routen – Einsendungen werden nirgends zugestellt.`);
  }

  // Systemeinstellungen
  if (file.settings) {
    if (!ctx.allowSettings) {
      warnings.push("settings übersprungen (nur Admins).");
    } else {
      const s = file.settings;
      const known = new Set([...file.channels.map((c) => c.id), ...ctx.existing.channels.map((c) => c.id)]);
      for (const [k, id] of [["alertChannelId", s.alertChannelId], ["reportChannelId", s.reportChannelId]] as const) {
        if (id && !known.has(id)) fail(`settings.${k}`, `Kanal ${id} nicht gefunden`);
        if (id) add(`INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2, updated_at = ${NOW}`, k, id);
        else add("DELETE FROM settings WHERE key = ?1", k);
      }
      for (const k of ["failureRetentionHours", "alertThreshold"] as const) {
        add(`INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2, updated_at = ${NOW}`, k, String(s[k]));
      }
      summary.settings = true;
    }
  }

  return { statements: st, missingConfig, summary, warnings, formIds: file.forms.map((f) => f.id) };
}

function checkConfig(ctx: ImportContext, type: ChannelType, raw: unknown, path: string): unknown {
  try {
    return ctx.parseChannelConfig(type, raw);
  } catch (err) {
    fail(path, `config: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function jsonList(json: string): string[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Parameter direkt ins SQL einsetzen (für wrangler d1 execute --file in der CLI). */
export function inlineSql(stmt: SqlStatement): string {
  return stmt.sql.replace(/\?(\d+)/g, (_, n: string) => {
    const v = stmt.params[Number(n) - 1];
    if (v === undefined) throw new Error(`Parameter ?${n} fehlt`);
    if (v === null) return "NULL";
    if (typeof v === "number") return String(v);
    return `'${v.replace(/'/g, "''")}'`;
  });
}
