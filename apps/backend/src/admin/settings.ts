/**
 * /api/settings – systemweite Einstellungen, nur für Admins (ab v0.42).
 *
 *   GET  /api/settings                 { alertChannelId, failureRetentionHours, alertThreshold }
 *   PUT  /api/settings                 alle drei Werte (fehlende bleiben, wie sie sind)
 *   POST /api/settings/alert-test      Testalarm an den eingestellten Alarm-Kanal
 */
import { Hono } from "hono";
import { readSettings, sendAlert, SETTINGS_LIMITS, writeSettings } from "../failures.js";
import type { AdminEnv } from "./auth.js";
import { ApiError, readJson } from "./http.js";
import { requireAdmin } from "./scope.js";
import * as v from "./validate.js";

export const settingsApi = new Hono<AdminEnv>();

settingsApi.use(async (c, next) => {
  requireAdmin(c);
  await next();
});

settingsApi.get("/", async (c) => c.json({ ok: true, settings: await readSettings(c.env.DB) }));

settingsApi.put("/", async (c) => {
  const body = await readJson(c);
  const next = await readSettings(c.env.DB);
  if (v.has(body, "alertChannelId")) {
    const id = v.optionalId(body, "alertChannelId");
    if (id) {
      const ch = await c.env.DB.prepare("SELECT verified_at FROM channels WHERE id = ?1").bind(id).first<{ verified_at: string | null }>();
      if (!ch) throw new ApiError(400, "invalid_input", "alertChannelId: Kanal nicht gefunden");
      if (!ch.verified_at) throw new ApiError(400, "invalid_input", "alertChannelId: Kanal ist nicht bestätigt");
    }
    next.alertChannelId = id;
  }
  if (v.has(body, "failureRetentionHours")) {
    const { min, max } = SETTINGS_LIMITS.failureRetentionHours;
    next.failureRetentionHours = v.int(body, "failureRetentionHours", min, max);
  }
  if (v.has(body, "alertThreshold")) {
    const { min, max } = SETTINGS_LIMITS.alertThreshold;
    next.alertThreshold = v.int(body, "alertThreshold", min, max);
  }
  await writeSettings(c.env.DB, next);
  if (next.failureRetentionHours === 0) {
    // Aufbewahrung ausgeschaltet: Vorhandenes sofort löschen
    await c.env.DB.prepare("UPDATE delivery_failures SET payload = NULL, expires_at = NULL WHERE payload IS NOT NULL").run();
  }
  return c.json({ ok: true, settings: next });
});

settingsApi.post("/alert-test", async (c) => {
  const s = await readSettings(c.env.DB);
  if (!s.alertChannelId) throw new ApiError(409, "no_alert_channel", "Kein Alarm-Kanal eingestellt.");
  const ok = await sendAlert(c.env, s.alertChannelId, { Hinweis: "Testalarm – so sehen Meldungen über ausgefallene Kanäle aus." }, "SendSeal: Testalarm");
  return c.json({ ok: true, delivered: ok });
});
