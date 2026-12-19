/**
 * Datei-Uploads (optional, R2): Einstellungen pro Formular und was an die Kanäle geht.
 *
 * - Ohne Einstellungen (null) nimmt ein Formular keine Dateien an.
 * - Gespeichert wird nur verschlüsselt und nur bis zum Ablauftag, danach löscht ein Cron die Dateien.
 * - Bei E2E verschlüsselt schon der Browser; der Server sieht weder Inhalt noch Dateinamen.
 */

export interface FileSettings {
  /** höchstens so viele Dateien pro Einsendung */
  maxFiles: number;
  /** höchstens so groß pro Datei (MB) */
  maxFileMb: number;
  /** erlaubte Dateiendungen, klein und ohne Punkt; bei E2E prüft nur der Browser */
  types: string[];
  /** so viele Tage bleiben Dateien abrufbar */
  retentionDays: number;
}

export const FILE_LIMITS = {
  maxFiles: 5,
  maxFileMb: 10,
  minRetentionDays: 1,
  maxRetentionDays: 30,
  maxTypes: 40,
} as const;

export const DEFAULT_FILE_TYPES = ["pdf", "jpg", "jpeg", "png", "webp", "gif", "heic", "txt", "csv", "docx", "xlsx", "odt", "ods"];

export const DEFAULT_FILE_SETTINGS: FileSettings = {
  maxFiles: 3,
  maxFileMb: 5,
  types: DEFAULT_FILE_TYPES,
  retentionDays: 7,
};

export class FileSettingsError extends Error {}

const EXT_PATTERN = /^[a-z0-9]{1,10}$/;

/** Prüft und normalisiert Einstellungen aus der API; wirft FileSettingsError mit deutschem Text. */
export function parseFileSettings(input: unknown): FileSettings {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new FileSettingsError("files muss ein Objekt oder null sein.");
  const o = input as Record<string, unknown>;
  const int = (key: string, min: number, max: number, fallback: number): number => {
    const v = o[key] ?? fallback;
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
      throw new FileSettingsError(`${key} muss eine ganze Zahl von ${min} bis ${max} sein.`);
    }
    return v;
  };
  const rawTypes = o.types ?? DEFAULT_FILE_TYPES;
  if (!Array.isArray(rawTypes) || rawTypes.length === 0) throw new FileSettingsError("types muss eine nicht-leere Liste sein.");
  if (rawTypes.length > FILE_LIMITS.maxTypes) throw new FileSettingsError(`Höchstens ${FILE_LIMITS.maxTypes} Dateitypen.`);
  const types = [...new Set(rawTypes.map((t) => (typeof t === "string" ? t.trim().toLowerCase().replace(/^\./, "") : "")))];
  for (const t of types) {
    if (!EXT_PATTERN.test(t)) throw new FileSettingsError(`Ungültige Dateiendung „${t}“ (nur Buchstaben und Ziffern).`);
    if (BLOCKED_TYPES.has(t)) throw new FileSettingsError(`Dateiendung „${t}“ ist aus Sicherheitsgründen nicht erlaubt.`);
  }
  return {
    maxFiles: int("maxFiles", 1, FILE_LIMITS.maxFiles, DEFAULT_FILE_SETTINGS.maxFiles),
    maxFileMb: int("maxFileMb", 1, FILE_LIMITS.maxFileMb, DEFAULT_FILE_SETTINGS.maxFileMb),
    types,
    retentionDays: int("retentionDays", FILE_LIMITS.minRetentionDays, FILE_LIMITS.maxRetentionDays, DEFAULT_FILE_SETTINGS.retentionDays),
  };
}

/** Ausführbares und Aktives (HTML/SVG könnten im Browser Skripte ausführen) – nie annehmen. */
const BLOCKED_TYPES = new Set(["exe", "msi", "bat", "cmd", "com", "scr", "ps1", "vbs", "js", "mjs", "jar", "sh", "app", "dmg", "html", "htm", "xhtml", "svg", "php", "hta", "lnk"]);

/** Gespeicherten Wert lesen – kaputt oder leer → null (Uploads aus). */
export function readFileSettings(json: string | null | undefined): FileSettings | null {
  if (!json) return null;
  try {
    return parseFileSettings(JSON.parse(json));
  } catch {
    return null;
  }
}

export function fileExtension(name: string): string {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(name.trim());
  return m ? m[1]!.toLowerCase() : "";
}

export function isAllowedFile(name: string, settings: FileSettings): boolean {
  const ext = fileExtension(name);
  return ext !== "" && settings.types.includes(ext);
}

/** Eine gespeicherte Datei, so wie sie in der Einsendung an die Kanäle geht. */
export interface SubmissionFile {
  /** Originalname; bei E2E nur „anhang-1.bin“ bzw. „anhang-1.pgp“ (der echte Name ist verschlüsselt) */
  name: string;
  size: number;
  /** signierter Download-Link, gültig bis einschließlich expiresOn */
  url: string;
  /** letzter Tag (UTC, YYYY-MM-DD), an dem die Datei abrufbar ist */
  expiresOn: string;
  /** im Browser verschlüsselt (E2E) */
  encrypted: boolean;
}

/** Lesbare Größe auf Deutsch, z. B. „1,2 MB“ */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString("de-DE", { maximumFractionDigits: 0 })} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`;
}

/** YYYY-MM-DD → TT.MM.JJJJ */
export function formatDay(day: string): string {
  const [y, m, d] = day.split("-");
  return y && m && d ? `${d}.${m}.${y}` : day;
}
