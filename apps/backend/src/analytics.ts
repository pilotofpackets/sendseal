/**
 * Zähler – ohne Inhalte, nur Ereignis, Formular und ein kurzes Detail.
 *
 * 1. Workers Analytics Engine (optional, Binding ANALYTICS): mit Detail, für eigene Auswertungen per SQL-API:
 *      SELECT blob1 AS event, blob2 AS detail, SUM(_sample_interval) AS n
 *      FROM sendseal_events WHERE index1 = '<formId>' AND timestamp > NOW() - INTERVAL '7' DAY
 *      GROUP BY event, detail
 * 2. D1-Tageszähler daily_stats (ab v0.43): Ereignis pro Formular und Tag, für Dashboard und Monatsbericht.
 *    Der Schreibzugriff läuft im Hintergrund (waitUntil), damit er keine Antwort verzögert.
 */
import type { Env } from "./env.js";

export type TrackEvent = "received" | "spam" | "filtered" | "rejected" | "delivered" | "failed" | "unrouted";
export const TRACK_EVENTS: readonly TrackEvent[] = ["received", "delivered", "failed", "spam", "filtered", "rejected", "unrouted"];

/** Wo Hintergrundarbeit angemeldet wird (ExecutionContext von Request, Queue oder Cron) */
export type Waiter = Pick<ExecutionContext, "waitUntil">;

export function track(env: Env, event: TrackEvent, formId: string, detail = "", ctx?: Waiter): void {
  try {
    env.ANALYTICS?.writeDataPoint({ indexes: [formId], blobs: [event, detail], doubles: [1] });
  } catch {
    // Statistik darf nie die Zustellung stören
  }
  const p = countDaily(env.DB, event, formId);
  if (ctx) ctx.waitUntil(p);
}

export function utcDay(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

async function countDaily(db: D1Database | undefined, event: TrackEvent, formId: string): Promise<void> {
  if (!db) return;
  try {
    await db
      .prepare("INSERT INTO daily_stats (day, form_id, event, count) VALUES (?1, ?2, ?3, 1) ON CONFLICT(day, form_id, event) DO UPDATE SET count = count + 1")
      .bind(utcDay(), formId, event)
      .run();
  } catch {
    // Tabelle fehlt (Migration 0009 noch nicht eingespielt): still überspringen
  }
}
