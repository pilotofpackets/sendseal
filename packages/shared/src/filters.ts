/**
 * Filter pro Formular: laufen vor den Routen und entscheiden über die ganze Einsendung.
 *
 *   drop – still verwerfen (der Absender sieht „Danke“, zugestellt wird nichts)
 *   spam – als Spam markieren: Titel mit „[Spam?]“, im Webhook meta.spam = true,
 *          Routen können mit $spam darauf reagieren (z. B. Spam nur per E-Mail, nicht in Telegram)
 *
 * Die erste passende Regel entscheidet. Bedingungen wie bei den Routen (routing.ts), aber ohne „sonst“.
 * Unlesbare gespeicherte Filter gelten als keine – damit geht nie versehentlich eine Nachricht verloren.
 */
import { ConditionError, conditionMatches, parseCondition, type RouteCondition } from "./routing.js";
import type { Submission } from "./types.js";

export const FILTER_ACTIONS = ["drop", "spam"] as const;
export type FilterAction = (typeof FILTER_ACTIONS)[number];
export const MAX_FILTERS = 10;

export interface FormFilter {
  /** kurze Beschreibung fürs Dashboard, optional */
  label: string;
  condition: Extract<RouteCondition, { match: "all" | "any" }>;
  action: FilterAction;
}

export const FILTER_ACTION_TEXT: Record<FilterAction, string> = {
  drop: "verwerfen",
  spam: "als Spam markieren",
};

export function parseFilters(input: unknown): FormFilter[] {
  if (input === null || input === undefined) return [];
  if (!Array.isArray(input)) throw new ConditionError("filters muss eine Liste sein.");
  if (input.length > MAX_FILTERS) throw new ConditionError(`Höchstens ${MAX_FILTERS} Filter.`);
  return input.map((raw, i): FormFilter => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ConditionError(`Filter ${i + 1} ist ungültig.`);
    const o = raw as Record<string, unknown>;
    const action = o.action as FilterAction;
    if (!FILTER_ACTIONS.includes(action)) throw new ConditionError(`Filter ${i + 1}: Aktion muss "drop" oder "spam" sein.`);
    const label = typeof o.label === "string" ? o.label.replace(/[\r\n]+/g, " ").trim() : "";
    if (label.length > 80) throw new ConditionError(`Filter ${i + 1}: Beschreibung zu lang (max. 80 Zeichen).`);
    let condition: RouteCondition | null;
    try {
      condition = parseCondition(o.condition);
    } catch (err) {
      throw new ConditionError(`Filter ${i + 1}: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!condition || "otherwise" in condition) throw new ConditionError(`Filter ${i + 1}: braucht mindestens eine Regel.`);
    return { label, condition, action };
  });
}

export function readFilters(json: string | null | undefined): FormFilter[] {
  if (!json) return [];
  try {
    return parseFilters(JSON.parse(json));
  } catch {
    return [];
  }
}

/** Erster passender Filter (Index und Aktion) oder null */
export function matchFilter(filters: readonly FormFilter[], sub: Submission): { index: number; action: FilterAction } | null {
  for (let i = 0; i < filters.length; i++) {
    if (conditionMatches(filters[i]!.condition, sub)) return { index: i, action: filters[i]!.action };
  }
  return null;
}
