/**
 * Fehlgeschlagene Zustellungen, Zustand der Kanäle und Alarm (ab v0.42).
 *
 * - Endgültige Fehlschläge (nach Retries und Ersatzkanal) landen mit Metadaten in delivery_failures.
 * - Die Einsendung selbst nur, wenn ein Admin die Aufbewahrung eingeschaltet hat (Standard: aus, No-Storage):
 *   verschlüsselt mit SECRETS_KEY und höchstens failureRetentionHours lang, damit man sie erneut senden kann.
 * - channel_health zählt aufeinanderfolgende Fehlschläge; ab alertThreshold (oder sofort bei Konfigurationsfehlern)
 *   geht höchstens einmal pro Ausfall ein Alarm an den Alarm-Kanal. Eine erfolgreiche Zustellung setzt alles zurück.
 *
 * Fehler hier dürfen die Zustellung nie aufhalten: alles ist in try/catch und protokolliert nur Metadaten.
 */
import { decryptJson, encryptJson, randomId, type ChannelRef, type Submission } from "@sendseal/shared";
import type { Env } from "./env.js";
import { buildChannelDeps } from "./dispatch/deps.js";
import { deliverChannel, secretsKey } from "./dispatch/dispatch.js";

export interface SystemSettings {
  /** Kanal für Alarme; null = kein Alarm */
  alertChannelId: string | null;
  /** fehlgeschlagene Einsendungen so lange verschlüsselt aufbewahren (0 = gar nicht) */
  failureRetentionHours: number;
  /** Alarm ab so vielen aufeinanderfolgenden Fehlschlägen eines Kanals */
  alertThreshold: number;
  /** Kanal für den Monatsbericht am 1. jedes Monats (ab v0.43); null = kein Bericht */
  reportChannelId: string | null;
}

export const DEFAULT_SETTINGS: SystemSettings = { alertChannelId: null, failureRetentionHours: 0, alertThreshold: 3, reportChannelId: null };
export const SETTINGS_LIMITS = { failureRetentionHours: { min: 0, max: 168 }, alertThreshold: { min: 1, max: 20 } } as const;

/** Metadaten bleiben 30 Tage, dann löscht der Cron sie */
export const FAILURE_KEEP_DAYS = 30;
/** Höchstens ein Alarm pro Kanal und Tag, solange er ausfällt */
const ALERT_REPEAT_HOURS = 24;
/** Fehler, bei denen Warten nichts hilft: sofort alarmieren */
const PERMANENT_ERRORS = new Set(["config_invalid", "config_decrypt_failed", "not_configured", "no_adapter"]);

export async function readSettings(db: D1Database): Promise<SystemSettings> {
  try {
    const { results } = await db.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
    const map = new Map(results.map((r) => [r.key, r.value]));
    const int = (k: keyof typeof SETTINGS_LIMITS, fallback: number) => {
      const n = Number(map.get(k));
      const { min, max } = SETTINGS_LIMITS[k];
      return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
    };
    return {
      alertChannelId: map.get("alertChannelId") || null,
      failureRetentionHours: int("failureRetentionHours", DEFAULT_SETTINGS.failureRetentionHours),
      alertThreshold: int("alertThreshold", DEFAULT_SETTINGS.alertThreshold),
      reportChannelId: map.get("reportChannelId") || null,
    };
  } catch {
    // Tabelle fehlt (Migration 0008 noch nicht eingespielt)
    return { ...DEFAULT_SETTINGS };
  }
}

export async function writeSettings(db: D1Database, s: SystemSettings): Promise<void> {
  const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
  const upsert = (key: string, value: string) =>
    db.prepare(`INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2, updated_at = ${now}`).bind(key, value);
  await db.batch([
    s.alertChannelId ? upsert("alertChannelId", s.alertChannelId) : db.prepare("DELETE FROM settings WHERE key = 'alertChannelId'"),
    s.reportChannelId ? upsert("reportChannelId", s.reportChannelId) : db.prepare("DELETE FROM settings WHERE key = 'reportChannelId'"),
    upsert("failureRetentionHours", String(s.failureRetentionHours)),
    upsert("alertThreshold", String(s.alertThreshold)),
  ]);
}

const failureContext = (id: string) => `failure:${id}`;

export interface FailureInput {
  formId: string;
  routeId: string | null;
  channel: Pick<ChannelRef, "id" | "type" | "label">;
  submission: Submission;
  error: string;
  attempts: number;
}

