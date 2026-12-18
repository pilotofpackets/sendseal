/**
 * Routing-Regeln: Welche Route (Kanal) bekommt eine Einsendung?
 *
 *   null                                   immer
 *   { match: "all"|"any", rules: [...] }   nur wenn alle bzw. eine der Regeln zutrifft
 *   { otherwise: true }                    nur wenn keine Route mit Regel zugetroffen hat („sonst“)
 *
 * Felder: Formularfelder nach Name, dazu $origin (Webseite) und $country (Land, ISO-Code).
 * Vergleiche ohne Groß-/Kleinschreibung, kein RegExp (keine ReDoS-Gefahr im Worker).
 * Bei E2E sind nur die unverschlüsselt erlaubten Felder sichtbar, alles andere gilt als leer.
 */
import type { Submission } from "./types.js";

export const RULE_OPS = ["equals", "not_equals", "contains", "not_contains", "starts_with", "ends_with", "empty", "not_empty"] as const;
export type RuleOp = (typeof RULE_OPS)[number];

export interface RouteRule {
  field: string;
  op: RuleOp;
  value?: string;
}

export type RouteCondition = { match: "all" | "any"; rules: RouteRule[] } | { otherwise: true };

export const META_FIELDS = ["$origin", "$country"] as const;
export const MAX_RULES = 10;
const FIELD = /^(\$origin|\$country|[A-Za-z0-9_.\-[\]]{1,64})$/;

export class ConditionError extends Error {}

/** Prüft und normalisiert eine Regel aus der API (wirft ConditionError mit verständlicher Meldung). */
export function parseCondition(input: unknown): RouteCondition | null {
  if (input === null || input === undefined) return null;
  if (typeof input !== "object" || Array.isArray(input)) throw new ConditionError("Bedingung muss ein Objekt sein.");
  const o = input as Record<string, unknown>;
  if (o.otherwise === true) return { otherwise: true };
  const match = o.match === "any" ? "any" : o.match === "all" || o.match === undefined ? "all" : null;
  if (!match) throw new ConditionError('"match" muss "all" oder "any" sein.');
  if (!Array.isArray(o.rules) || o.rules.length === 0) throw new ConditionError("Mindestens eine Regel angeben.");
  if (o.rules.length > MAX_RULES) throw new ConditionError(`Höchstens ${MAX_RULES} Regeln.`);
  const rules = o.rules.map((r, i): RouteRule => {
    if (!r || typeof r !== "object") throw new ConditionError(`Regel ${i + 1} ist ungültig.`);
    const rule = r as Record<string, unknown>;
    const field = typeof rule.field === "string" ? rule.field.trim() : "";
    if (!FIELD.test(field)) throw new ConditionError(`Regel ${i + 1}: ungültiger Feldname.`);
    const op = rule.op as RuleOp;
    if (!RULE_OPS.includes(op)) throw new ConditionError(`Regel ${i + 1}: unbekannter Vergleich.`);
    if (op === "empty" || op === "not_empty") return { field, op };
    const value = typeof rule.value === "string" ? rule.value.trim() : "";
    if (!value) throw new ConditionError(`Regel ${i + 1}: Wert fehlt.`);
    if (value.length > 200) throw new ConditionError(`Regel ${i + 1}: Wert zu lang (max. 200 Zeichen).`);
    return { field, op, value };
  });
  return { match, rules };
}

/** Liest die gespeicherte Regel; Unlesbares gilt als „immer“, damit keine Nachricht verloren geht. */
export function readCondition(json: string | null): RouteCondition | null {
  if (!json) return null;
  try {
    return parseCondition(JSON.parse(json));
  } catch {
    return null;
  }
}

/** Werte, die eine Regel sehen darf. */
export function fieldValues(sub: Submission, field: string): string[] {
  if (field === "$origin") return sub.meta.origin ? [sub.meta.origin] : [];
  if (field === "$country") return sub.meta.country ? [sub.meta.country] : [];
  if (sub.envelope) {
    const v = sub.envelope.plain?.[field];
    return v ? [v] : [];
  }
  const v = sub.fields[field];
  if (v === undefined) return [];
  return (Array.isArray(v) ? v : [v]).filter((x) => x.trim() !== "");
}

function ruleMatches(rule: RouteRule, sub: Submission): boolean {
  const values = fieldValues(sub, rule.field).map((v) => v.trim().toLowerCase());
  const needle = (rule.value ?? "").toLowerCase();
  const any = (fn: (v: string) => boolean) => values.some(fn);
  switch (rule.op) {
    case "empty":
      return values.length === 0;
    case "not_empty":
      return values.length > 0;
    case "equals":
      return any((v) => v === needle);
    case "not_equals":
      return !any((v) => v === needle);
    case "contains":
      return any((v) => v.includes(needle));
    case "not_contains":
      return !any((v) => v.includes(needle));
    case "starts_with":
      return any((v) => v.startsWith(needle));
    case "ends_with":
      return any((v) => v.endsWith(needle));
  }
}

export function conditionMatches(cond: RouteCondition, sub: Submission): boolean {
  if ("otherwise" in cond) return false;
  return cond.match === "all" ? cond.rules.every((r) => ruleMatches(r, sub)) : cond.rules.some((r) => ruleMatches(r, sub));
}

/**
 * Wählt die Routen für eine Einsendung aus.
 * Routen ohne Regel gelten immer; „sonst“-Routen nur, wenn keine Route mit Regel zugetroffen hat.
 */
export function selectRoutes<R extends { condition: string | null }>(routes: R[], sub: Submission): R[] {
  const parsed = routes.map((r) => ({ route: r, cond: readCondition(r.condition) }));
  const matchedRule = parsed.some(({ cond }) => cond !== null && !("otherwise" in cond) && conditionMatches(cond, sub));
  return parsed
    .filter(({ cond }) => (cond === null ? true : "otherwise" in cond ? !matchedRule : conditionMatches(cond, sub)))
    .map(({ route }) => route);
}

const OP_TEXT: Record<RuleOp, string> = {
  equals: "ist",
  not_equals: "ist nicht",
  contains: "enthält",
  not_contains: "enthält nicht",
  starts_with: "beginnt mit",
  ends_with: "endet mit",
  empty: "ist leer",
  not_empty: "ist ausgefüllt",
};

/** Lesbare Kurzform, z. B. für Dashboard und Logs: thema ist „Support“ und $country ist „DE“ */
export function describeCondition(cond: RouteCondition | null): string {
  if (!cond) return "immer";
  if ("otherwise" in cond) return "sonst (wenn keine andere Regel zutrifft)";
  const label = (f: string) => (f === "$origin" ? "Webseite" : f === "$country" ? "Land" : f);
  return cond.rules
    .map((r) => (r.value === undefined ? `${label(r.field)} ${OP_TEXT[r.op]}` : `${label(r.field)} ${OP_TEXT[r.op]} „${r.value}“`))
    .join(cond.match === "all" ? " und " : " oder ");
}
