/** Mini-Validierung ohne Abhängigkeiten (statt Zod, siehe „so wenig Abhängigkeiten wie möglich"). */
import { ConfigError } from "./types.js";

export function asObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ConfigError("Konfiguration muss ein Objekt sein");
  return raw as Record<string, unknown>;
}

export function requireString(obj: Record<string, unknown>, key: string, pattern?: RegExp): string {
  const v = obj[key];
  if (typeof v !== "string" || v.trim() === "") throw new ConfigError(`"${key}" fehlt`);
  if (pattern && !pattern.test(v)) throw new ConfigError(`"${key}" hat ein ungültiges Format`);
  return v.trim();
}

export function optionalString(obj: Record<string, unknown>, key: string): string | undefined {
  const v = obj[key];
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string") throw new ConfigError(`"${key}" muss Text sein`);
  return v.trim();
}

/** https-URL, optional auf bestimmte Hosts beschränkt. */
export function requireHttpsUrl(obj: Record<string, unknown>, key: string, hosts?: RegExp): string {
  const v = requireString(obj, key);
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw new ConfigError(`"${key}" ist keine gültige URL`);
  }
  if (u.protocol !== "https:") throw new ConfigError(`"${key}" muss mit https:// beginnen`);
  if (hosts && !hosts.test(u.hostname)) throw new ConfigError(`"${key}" zeigt auf einen unerwarteten Host`);
  return u.toString();
}

const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/;

/**
 * E-Mail-Adressen als Liste: Text mit Komma, Semikolon oder Zeilenumbruch getrennt, oder ein Array.
 * Doppelte Adressen fallen weg (ohne Groß-/Kleinschreibung).
 */
export function addressList(obj: Record<string, unknown>, key: string, opts: { max: number; required: boolean }): string[] {
  const raw = obj[key];
  const parts = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,;\n]+/) : raw === undefined || raw === null ? [] : null;
  if (parts === null) throw new ConfigError(`"${key}" muss eine Adresse oder eine Liste sein`);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    if (typeof p !== "string") throw new ConfigError(`"${key}" enthält einen ungültigen Eintrag`);
    const a = p.trim();
    if (!a) continue;
    if (!EMAIL.test(a)) throw new ConfigError(`"${key}": „${a.slice(0, 60)}“ ist keine gültige E-Mail-Adresse`);
    if (seen.has(a.toLowerCase())) continue;
    seen.add(a.toLowerCase());
    out.push(a);
  }
  if (opts.required && out.length === 0) throw new ConfigError(`"${key}" fehlt`);
  if (out.length > opts.max) throw new ConfigError(`"${key}": höchstens ${opts.max} Adressen`);
  return out;
}