/** Endgültigen Fehlschlag festhalten, Kanal-Zustand fortschreiben und ggf. alarmieren. */
export async function recordFailure(env: Env, input: FailureInput): Promise<void> {
  try {
    const settings = await readSettings(env.DB);
    const id = randomId(16, "df_");
    let payload: string | null = null;
    let expiresAt: string | null = null;
    if (settings.failureRetentionHours > 0) {
      const key = await secretsKey(env);
      payload = await encryptJson(key, input.submission, failureContext(id));
      expiresAt = new Date(Date.now() + settings.failureRetentionHours * 3_600_000).toISOString();
    }
    await env.DB.prepare(
      `INSERT INTO delivery_failures (id, form_id, route_id, channel_id, channel_type, channel_label, submission_id, error, attempts, payload, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
    )
      .bind(id, input.formId, input.routeId, input.channel.id, input.channel.type, input.channel.label, input.submission.id, input.error, input.attempts, payload, expiresAt)
      .run();
    await channelFailed(env, settings, input.channel, input.error, input.submission.formName);
  } catch (err) {
    console.error("failure_record_failed", err instanceof Error ? err.message : String(err));
  }
}

/** Kanal ist ausgefallen, die Nachricht kam aber über den Ersatzkanal an: nur den Zustand fortschreiben. */
export async function noteChannelFailure(env: Env, channel: FailureInput["channel"], error: string, formName: string): Promise<void> {
  try {
    await channelFailed(env, await readSettings(env.DB), channel, error, formName);
  } catch (err) {
    console.error("channel_health_failed", err instanceof Error ? err.message : String(err));
  }
}

/** Erfolgreiche Zustellung: Zähler zurücksetzen (schreibt nur, wenn vorher etwas schiefging). */
export async function channelOk(env: Env, channelId: string): Promise<void> {
  try {
    await env.DB.prepare(
      `UPDATE channel_health SET fail_count = 0, alerted_at = NULL, last_ok_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE channel_id = ?1 AND (fail_count > 0 OR alerted_at IS NOT NULL)`,
    )
      .bind(channelId)
      .run();
  } catch {
    // Migration fehlt: egal
  }
}

async function channelFailed(env: Env, settings: SystemSettings, channel: FailureInput["channel"], error: string, formName: string): Promise<void> {
  const row = await env.DB.prepare(
    `INSERT INTO channel_health (channel_id, fail_count, last_error, last_failed_at) VALUES (?1, 1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     ON CONFLICT(channel_id) DO UPDATE SET fail_count = fail_count + 1, last_error = ?2, last_failed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     RETURNING fail_count, alerted_at`,
  )
    .bind(channel.id, error)
    .first<{ fail_count: number; alerted_at: string | null }>();
  if (!row || !settings.alertChannelId || settings.alertChannelId === channel.id) return;
  const due = row.fail_count >= settings.alertThreshold || PERMANENT_ERRORS.has(error);
  const recently = row.alerted_at && Date.now() - Date.parse(row.alerted_at) < ALERT_REPEAT_HOURS * 3_600_000;
  if (!due || recently) return;
  const sent = await sendAlert(env, settings.alertChannelId, {
    Kanal: `${channel.label} (${channel.type})`,
    Fehler: error,
    "Fehlschläge in Folge": String(row.fail_count),
    "Zuletzt bei Formular": formName,
  });
  if (sent) {
    await env.DB.prepare("UPDATE channel_health SET alerted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE channel_id = ?1").bind(channel.id).run();
  }
}

/** Systemnachricht (Alarm, Bericht) an einen Kanal schicken. Inhalte von Einsendungen gehen nie mit, nur Metadaten. */
export async function sendAlert(
  env: Env,
  alertChannelId: string,
  fields: Record<string, string>,
  title = "⚠️ SendSeal: Kanal fällt aus",
  dashboardPath = "/admin/#/failures",
): Promise<boolean> {
  const ch = await env.DB.prepare("SELECT id, type, label, config_encrypted, verified_at IS NOT NULL AS verified FROM channels WHERE id = ?1")
    .bind(alertChannelId)
    .first<{ id: string; type: ChannelRef["type"]; label: string; config_encrypted: string; verified: number }>();
  if (!ch || !ch.verified) {
    console.warn("alert_channel_unavailable", alertChannelId);
    return false;
  }
  const base = env.PUBLIC_BASE_URL?.replace(/\/+$/, "");
  const sub: Submission = {
    id: randomId(16, "alert_"),
    formId: "system",
    formName: "SendSeal",
    fields: { ...fields, ...(base ? { Dashboard: `${base}${dashboardPath}` } : {}) },
    subject: title,
    replyTo: null,
    envelope: null,
    meta: { receivedAt: new Date().toISOString(), origin: null, country: null },
  };
  const result = await deliverChannel(
    { id: ch.id, type: ch.type, label: ch.label, configEncrypted: ch.config_encrypted, verified: true },
    sub,
    await secretsKey(env),
    buildChannelDeps(env),
    true,
  );
  if (!result.ok) console.error("alert_failed", JSON.stringify({ channel: ch.id, error: result.error }));
  return result.ok;
}

/** Aufbewahrte Einsendung lesen (null, wenn keine mehr da ist). */
export async function failurePayload(env: Env, id: string, payload: string | null, expiresAt: string | null): Promise<Submission | null> {
  if (!payload || (expiresAt && Date.parse(expiresAt) < Date.now())) return null;
  return decryptJson<Submission>(await secretsKey(env), payload, failureContext(id));
}

/** Täglicher Cron: abgelaufene Einsendungen löschen, alte Metadaten entfernen. */
export async function cleanupFailures(db: D1Database): Promise<{ payloads: number; rows: number }> {
  try {
    const [a, b] = await db.batch([
      db.prepare("UPDATE delivery_failures SET payload = NULL WHERE payload IS NOT NULL AND expires_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"),
      db.prepare(`DELETE FROM delivery_failures WHERE failed_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${FAILURE_KEEP_DAYS} days')`),
    ]);
    return { payloads: a?.meta.changes ?? 0, rows: b?.meta.changes ?? 0 };
  } catch (err) {
    console.error("failures_cleanup_failed", err instanceof Error ? err.message : String(err));
    return { payloads: 0, rows: 0 };
  }
}
