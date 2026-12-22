/**
 * GET /f/:formId/key – öffentlicher Schlüssel für E2E-Formulare (von embed.js genutzt).
 * Enthält nur öffentliche Daten. Webseiten sollten den Fingerprint zusätzlich im HTML festlegen
 * (data-fingerprint), damit ein ausgetauschter Schlüssel auffällt.
 */
import { Hono } from "hono";
import type { AppEnv } from "../env.js";
import { loadFormConfig } from "../config/forms.js";

export const keyRoute = new Hono<AppEnv>();

keyRoute.get("/f/:formId/key", async (c) => {
  const form = await loadFormConfig(c.env, c.req.param("formId"));
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, max-age=300",
    "X-Content-Type-Options": "nosniff",
  };
  const failed = { ...headers, "Cache-Control": "no-store" };
  if (!form) return c.json({ ok: false, error: "not_found" }, 404, failed);
  if (!form.isActive) return c.json({ ok: false, error: "form_disabled" }, 403, failed);
  // Datei-Einstellungen, damit embed.js schon vor dem Upload prüfen (und bei E2E verschlüsseln) kann
  const files = form.files && c.env.FILES ? { maxFiles: form.files.maxFiles, maxFileMb: form.files.maxFileMb, types: form.files.types } : null;
  // Gestaltung fertiger Formulare (öffentlich) und Turnstile-Site-Key, wenn das Formular Turnstile verlangt
  const { hostedPage: _hosted, ...ui } = form.ui;
  const turnstile = (form.turnstileRequired || form.e2eMode !== "off") && c.env.TURNSTILE_SITE_KEY ? c.env.TURNSTILE_SITE_KEY : null;
  if (form.e2eMode === "off") return c.json({ ok: true, e2e: "off", files, ui, turnstile }, 200, headers);
  const key = form.keys.find((k) => k.alg === (form.e2eMode === "pgp" ? "pgp" : "hpke-x25519-aes256gcm"));
  if (!key) return c.json({ ok: false, error: "no_key" }, 503, failed);
  return c.json(
    {
      ok: true,
      e2e: form.e2eMode,
      key: { kid: key.id, alg: key.alg, publicKey: key.publicKey, fingerprint: key.fingerprint },
      plainFields: form.e2ePlainFields,
      files,
      ui,
      turnstile,
    },
    200,
    headers,
  );
});
