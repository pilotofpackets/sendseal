/**
 * Routing-Regeln: Welche Route (Kanal) bekommt eine Einsendung?
 *
 *   null                                   immer
 *   { match: "all"|"any", rules: [...] }   nur wenn alle bzw. eine der Regeln zutrifft
 *   { otherwise: true }                    nur wenn keine Route mit Regel zugetroffen hat („sonst“)
 *
 * Felder: Formularfelder nach Name, dazu $any (irgendein Feld), $origin (Webseite), $page (Pfad der Seite,
 * von embed.js als _page gesendet), $country (Land, ISO-Code) und $spam („ja“, wenn ein Filter markiert hat).
 * Vergleiche ohne Groß-/Kleinschreibung, ohne RegExp aus Nutzereingaben (keine ReDoS-Gefahr im Worker).
 * Listen („eines von“, „enthält das Wort“) durch Komma oder Zeilenumbruch getrennt.
 * Bei E2E sind nur die unverschlüsselt erlaubten Felder sichtbar, alles andere gilt als leer.
 */
import type { Submission } from "./types.js";

export const RULE_OPS = [
  "equals",
  "not_equals",
  "one_of",
  "contains",
  "not_contains",
  "contains_word",
  "not_contains_word",
  "starts_with",
  "ends_with",
  "matches",
  "empty",
  "not_empty",
] as const;
export type RuleOp = (typeof RULE_OPS)[number];

export interface RouteRule {
  field: string;
  op: RuleOp;
  value?: string;
}

export type RouteCondition = { match: "all" | "any"; rules: RouteRule[] } | { otherwise: true };

export const META_FIELDS = ["$any", "$origin", "$page", "$country", "$spam"] as const;
export type MetaField = (typeof META_FIELDS)[number];
export const MAX_RULES = 10;
export const MAX_LIST = 30;
const MAX_VALUE = 500;
const FIELD = /^(\$any|\$origin|\$page|\$country|\$spam|[A-Za-z0-9_.\-[\]]{1,64})$/;
const LIST_OPS: readonly RuleOp[] = ["one_of", "contains_word", "not_contains_word"];

/** Ist das Feld ein Meta-Feld (kein Formularfeld)? */
export function isMetaField(field: string): field is MetaField {
  return (META_FIELDS as readonly string[]).includes(field);
}

/** Werteliste aus „a, b“ oder Zeilen */
export function splitValues(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((v) => v.trim())
    .filter(Boolean);
}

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
    let value = typeof rule.value === "string" ? rule.value.trim() : "";
    if (!value) throw new ConditionError(`Regel ${i + 1}: Wert fehlt.`);
    if (value.length > MAX_VALUE) throw new ConditionError(`Regel ${i + 1}: Wert zu lang (max. ${MAX_VALUE} Zeichen).`);
    if (LIST_OPS.includes(op)) {
      const list = splitValues(value);
      if (list.length === 0) throw new ConditionError(`Regel ${i + 1}: Wert fehlt.`);
      if (list.length > MAX_LIST) throw new ConditionError(`Regel ${i + 1}: höchstens ${MAX_LIST} Einträge.`);
      value = list.join(", ");
    }
    if (op === "matches" && value.replace(/\*/g, "").length === 0) throw new ConditionError(`Regel ${i + 1}: Muster braucht mehr als „*“.`);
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
  if (field === "$page") return sub.meta.page ? [sub.meta.page] : [];
  if (field === "$country") return sub.meta.country ? [sub.meta.country] : [];
  if (field === "$spam") return sub.meta.spam ? ["ja"] : [];
  if (sub.envelope) {
    const plain = sub.envelope.plain ?? {};
    if (field === "$any") return Object.values(plain).filter((x) => x.trim() !== "");
    const v = plain[field];
    return v ? [v] : [];
  }
  const raw = field === "$any" ? Object.values(sub.fields) : sub.fields[field] === undefined ? [] : [sub.fields[field]!];
  return raw.flatMap((v) => (Array.isArray(v) ? v : [v])).filter((x) => x.trim() !== "");
}

/** Text in Wörter zerlegen (Buchstaben und Ziffern aller Schriften) */
function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Ganze Wörter bzw. Wortfolgen: „rechnung“ trifft „Rechnung!“, aber nicht „Rechnungsadresse“ */
function containsWord(haystack: string[], phrase: string): boolean {
  const needle = words(phrase);
  if (needle.length === 0) return false;
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

/** Platzhalter-Muster: * = beliebig viele Zeichen, ? = genau eines; ganzer Wert muss passen (linear, ohne RegExp) */
export function globMatch(pattern: string, text: string): boolean {
  let p = 0, t = 0, star = -1, mark = 0;
  while (t < text.length) {
    if (p < pattern.length && (pattern[p] === "?" || pattern[p] === text[t])) {
      p++;
      t++;
    } else if (p < pattern.length && pattern[p] === "*") {
      star = p++;
      mark = t;
    } else if (star !== -1) {
      p = star + 1;
      t = ++mark;
    } else return false;
  }
  while (p < pattern.length && pattern[p] === "*") p++;
  return p === pattern.length;
}

function ruleMatches(rule: RouteRule, sub: Submission): boolean {
  const values = fieldValues(sub, rule.field).map((v) => v.trim().toLowerCase());
  const needle = (rule.value ?? "").toLowerCase();
  const any = (fn: (v: string) => boolean) => values.some(fn);
  const list = () => splitValues(needle);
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
    case "one_of": {
      const l = list();
      return any((v) => l.includes(v));
    }
    case "contains_word":
    case "not_contains_word": {
      const l = list();
      const hit = values.some((v) => {
        const w = words(v);
        return l.some((phrase) => containsWord(w, phrase));
      });
      return rule.op === "contains_word" ? hit : !hit;
    }
    case "matches":
      return any((v) => globMatch(needle, v));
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
  one_of: "ist eines von",
  contains: "enthält",
  not_contains: "enthält nicht",
  contains_word: "enthält das Wort",
  not_contains_word: "enthält nicht das Wort",
  starts_with: "beginnt mit",
  ends_with: "endet mit",
  matches: "passt auf",
  empty: "ist leer",
  not_empty: "ist ausgefüllt",
};

export const META_LABEL: Record<MetaField, string> = {
  $any: "irgendein Feld",
  $origin: "Webseite",
  $page: "Seite",
  $country: "Land",
  $spam: "Spam-Markierung",
};

export function opText(op: RuleOp): string {
  return OP_TEXT[op];
}

/** Felder einer Bedingung, die bei E2E verschlüsselt (also unsichtbar) wären */
export function hiddenFields(cond: RouteCondition | null, plainFields: readonly string[]): string[] {
  if (!cond || "otherwise" in cond) return [];
  return [...new Set(cond.rules.map((r) => r.field).filter((f) => !isMetaField(f) && !plainFields.includes(f)))];
}

/** Lesbare Kurzform, z. B. für Dashboard und Logs: thema ist „Support“ und $country ist „DE“ */
export function describeCondition(cond: RouteCondition | null): string {
  if (!cond) return "immer";
  if ("otherwise" in cond) return "sonst (wenn keine andere Regel zutrifft)";
  const label = (f: string) => (isMetaField(f) ? META_LABEL[f] : f);
  return cond.rules
    .map((r) => (r.value === undefined ? `${label(r.field)} ${OP_TEXT[r.op]}` : `${label(r.field)} ${OP_TEXT[r.op]} „${r.value}“`))
    .join(cond.match === "all" ? " und " : " oder ");
}
