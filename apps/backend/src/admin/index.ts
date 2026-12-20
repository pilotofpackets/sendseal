/**
 * Admin-API unter /api/* – Grundlage für das Dashboard.
 *
 *   GET    /api/me                         angemeldeter Benutzer, Version, eingerichtete Funktionen, Schema-Stand
 *   *      /api/forms[/:id]                Formulare (+ /routes, /keys)
 *   *      /api/channels[/:id]             Kanäle (+ POST /:id/test)
 *   *      /api/users[/:id]                nur Admins
 *   *      /api/telegram/links[/:token]    Telegram per Deep-Link verknüpfen
 *   *      /api/keys[/:id]                 eigene API-Schlüssel für die REST-API (/v1)
 *   *      /api/failures[/:id]             fehlgeschlagene Zustellungen (+ POST /:id/resend)
 *   *      /api/settings                   Systemeinstellungen: Alarm-Kanal, Aufbewahrung, Monatsbericht (nur Admins)
 *   GET    /api/stats                      Tageszähler (Statistik)
 *   *      /api/config/export|import       Konfiguration als Datei
 *   GET    /api/update                     neuere SendSeal-Version verfügbar? Stand automatischer Updates (nur Admins)
 *   POST   /api/update/install             neueste Version jetzt installieren (Deploy Hook, nur Admins)
 *
 * Anmeldung über Cloudflare Access (siehe auth.ts), Antworten immer JSON, nie gecacht.
 */
import { Hono } from "hono";
import { availableChannelTypes } from "@sendseal/channels";
import { importSecretsKey, VERSION } from "@sendseal/shared";
import { apiKeysApi } from "./api-keys.js";
import { requireAccess, sameOriginOnly, type AdminEnv } from "./auth.js";
import { channelsApi } from "./channels.js";
import { formsApi } from "./forms.js";
import { ApiError, apiError } from "./http.js";
import { telegramApi } from "./telegram.js";
import { usersApi } from "./users.js";
import { failuresApi } from "./failures.js";
import { settingsApi } from "./settings.js";
import { statsApi } from "./stats.js";
import { configApi } from "./config.js";
import { requireAdmin } from "./scope.js";
import { autoUpdateInfo, checkForUpdate, triggerUpdate } from "../update.js";
import { schemaStatus } from "../schema.js";
import type { Env } from "../env.js";

export const adminApi = new Hono<AdminEnv>();

adminApi.use(async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
});
adminApi.use(sameOriginOnly);
adminApi.use(requireAccess);

adminApi.get("/me", async (c) => {
  const env = c.env;
  return c.json({
    ok: true,
    user: c.get("user"),
    version: VERSION,
    environment: env.ENVIRONMENT,
    publicBaseUrl: env.PUBLIC_BASE_URL ?? new URL(c.req.url).origin,
    channelTypes: availableChannelTypes(),
    features: {
      queue: Boolean(env.DELIVERY_QUEUE),
      email: Boolean(env.MAILER && env.MAIL_FROM),
      mailFrom: env.MAIL_FROM ?? null,
      telegram: Boolean(env.TELEGRAM_BOT_TOKEN),
      turnstile: Boolean(env.TURNSTILE_SECRET),
      /** E2E-Web-Modus (HPKE) einschaltbar (ab v0.24.0) */
      hpke: true,
      /** Datei-Uploads möglich (R2-Binding FILES vorhanden, ab v0.29.0) */
      files: Boolean(env.FILES),
      /** öffentlicher Turnstile-Site-Key für fertige Formulare (ab v0.30.0) */
      turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null,
    },
    /** Stand der Datenbank-Migrationen (ab v0.34.0) */
    schema: await schemaStatus(env.DB),
    /** fehlende Pflichtangaben der Installation (ab v0.50.0) */
    setup: await setupStatus(env),
  });
});

/** Was der Installation fehlt – bei der Installation ohne Rechner bricht der Deploy daran nicht ab */
async function setupStatus(env: Env): Promise<{ secretsKey: "ok" | "missing" | "invalid"; imprint: "ok" | "off" | "missing" }> {
  let secretsKey: "ok" | "missing" | "invalid" = "ok";
  if (!env.SECRETS_KEY?.trim()) secretsKey = "missing";
  else await importSecretsKey(env.SECRETS_KEY).catch(() => (secretsKey = "invalid"));
  const off = env.IMPRINT?.trim() === "off";
  const complete = Boolean(env.IMPRINT_NAME?.trim() && env.IMPRINT_ADDRESS?.trim() && env.IMPRINT_EMAIL?.trim());
  return { secretsKey, imprint: off ? "off" : complete ? "ok" : "missing" };
}

adminApi.route("/forms", formsApi);
adminApi.route("/channels", channelsApi);
adminApi.route("/users", usersApi);
adminApi.route("/telegram", telegramApi);
adminApi.route("/keys", apiKeysApi);
adminApi.route("/failures", failuresApi);
adminApi.route("/settings", settingsApi);
adminApi.route("/stats", statsApi);
adminApi.route("/config", configApi);

adminApi.get("/update", async (c) => {
  requireAdmin(c);
  return c.json({ ok: true, update: await checkForUpdate(c.env), autoUpdate: await autoUpdateInfo(c.env) });
});

adminApi.post("/update/install", async (c) => {
  requireAdmin(c);
  const update = await checkForUpdate(c.env);
  if (!update?.newer || !update.latest) throw new ApiError(409, "already_current", "Es läuft bereits die neueste Version.");
  const info = await autoUpdateInfo(c.env);
  if (!info.configured) {
    throw new ApiError(409, "no_deploy_hook", "Für Updates aus dem Dashboard fehlt das Secret UPDATE_DEPLOY_HOOK (Deploy Hook von Workers Builds).");
  }
  const attempt = await triggerUpdate(c.env, update.latest, "admin");
  if (attempt.error) throw new ApiError(502, "deploy_hook_failed", `Der Deploy Hook hat nicht geantwortet (${attempt.error}).`);
  return c.json({ ok: true, attempt });
});

adminApi.notFound((c) => apiError(c, 404, "not_found"));

adminApi.onError((err, c) => {
  if (err instanceof ApiError) return apiError(c, err.status, err.code, err.message !== err.code ? err.message : undefined);
  console.error("admin_error", err);
  return apiError(c, 500, "internal_error");
});
