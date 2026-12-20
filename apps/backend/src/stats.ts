/**
 * Statistik aus den D1-Tageszählern (daily_stats, ab v0.43) und Monatsbericht.
 *
 * Nur Zahlen pro Formular, Tag und Ereignis – keine Inhalte. Der Monatsbericht geht am 1. jedes Monats
 * (täglicher Cron) an den eingestellten Berichts-Kanal: pro Formular eingegangen, zugestellt, fehlgeschlagen, Spam.
 */
import { utcDay, type TrackEvent } from "./analytics.js";
import type { Env } from "./env.js";
import { readSettings, sendAlert } from "./failures.js";

import { addDays, emptyCounts, monthName, monthRange, previousMonth, reportFields, type Counts, type StatsResult } from "./report.js";

export { lastDays } from "./report.js";

/** Behalten: gut ein Jahr, damit der Vorjahresmonat noch da ist */
export const STATS_KEEP_DAYS = 400;

/**
 * Zähler im Zeitraum [from, to] (UTC-Tage). userId = null: alle Formulare (Admin), sonst nur die eigenen.
 */
export async function readStats(db: D1Database, opts: { from: string; to: string; userId: string | null; formId?: string | null }): Promise<StatsResult> {
  const where = ["s.day >= ?1", "s.day <= ?2"];
  const args: unknown[] = [opts.from, opts.to];
  if (opts.userId) {
    args.push(opts.userId);
    where.push(`f.user_id = ?${args.length}`);
  }
  if (opts.formId) {
    args.push(opts.formId);
    where.push(`s.form_id = ?${args.length}`);
  }
  const { results } = await db
    .prepare(
      `SELECT s.day, s.form_id, f.name AS form_name, s.event, s.count FROM daily_stats s JOIN forms f ON f.id = s.form_id
       WHERE ${where.join(" AND ")}`,
    )
    .bind(...args)
    .all<{ day: string; form_id: string; form_name: string; event: TrackEvent; count: number }>();

  const totals = emptyCounts();
  const byDay = new Map<string, Counts>();
  const byForm = new Map<string, { formId: string; formName: string } & Counts>();
  for (let d = opts.from; d <= opts.to; d = addDays(d, 1)) byDay.set(d, emptyCounts());
  for (const r of results) {
    if (!(r.event in totals)) continue;
    totals[r.event] += r.count;
    const day = byDay.get(r.day);
    if (day) day[r.event] += r.count;
    let f = byForm.get(r.form_id);
    if (!f) byForm.set(r.form_id, (f = { formId: r.form_id, formName: r.form_name, ...emptyCounts() }));
    f[r.event] += r.count;
  }
  return {
    from: opts.from,
    to: opts.to,
    totals,
    days: [...byDay].map(([day, c]) => ({ day, ...c })),
    forms: [...byForm.values()].sort((a, b) => b.received - a.received || a.formName.localeCompare(b.formName)),
  };
}

/** Bericht für einen Monat verschicken. Liefert false, wenn kein Berichts-Kanal eingestellt ist oder das Senden scheitert. */
export async function sendMonthlyReport(env: Env, month: string): Promise<boolean> {
  const settings = await readSettings(env.DB);
  if (!settings.reportChannelId) return false;
  const range = monthRange(month);
  const stats = await readStats(env.DB, { ...range, userId: null });
  const open = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM delivery_failures WHERE resent_at IS NULL AND failed_at >= ?1 AND failed_at < ?2",
  )
    .bind(`${range.from}T00:00:00Z`, `${range.to}T23:59:59.999Z`)
    .first<{ n: number }>()
    .catch(() => ({ n: 0 }));
  return sendAlert(env, settings.reportChannelId, reportFields(stats, open?.n ?? 0), `📊 SendSeal: Monatsbericht ${monthName(month)}`, "/admin/#/stats");
}

/** Täglicher Cron: am 1. den Bericht für den Vormonat schicken (höchstens einmal pro Monat). */
export async function monthlyReportIfDue(env: Env, now = new Date()): Promise<void> {
  if (now.getUTCDate() !== 1) return;
  const month = previousMonth(now);
  try {
    const done = await env.DB.prepare("SELECT value FROM settings WHERE key = 'lastReportMonth'").first<{ value: string }>();
    if (done?.value === month) return;
    const sent = await sendMonthlyReport(env, month);
    if (!sent) return;
    await env.DB.prepare(
      "INSERT INTO settings (key, value) VALUES ('lastReportMonth', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
    )
      .bind(month)
      .run();
    console.info("monthly_report_sent", month);
  } catch (err) {
    console.error("monthly_report_failed", err instanceof Error ? err.message : String(err));
  }
}

/** Täglicher Cron: alte Zähler und solche gelöschter Formulare entfernen. */
export async function cleanupStats(db: D1Database): Promise<number> {
  try {
    const [a, b] = await db.batch([
      db.prepare("DELETE FROM daily_stats WHERE day < ?1").bind(addDays(utcDay(), -STATS_KEEP_DAYS)),
      db.prepare("DELETE FROM daily_stats WHERE form_id NOT IN (SELECT id FROM forms)"),
    ]);
    return (a?.meta.changes ?? 0) + (b?.meta.changes ?? 0);
  } catch (err) {
    console.error("stats_cleanup_failed", err instanceof Error ? err.message : String(err));
    return 0;
  }
}
