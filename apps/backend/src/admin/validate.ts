/** Eingabeprüfung der Admin-API, ohne Abhängigkeiten. Fehler → 400 mit Feldnamen. */
import { ApiError } from "./http.js";

type Body = Record<string, unknown>;

function invalid(key: string, message: string): never {
  throw new ApiError(400, "invalid_input", `${key}: ${message}`);
}

export function has(body: Body, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined;
}

export function text(body: Body, key: string, max = 200): string {
  const v = body[key];
  if (typeof v !== "string" || v.trim() === "") invalid(key, "fehlt");
  const t = v.trim();
  if (t.length > max) invalid(key, `höchstens ${max} Zeichen`);
  return t;
}

export function optionalText(body: Body, key: string, max = 200): string | null {
  const v = body[key];
  if (v === undefined || v === null || v === "") return null;
  return text(body, key, max);
}

export function bool(body: Body, key: string): boolean {
  const v = body[key];
  if (typeof v !== "boolean") invalid(key, "muss true oder false sein");
  return v;
}

export function int(body: Body, key: string, min: number, max: number): number {
  const v = body[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) invalid(key, `Ganzzahl ${min}–${max}`);
  return v;
}

export function oneOf<T extends string>(body: Body, key: string, values: readonly T[]): T {
  const v = body[key];
  if (typeof v !== "string" || !values.includes(v as T)) invalid(key, `erlaubt: ${values.join(", ")}`);
  return v as T;
}

export function id(body: Body, key: string): string {
  const v = body[key];
  if (typeof v !== "string" || !/^[0-9A-Za-z_-]{4,64}$/.test(v)) invalid(key, "ungültige ID");
  return v;
}

export function optionalId(body: Body, key: string): string | null {
  const v = body[key];
  if (v === undefined || v === null || v === "") return null;
  return id(body, key);
}

function stringList(body: Body, key: string, maxItems: number): string[] {
  const v = body[key];
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) invalid(key, "Liste von Texten erwartet");
  if (v.length > maxItems) invalid(key, `höchstens ${maxItems} Einträge`);
  return [...new Set((v as string[]).map((s) => s.trim()).filter(Boolean))];
}

/** Liste erlaubter Origins, z. B. ["https://example.com"]. Leer = alle erlaubt. */
export function origins(body: Body, key: string): string[] {
  return stringList(body, key, 20).map((o) => {
    let u: URL;
    try {
      u = new URL(o);
    } catch {
      invalid(key, `"${o}" ist keine URL`);
    }
    if (u.protocol !== "https:" && u.protocol !== "http:") invalid(key, `"${o}" muss mit https:// beginnen`);
    if ((u.pathname !== "/" && u.pathname !== "") || u.search || u.hash) {
      invalid(key, `"${o}" darf keinen Pfad enthalten (nur https://domain.tld)`);
    }
    return u.origin;
  });
}

/** Redirect nach erfolgreichem Absenden (http/https) oder null. */
export function redirectUrl(body: Body, key: string): string | null {
  const v = body[key];
  if (v === null || v === "") return null;
  if (typeof v !== "string" || v.length > 2048) invalid(key, "URL erwartet");
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    invalid(key, "keine gültige URL");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") invalid(key, "muss mit https:// beginnen");
  return u.toString();
}

const FIELD_NAME = /^[A-Za-z0-9][A-Za-z0-9_.[\]-]{0,63}$/;

/** Feldnamen, die bei E2E im Klartext mitgeschickt werden dürfen. */
export function fieldNames(body: Body, key: string): string[] {
  const names = stringList(body, key, 20);
  for (const n of names) if (!FIELD_NAME.test(n)) invalid(key, `ungültiger Feldname "${n}"`);
  return names;
}
