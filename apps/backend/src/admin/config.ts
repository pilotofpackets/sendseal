/**
 * /api/config – Konfiguration als Datei exportieren und importieren (ab v0.44).
 *
 *   GET  /api/config/export?secrets=encrypted|none[&user=<id>]   JSON-Datei zum Herunterladen
 *   POST /api/config/import  { file, dryRun?, userId? }          prüfen (dryRun) oder übernehmen
 *
 * Kanal-Konfigurationen bleiben write-only: Die API exportiert sie nur verschlüsselt (SECRETS_KEY) oder gar nicht.
 * Klartext exportiert nur die CLI des Betreibers (pnpm cli config:export --secrets plain).
 * Der Import läuft als ein D1-Batch – entweder alles oder nichts.
 */
import { Hono } from "hono";
import { getAdapter } from "@sendseal/channels";
import {
  buildConfigFile,
  ConfigFileError,
  decryptJson,
  encryptJson,
  EXISTING_SQL,
  EXPORT_SQL,
  parseConfigFile,
  planImport,
  referencedIds,
  VERSION,
  type ExportRows,
} from "@sendseal/shared";
import { invalidateFormConfig } from "../config/forms.js";
import { secretsKey } from "../dispatch/dispatch.js";
import type { AdminEnv } from "./auth.js";
import { ApiError, readJson } from "./http.js";
import { isAdmin, targetUserId } from "./scope.js";
import * as v from "./validate.js";

/** Obergrenze für Importdateien (PGP-Schlüssel sind je einige KB groß) */
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export const configApi = new Hono<AdminEnv>();

configApi.get("/export", async (c) => {
  const user = c.get("user");
  const secrets = c.req.query("secrets") ?? "encrypted";
  if (secrets !== "encrypted" && secrets !== "none") {
    throw new ApiError(400, "invalid_input", "secrets: erlaubt sind encrypted und none (Klartext nur über die CLI).");
  }
  const userId = await targetUserId(c, c.req.query("user") || null);
  const db = c.env.DB;
  const [channels, forms, keys, routes] = await db.batch([
    db.prepare(EXPORT_SQL.channels).bind(userId),
    db.prepare(EXPORT_SQL.forms).bind(userId),
    db.prepare(EXPORT_SQL.keys).bind(userId),
    db.prepare(EXPORT_SQL.routes).bind(userId),
  ]);
  let settings: ExportRows["settings"] = null;
  if (isAdmin(user)) {
    try {
      settings = (await db.prepare(EXPORT_SQL.settings).all<{ key: string; value: string }>()).results;
    } catch {
      settings = null; // Migration 0008 fehlt
    }
  }
  const file = await buildConfigFile(
    {
      channels: channels!.results as ExportRows["channels"],
      forms: forms!.results as ExportRows["forms"],
      keys: keys!.results as ExportRows["keys"],
      routes: routes!.results as ExportRows["routes"],
      settings,
    },
    { secrets, app: VERSION },
  );
  console.info("config_export", JSON.stringify({ user: userId, secrets, forms: file.forms.length, channels: file.channels.length }));
  const day = new Date().toISOString().slice(0, 10);
  c.header("Content-Disposition", `attachment; filename="sendseal-config-${day}.json"`);
  return c.json(file);
});

configApi.post("/import", async (c) => {
  const body = await readJson(c, MAX_IMPORT_BYTES);
  const userId = await targetUserId(c, v.optionalId(body, "userId"));
  const dryRun = v.has(body, "dryRun") ? v.bool(body, "dryRun") : false;
  const db = c.env.DB;
  const key = await secretsKey(c.env);

  let plan;
  try {
    const file = parseConfigFile(body.file);
    const ids = referencedIds(file);
    const [forms, channels, keys] = await db.batch([
      db.prepare(EXISTING_SQL.forms).bind(JSON.stringify(ids.forms)),
      db.prepare(EXISTING_SQL.channels).bind(JSON.stringify(ids.channels)),
      db.prepare(EXISTING_SQL.keys).bind(JSON.stringify(ids.keys)),
    ]);
    plan = await planImport(file, {
      userId,
      allowSettings: isAdmin(c.get("user")),
      filesAvailable: Boolean(c.env.FILES),
      collectMissingConfig: dryRun,
      existing: {
        forms: forms!.results as { id: string; user_id: string }[],
        channels: channels!.results as { id: string; user_id: string; type: string }[],
        keys: keys!.results as { id: string; form_id: string }[],
      },
      parseChannelConfig: (type, raw) => {
        const adapter = getAdapter(type);
        if (!adapter) throw new Error(`unbekannter Kanal-Typ ${type}`);
        return adapter.parseConfig(raw);
      },
      encrypt: (config, id) => encryptJson(key, config, `channel:${id}`),
      decrypt: (encrypted, id) => decryptJson(key, encrypted, `channel:${id}`),
    });
  } catch (err) {
    if (err instanceof ConfigFileError) throw new ApiError(400, "invalid_config_file", err.message);
    throw err;
  }

  if (!dryRun && plan.statements.length > 0) {
    // ein Batch = eine Transaktion: bei einem Fehler bleibt alles beim Alten
    await db.batch(plan.statements.map((s) => db.prepare(s.sql).bind(...s.params)));
    await Promise.all(plan.formIds.map((id) => invalidateFormConfig(c.env, id)));
  }
  console.info(
    "config_import",
    JSON.stringify({ user: userId, dryRun, statements: plan.statements.length, forms: plan.formIds.length, settings: plan.summary.settings }),
  );
  return c.json({
    ok: true,
    dryRun,
    applied: !dryRun,
    summary: plan.summary,
    /** nur im Probelauf: Kanäle, deren Zugangsdaten vor dem Übernehmen eingegeben werden müssen */
    missingConfig: plan.missingConfig,
    warnings: plan.warnings,
    statements: plan.statements.length,
  });
});
