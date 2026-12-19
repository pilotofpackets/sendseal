/**
 * Zähler über Workers Analytics Engine (optional, Binding ANALYTICS).
 * Keine D1-Schreibzugriffe, keine Inhalte – nur Ereignis, Formular und ein kurzes Detail.
 *
 * Abfrage z. B. über die SQL-API:
 *   SELECT blob1 AS event, blob2 AS detail, SUM(_sample_interval) AS n
 *   FROM sendseal_events WHERE index1 = '<formId>' AND timestamp > NOW() - INTERVAL '7' DAY
 *   GROUP BY event, detail
 */
import type { Env } from "./env.js";

export type TrackEvent = "received" | "spam" | "filtered" | "rejected" | "delivered" | "failed" | "unrouted";

export function track(env: Env, event: TrackEvent, formId: string, detail = ""): void {
  try {
    env.ANALYTICS?.writeDataPoint({ indexes: [formId], blobs: [event, detail], doubles: [1] });
  } catch {
    // Statistik darf nie die Zustellung stören
  }
}
