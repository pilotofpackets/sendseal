/**
 * Rollen und Besitz: Admins sehen und ändern alles, Benutzer nur ihre eigenen Formulare und Kanäle.
 * Fremde Objekte werden wie nicht vorhandene behandelt (404), damit IDs nicht erraten werden können.
 */
import type { Context } from "hono";
import type { Env } from "../env.js";
import { invalidateFormConfig } from "../config/forms.js";
import type { AdminEnv, AdminUser } from "./auth.js";
import { ApiError } from "./http.js";

export type AdminContext = Context<AdminEnv>;

export function isAdmin(user: AdminUser): boolean {
  return user.role === "admin";
}

export function requireAdmin(c: AdminContext): AdminUser {
  const user = c.get("user");
  if (!isAdmin(user)) throw new ApiError(403, "forbidden", "Nur für Admins.");
  return user;
}

/** Besitzer eines neuen Objekts: man selbst, Admins dürfen userId angeben. */
export async function targetUserId(c: AdminContext, requested: string | null): Promise<string> {
  const user = c.get("user");
  if (!requested || requested === user.id) return user.id;
  requireAdmin(c);
  const exists = await c.env.DB.prepare("SELECT 1 FROM users WHERE id = ?1").bind(requested).first();
  if (!exists) throw new ApiError(400, "invalid_input", "userId: Benutzer nicht gefunden");
  return requested;
}

/** Lädt eine Zeile, wenn sie dem Benutzer gehört (oder er Admin ist). */
export async function owned<T extends { user_id: string }>(
  c: AdminContext,
  table: "forms" | "channels",
  id: string,
  columns = "*",
): Promise<T> {
  const row = await c.env.DB.prepare(`SELECT ${columns} FROM ${table} WHERE id = ?1`).bind(id).first<T>();
  const user = c.get("user");
  if (!row || (!isAdmin(user) && row.user_id !== user.id)) throw new ApiError(404, "not_found");
  return row;
}

/** Cache leeren für alle Formulare, die einen Kanal (direkt oder als Ersatz) nutzen. */
export async function invalidateFormsUsingChannel(env: Env, channelId: string): Promise<void> {
  const { results } = await env.DB.prepare(
    "SELECT DISTINCT form_id FROM form_routes WHERE channel_id = ?1 OR fallback_channel_id = ?1",
  )
    .bind(channelId)
    .all<{ form_id: string }>();
  await Promise.all(results.map((r) => invalidateFormConfig(env, r.form_id)));
}

/** Cache leeren für alle Formulare eines Benutzers (vor dem Löschen aufrufen). */
export async function invalidateFormsOfUser(env: Env, userId: string): Promise<void> {
  const { results } = await env.DB.prepare("SELECT id FROM forms WHERE user_id = ?1").bind(userId).all<{ id: string }>();
  await Promise.all(results.map((r) => invalidateFormConfig(env, r.id)));
}

export const NOW_SQL = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
