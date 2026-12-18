/**
 * /api/telegram/links – Deep-Link zum Verknüpfen eines Telegram-Chats.
 *
 *   POST /api/telegram/links        { label?, userId? } → { token, url, groupUrl, expiresAt }
 *   GET  /api/telegram/links/:token → { status: "pending" | "linked" | "expired", channelId? }
 *
 * Das Dashboard fragt den Status ab, bis der Bot /start <token> bekommen hat (telegram/webhook.ts).
 */
import { Hono } from "hono";
import { randomId } from "@sendseal/shared";
import { TelegramApiError, ensureWebhook, getBotUsername } from "../telegram/bot.js";
import type { AdminEnv } from "./auth.js";
import { ApiError, readJson } from "./http.js";
import { isAdmin, targetUserId } from "./scope.js";
import * as v from "./validate.js";

const LINK_TTL_MIN = 15;

export const telegramApi = new Hono<AdminEnv>();

telegramApi.post("/links", async (c) => {
  const env = c.env;
  if (!env.TELEGRAM_BOT_TOKEN) {
    throw new ApiError(503, "telegram_not_configured", "TELEGRAM_BOT_TOKEN ist nicht gesetzt (eigener Bot über @BotFather).");
  }
  const body = await readJson(c);
  const userId = await targetUserId(c, v.optionalId(body, "userId"));
  const label = v.optionalText(body, "label", 100);

  if (env.RL_FORM) {
    const { success } = await env.RL_FORM.limit({ key: `tglink:${c.get("user").id}` });
    if (!success) throw new ApiError(429, "rate_limited", "Zu viele Links, bitte kurz warten.");
  }

  const base = env.PUBLIC_BASE_URL ?? new URL(c.req.url).origin;
  let webhook: "ok" | "skipped" = "ok";
  let username: string;
  try {
    username = env.TELEGRAM_BOT_USERNAME?.replace(/^@/, "") || (await getBotUsername(env));
    if (base.startsWith("https://")) await ensureWebhook(env, base);
    else if (env.ENVIRONMENT === "development") webhook = "skipped";
    else throw new ApiError(400, "telegram_needs_https", "Telegram braucht eine öffentliche https-Adresse (PUBLIC_BASE_URL).");
  } catch (err) {
    if (err instanceof ApiError) throw err;
    const code = err instanceof TelegramApiError ? err.message : "unknown";
    console.error("telegram_setup_failed", code);
    throw new ApiError(502, "telegram_unavailable", code === "telegram_401" ? "Telegram lehnt den Bot-Token ab." : "Telegram ist gerade nicht erreichbar.");
  }

  const token = randomId(32);
  const expiresAt = new Date(Date.now() + LINK_TTL_MIN * 60_000).toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM telegram_links WHERE expires_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day')"),
    env.DB.prepare("INSERT INTO telegram_links (token, user_id, label, expires_at) VALUES (?1, ?2, ?3, ?4)").bind(token, userId, label, expiresAt),
  ]);

  return c.json(
    {
      ok: true,
      token,
      url: `https://t.me/${username}?start=${token}`,
      groupUrl: `https://t.me/${username}?startgroup=${token}`,
      botUsername: username,
      expiresAt,
      webhook,
    },
    201,
  );
});

telegramApi.get("/links/:token", async (c) => {
  const row = await c.env.DB.prepare("SELECT user_id, expires_at, channel_id FROM telegram_links WHERE token = ?1")
    .bind(c.req.param("token"))
    .first<{ user_id: string; expires_at: string; channel_id: string | null }>();
  const user = c.get("user");
  if (!row || (!isAdmin(user) && row.user_id !== user.id)) throw new ApiError(404, "not_found");
  const status = row.channel_id ? "linked" : row.expires_at < new Date().toISOString() ? "expired" : "pending";
  return c.json({ ok: true, status, channelId: row.channel_id });
});
