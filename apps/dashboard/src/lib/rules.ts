/** Hilfen für den Regel-Editor (Routen-Bedingungen und Filter). */
import { META_LABEL, RULE_OPS, opText, type MetaField, type RouteRule, type RuleOp } from "@sendseal/shared";

export type RuleRow = { field: string; op: RuleOp; value: string };

export const OPS = RULE_OPS.map((op) => ({ op, label: opText(op) }));

export const needsValue = (op: RuleOp) => op !== "empty" && op !== "not_empty";
export const isList = (op: RuleOp) => op === "one_of" || op === "contains_word" || op === "not_contains_word";

/** Meta-Felder mit Erklärung für die Auswahl */
export const META_OPTIONS: { field: MetaField; label: string; hint: string }[] = [
  { field: "$any", label: META_LABEL.$any, hint: "durchsucht alle Felder" },
  { field: "$page", label: META_LABEL.$page, hint: "Pfad, z. B. /jobs/entwickler (embed.js ab v0.31)" },
  { field: "$origin", label: META_LABEL.$origin, hint: "z. B. https://example.com" },
  { field: "$country", label: META_LABEL.$country, hint: "ISO-Code, z. B. DE" },
  { field: "$spam", label: META_LABEL.$spam, hint: "„ist ausgefüllt“ = von einem Filter als Spam markiert" },
];

export function emptyRow(): RuleRow {
  return { field: "", op: "contains_word", value: "" };
}

export function toRules(rows: RuleRow[]): RouteRule[] {
  return rows.map((r) => (needsValue(r.op) ? { field: r.field.trim(), op: r.op, value: r.value.trim() } : { field: r.field.trim(), op: r.op }));
}

export function fromRules(rules: RouteRule[]): RuleRow[] {
  return rules.map((r) => ({ field: r.field, op: r.op, value: r.value ?? "" }));
}

export function incomplete(rows: RuleRow[]): boolean {
  return rows.some((r) => !r.field.trim() || (needsValue(r.op) && !r.value.trim()));
}

/** Platzhalter je nach Vergleich */
export function valuePlaceholder(row: RuleRow): string {
  if (row.op === "matches") return row.field === "$page" ? "/jobs/*" : "Muster mit * und ?";
  if (isList(row.op)) return "rechnung, mahnung, angebot";
  if (row.field === "$country") return "DE";
  return "Wert";
}
