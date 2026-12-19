/**
 * Vorlagen pro Route: eigener Betreff und Text mit Platzhaltern.
 *
 *   { "subject": "Anfrage von {{name}}", "body": "{{nachricht}}\n\nRückruf: {{telefon}}" }
 *
 * Platzhalter: {{feldname}} sowie {{form}}, {{subject}} (Betreff des Absenders), {{time}}, {{origin}},
 * {{page}}, {{country}}, {{id}} und {{fields}} (alle Felder als „Feld: Wert“-Zeilen).
 * Vorlagen sind reiner Text: Escaping übernimmt jeder Kanal selbst, Platzhalter können also nichts einschleusen.
 * Bei E2E sind nur unverschlüsselt erlaubte Felder lesbar; andere Platzhalter werden zu „🔒“.
 */
import type { Presentation, Submission } from "./types.js";

export interface RouteTemplate {
  subject?: string;
  body?: string;
}

export const TEMPLATE_LIMITS = { subject: 200, body: 4000 } as const;
export const TEMPLATE_VARS = ["form", "subject", "time", "origin", "page", "country", "id", "fields"] as const;
const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_.\-[\]$]{1,64})\s*\}\}/g;

export class TemplateError extends Error {}

export function parseTemplate(input: unknown): RouteTemplate | null {
  if (input === null || input === undefined) return null;
  if (typeof input !== "object" || Array.isArray(input)) throw new TemplateError("Vorlage muss ein Objekt sein.");
  const o = input as Record<string, unknown>;
  const out: RouteTemplate = {};
  for (const key of ["subject", "body"] as const) {
    const v = o[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== "string") throw new TemplateError(`"${key}" muss Text sein.`);
    const s = key === "subject" ? v.replace(/[\r\n]+/g, " ").trim() : v.replace(/\r\n?/g, "\n").trim();
    if (s.length > TEMPLATE_LIMITS[key]) throw new TemplateError(`"${key}" ist zu lang (max. ${TEMPLATE_LIMITS[key]} Zeichen).`);
    if (s) out[key] = s;
  }
  return out.subject || out.body ? out : null;
}

export function readTemplate(json: string | null): RouteTemplate | null {
  if (!json) return null;
  try {
    return parseTemplate(JSON.parse(json));
  } catch {
    return null;
  }
}

function humanize(name: string): string {
  const s = name.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : name;
}

/** Sichtbare Felder: bei E2E nur die unverschlüsselt erlaubten. */
function visibleFields(sub: Submission): [string, string][] {
  if (sub.envelope) return Object.entries(sub.envelope.plain ?? {});
  return Object.entries(sub.fields).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : v]);
}

function resolve(name: string, sub: Submission, fields: Map<string, string>): string {
  switch (name) {
    case "form":
      return sub.formName;
    case "subject":
      return sub.subject ?? "";
    case "time":
      return sub.meta.receivedAt;
    case "origin":
      return sub.meta.origin ?? "";
    case "page":
      return sub.meta.page ?? "";
    case "country":
      return sub.meta.country ?? "";
    case "id":
      return sub.id;
    case "fields":
      return [...fields].map(([k, v]) => (v.includes("\n") ? `${humanize(k)}:\n${v}` : `${humanize(k)}: ${v}`)).join("\n");
  }
  const v = fields.get(name);
  if (v !== undefined) return v;
  return sub.envelope ? "🔒" : "";
}

/** Setzt Platzhalter ein; das Ergebnis ist weiterhin reiner (unescapter) Text. */
export function fillTemplate(text: string, sub: Submission): string {
  const fields = new Map(visibleFields(sub));
  return text.replace(PLACEHOLDER, (_, name: string) => resolve(name, sub, fields));
}

export function applyTemplate(tpl: RouteTemplate | null, sub: Submission): Submission {
  if (!tpl) return sub;
  const presentation: Presentation = {};
  if (tpl.subject) {
    const title = fillTemplate(tpl.subject, sub).replace(/[\r\n]+/g, " ").trim().slice(0, 250);
    if (title) presentation.title = title;
  }
  if (tpl.body) presentation.body = fillTemplate(tpl.body, sub);
  return { ...sub, presentation };
}

/** Platzhalter, die in einer Vorlage vorkommen (für Hinweise im Dashboard). */
export function templatePlaceholders(tpl: RouteTemplate): string[] {
  const names = new Set<string>();
  for (const text of [tpl.subject ?? "", tpl.body ?? ""]) for (const m of text.matchAll(PLACEHOLDER)) names.add(m[1]!);
  return [...names];
}
