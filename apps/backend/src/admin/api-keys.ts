/**
 * API-Schlüssel für die REST-API unter /v1 (ohne Cloudflare Access, z. B. für Skripte, n8n, CI).
 *
 * - Format: ssk_<32 Zeichen base64url> (24 Byte Zufall). Gespeichert wird nur der SHA-256-Hash.
 * - Ein Schlüssel handelt immer im Namen seines Benutzers (gleiche Rechte wie im Dashboard).
 * - scope "read": nur lesen (GET). scope "write": auch anlegen, ändern, löschen und Test senden.
 * - Verwaltet werden Schlüssel nur im Dashboard (/api/keys hinter Access) – ein Schlüssel kann keine Schlüssel anlegen.
 */
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { randomId, toBase64Url, toHex } from "@sendseal/shared";
import { ROLE_ADMIN, type AdminEnv, type AdminUser } from "./auth.js";
import { ApiError, apiError, readJson } from "./http.js";
import { NOW_SQL } from "./scope.js";
import * as v from "./validate.js";

export type KeyScope = "read" | "write";
const KEY_PATTERN = /^ssk_[A-Za-z0-9_-]{32}$/;
const MAX_KEYS_PER_USER = 20;

async function sha256Hex(text: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}

export function generateApiKey(): string {
  return `ssk_${toBase64Url(crypto.getRandomValues(new Uint8Array(24)))}`;
}

interface KeyRow {
  id: string;
  user_id: string;
  scope: KeyScope;
  expires_at: string | null;
  last_used_at: string | null;
  email: string;
  role_id: number;
}

/** Middleware für /v1: Authorization: Bearer ssk_… */
export const requireApiKey = createMiddleware<AdminEnv>(async (c, next) => {
  const auth = c.req.header("authorization") ?? "";
  const key = /^Bearer\s+(\S+)$/i.exec(auth)?.[1] ?? "";
  if (!KEY_PATTERN.test(key)) {
    c.header("WWW-Authenticate", 'Bearer realm="sendseal"');
    return apiError(c, 401, "unauthenticated", "API-Schlüssel fehlt oder hat ein ungültiges Format (Authorization: Bearer ssk_…).");
  }
  const row = await c.env.DB.prepare(
    `SELECT k.id, k.user_id, k.scope, k.expires_at, k.last_used_at, u.email, u.role_id
       FROM api_keys k JOIN users u ON u.id = k.user_id
      WHERE k.key_hash = ?1`,
  )
    .bind(await sha256Hex(key))
    .first<KeyRow>();
  if (!row) return apiError(c, 401, "unauthenticated", "Unbekannter oder widerrufener API-Schlüssel.");
  if (row.expires_at && row.expires_at < new Date().toISOString()) return apiError(c, 401, "key_expired", "API-Schlüssel ist abgelaufen.");

  if (c.env.RL_API) {
    const { success } = await c.env.RL_API.limit({ key: `api:${row.id}` });
    if (!success) return apiError(c, 429, "rate_limited", "Zu viele Anfragen – bitte kurz warten.");
  }

  // Lesende Schlüssel dürfen nichts ändern
  const method = c.req.method;
  if (row.scope === "read" && method !== "GET" && method !== "HEAD") {
    return apiError(c, 403, "insufficient_scope", "Dieser API-Schlüssel darf nur lesen.");
  }

  // Zuletzt benutzt: höchstens alle 5 Minuten schreiben
  const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
  if (!row.last_used_at || row.last_used_at < fiveMinAgo) {
    c.executionCtx.waitUntil(
      c.env.DB.prepare(`UPDATE api_keys SET last_used_at = ${NOW_SQL} WHERE id = ?1`).bind(row.id).run().catch(() => undefined),
    );
  }

  const user: AdminUser = { id: row.user_id, email: row.email, role: row.role_id === ROLE_ADMIN ? "admin" : "user" };
  c.set("user", user);
  c.set("keyScope", row.scope);
  await next();
});

/** Verwaltung unter /api/keys (Dashboard, hinter Access): nur die eigenen Schlüssel. */
export const apiKeysApi = new Hono<AdminEnv>();

interface ListRow {
  id: string;
  name: string;
  prefix: string;
  scope: KeyScope;
  expires_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

const dto = (r: ListRow) => ({
  id: r.id,
  name: r.name,
  prefix: r.prefix,
  scope: r.scope,
  expiresAt: r.expires_at,
  lastUsedAt: r.last_used_at,
  createdAt: r.created_at,
  expired: Boolean(r.expires_at && r.expires_at < new Date().toISOString()),
});

apiKeysApi.get("/", async (c) => {
  if (c.get("keyScope")) throw new ApiError(403, "forbidden", "Schlüssel werden nur im Dashboard verwaltet.");
  const res = await c.env.DB.prepare(
    "SELECT id, name, prefix, scope, expires_at, last_used_at, created_at FROM api_keys WHERE user_id = ?1 ORDER BY created_at DESC",
  )
    .bind(c.get("user").id)
    .all<ListRow>();
  return c.json({ ok: true, keys: (res.results ?? []).map(dto) });
});

apiKeysApi.post("/", async (c) => {
  if (c.get("keyScope")) throw new ApiError(403, "forbidden", "Schlüssel werden nur im Dashboard verwaltet.");
  const user = c.get("user");
  const body = await readJson(c);
  const name = v.text(body, "name", 100);
  const scope = v.oneOf(body, "scope", ["read", "write"] as const);
  const days = v.has(body, "expiresInDays") && body.expiresInDays !== null ? v.int(body, "expiresInDays", 1, 3650) : null;

  const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ?1").bind(user.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_KEYS_PER_USER) throw new ApiError(409, "too_many_keys", `Höchstens ${MAX_KEYS_PER_USER} Schlüssel pro Benutzer.`);

  const key = generateApiKey();
  const id = randomId(12, "ak_");
  const expiresAt = days ? new Date(Date.now() + days * 86_400_000).toISOString() : null;
  await c.env.DB.prepare(
    "INSERT INTO api_keys (id, user_id, name, prefix, key_hash, scope, expires_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
  )
    .bind(id, user.id, name, key.slice(0, 12), await sha256Hex(key), scope, expiresAt)
    .run();
  const row = await c.env.DB.prepare("SELECT id, name, prefix, scope, expires_at, last_used_at, created_at FROM api_keys WHERE id = ?1")
    .bind(id)
    .first<ListRow>();
  // Der Schlüssel steht nur in dieser einen Antwort
  return c.json({ ok: true, key, apiKey: dto(row!) }, 201);
});

apiKeysApi.delete("/:id", async (c) => {
  if (c.get("keyScope")) throw new ApiError(403, "forbidden", "Schlüssel werden nur im Dashboard verwaltet.");
  const res = await c.env.DB.prepare("DELETE FROM api_keys WHERE id = ?1 AND user_id = ?2").bind(c.req.param("id"), c.get("user").id).run();
  if (!res.meta.changes) throw new ApiError(404, "not_found");
  return c.json({ ok: true });
});
