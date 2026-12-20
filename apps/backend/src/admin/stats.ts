/**
 * /api/stats – Tageszähler aus D1 (ab v0.43).
 *
 *   GET /api/stats?days=30[&formId=]   Summen, Verlauf pro Tag und pro Formular; Benutzer sehen nur ihre Formulare
 */
import { Hono } from "hono";
import { lastDays, readStats } from "../stats.js";
import type { AdminEnv } from "./auth.js";
import { ApiError } from "./http.js";
import { isAdmin } from "./scope.js";

export const statsApi = new Hono<AdminEnv>();

const ALLOWED_DAYS = [7, 30, 90, 365];

statsApi.get("/", async (c) => {
  const days = Number(c.req.query("days") ?? 30);
  if (!ALLOWED_DAYS.includes(days)) throw new ApiError(400, "invalid_input", `days: erlaubt sind ${ALLOWED_DAYS.join(", ")}`);
  const user = c.get("user");
  try {
    const stats = await readStats(c.env.DB, { ...lastDays(days), userId: isAdmin(user) ? null : user.id, formId: c.req.query("formId") ?? null });
    return c.json({ ok: true, stats });
  } catch (err) {
    // Tabelle fehlt: Migration 0009 noch nicht eingespielt
    if (err instanceof Error && /no such table/i.test(err.message)) throw new ApiError(503, "schema_behind", "Datenbank-Update fehlt (Migration 0009).");
    throw err;
  }
});
