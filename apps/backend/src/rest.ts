/**
 * REST-API unter /v1 – für Skripte und Automationen, Anmeldung per API-Schlüssel (Authorization: Bearer ssk_…).
 *
 *   GET  /v1/me                       Benutzer des Schlüssels, Version, Berechtigung
 *   *    /v1/forms[/:id]              Formulare (+ /routes, /keys) – wie /api/forms
 *   *    /v1/channels[/:id]           Kanäle (+ POST /:id/test)    – wie /api/channels
 *
 * Gleiche Handler und Rechte wie die Admin-API, aber ohne Cloudflare Access und ohne Cookies:
 * kein CSRF-Risiko, daher keine Origin-Prüfung; ändernde Anfragen brauchen trotzdem JSON.
 * Keine CORS-Header – gedacht für Server, nicht für Browser.
 */
import { Hono } from "hono";
import { VERSION } from "@sendseal/shared";
import { requireApiKey } from "./admin/api-keys.js";
import type { AdminEnv } from "./admin/auth.js";
import { channelsApi } from "./admin/channels.js";
import { formsApi } from "./admin/forms.js";
import { ApiError, apiError } from "./admin/http.js";

export const restApi = new Hono<AdminEnv>();

restApi.use(async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
});
restApi.use(requireApiKey);
restApi.use(async (c, next) => {
  const m = c.req.method;
  if (m !== "GET" && m !== "HEAD" && m !== "DELETE" && !(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return apiError(c, 415, "json_required");
  }
  await next();
});

restApi.get("/me", (c) => {
  const user = c.get("user");
  return c.json({ ok: true, user: { id: user.id, email: user.email, role: user.role }, scope: c.get("keyScope"), version: VERSION });
});
restApi.route("/forms", formsApi);
restApi.route("/channels", channelsApi);

restApi.notFound((c) => apiError(c, 404, "not_found"));
restApi.onError((err, c) => {
  if (err instanceof ApiError) return apiError(c, err.status, err.code, err.message !== err.code ? err.message : undefined);
  console.error("rest_error", err);
  return apiError(c, 500, "internal_error");
});
