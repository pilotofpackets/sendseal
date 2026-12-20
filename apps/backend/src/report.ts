/**
 * Reine Hilfsfunktionen für Statistik und Monatsbericht (ohne Worker-Bindings, daher testbar).
 */
import { TRACK_EVENTS, utcDay, type TrackEvent } from "./analytics.js";

export type Counts = Record<TrackEvent, number>;

export interface StatsResult {
  from: string;
  to: string;
  totals: Counts;
  /** pro Tag (alle Tage im Zeitraum, auch leere) */
  days: ({ day: string } & Counts)[];
  /** pro Formular, sortiert nach eingegangen */
  forms: ({ formId: string; formName: string } & Counts)[];
}

export function emptyCounts(): Counts {
  return Object.fromEntries(TRACK_EVENTS.map((e) => [e, 0])) as Counts;
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return utcDay(d);
}

/** Zeitraum der letzten n Tage bis heute (UTC) */
export function lastDays(n: number, today = utcDay()): { from: string; to: string } {
  return { from: addDays(today, -(n - 1)), to: today };
}

/** Erster und letzter Tag eines Monats "YYYY-MM" */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/** Vormonat als "YYYY-MM" */
export function previousMonth(today = new Date()): string {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
}

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
export function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return `${MONTHS[m - 1]} ${y}`;
}

const MAX_FORMS_IN_REPORT = 15;

function line(c: Counts): string {
  const parts = [`${c.received} eingegangen`, `${c.delivered} zugestellt`];
  if (c.failed) parts.push(`${c.failed} fehlgeschlagen`);
  if (c.spam) parts.push(`${c.spam} Spam`);
  if (c.filtered) parts.push(`${c.filtered} gefiltert`);
  if (c.rejected) parts.push(`${c.rejected} abgelehnt`);
  return parts.join(" · ");
}

/** Felder des Monatsberichts (für Kanal-Nachricht und Tests) */
export function reportFields(stats: StatsResult, openFailures: number): Record<string, string> {
  const fields: Record<string, string> = { Gesamt: line(stats.totals) };
  for (const f of stats.forms.slice(0, MAX_FORMS_IN_REPORT)) fields[`Formular „${f.formName}“`] = line(f);
  if (stats.forms.length > MAX_FORMS_IN_REPORT) fields["Weitere Formulare"] = String(stats.forms.length - MAX_FORMS_IN_REPORT);
  if (stats.forms.length === 0) fields.Hinweis = "Keine Einsendungen in diesem Monat.";
  if (openFailures > 0) fields["Offene Fehlschläge"] = `${openFailures} (Dashboard → Zustellung)`;
  return fields;
}

