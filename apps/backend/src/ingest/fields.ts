/**
 * Trennt Steuerfelder (_subject, _next, ...) von Nutzerfeldern und bereinigt sie.
 */
import type { FieldValue } from "@sendseal/shared";
import { LIMITS } from "./limits.js";
import { first, toFieldValue, type RawFields } from "./parse.js";

/** Felder, die nie an Kanäle weitergegeben werden. */
const RESERVED = new Set([
  "_subject",
  "_replyto",
  "_next",
  "_gotcha",
  "_honey",
  "_template",
  "_envelope",
  "_ts",
  "_page",
  "cf-turnstile-response",
  "g-recaptcha-response",
  "h-captcha-response",
]);

/** Häufige Feldnamen für die Absender-Adresse (für Reply-To). */
const EMAIL_FIELDS = ["_replyto", "email", "e-mail", "mail", "Email", "E-Mail"];

// Bewusst einfach; Header-Injection wird zusätzlich durch das CR/LF-Verbot verhindert.
const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

export interface Control {
  subject: string | null;
  replyTo: string | null;
  next: string | null;
  honeypot: string | null;
  template: string | null;
  envelope: string | null;
  timestamp: string | null;
  turnstileToken: string | null;
  /** Pfad der Seite (nur Pfad, ohne Query und #), für Regeln mit $page */
  page: string | null;
}

export function extractControl(fields: RawFields): Control {
  return {
    subject: cleanHeader(first(fields, "_subject"), LIMITS.maxSubjectLength),
    replyTo: findReplyTo(fields),
    next: first(fields, "_next"),
    honeypot: first(fields, "_gotcha") ?? first(fields, "_honey"),
    template: first(fields, "_template"),
    envelope: first(fields, "_envelope"),
    timestamp: first(fields, "_ts"),
    turnstileToken: first(fields, "cf-turnstile-response"),
    page: cleanPage(first(fields, "_page")),
  };
}

/** _page: Pfad wie /jobs/entwickler; volle URLs werden auf den Pfad gekürzt, Query und # verworfen (Datensparsamkeit). */
export function cleanPage(value: string | null): string | null {
  if (!value) return null;
  let path = value.trim();
  if (/^https?:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname;
    } catch {
      return null;
    }
  }
  path = path.split(/[?#]/)[0] ?? "";
  if (!path.startsWith("/")) return null;
  return cleanHeader(path, 300);
}

export function userFields(fields: RawFields): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const [name, values] of fields) {
    if (RESERVED.has(name) || name.startsWith("_")) continue;
    const cleaned = values.map((v) => v.replace(/\r\n?/g, "\n")).filter((v) => v.trim() !== "");
    if (cleaned.length > 0) out[name] = toFieldValue(cleaned);
  }
  return out;
}

/** Entfernt Zeilenumbrüche und Steuerzeichen (gegen Header-Injection) und kürzt. */
export function cleanHeader(value: string | null, max: number): string | null {
  if (!value) return null;
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.length > max ? cleaned.slice(0, max - 1) + "…" : cleaned;
}

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_PATTERN.test(value);
}

function findReplyTo(fields: RawFields): string | null {
  for (const name of EMAIL_FIELDS) {
    const v = cleanHeader(first(fields, name), 254);
    if (v && isValidEmail(v)) return v;
  }
  return null;
}
