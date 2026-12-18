/**
 * POST /telegram/webhook – Updates vom eigenen Telegram-Bot.
 *
 * Einziger Zweck: Deep-Link-Verknüpfung. Schreibt jemand /start <token> (über t.me/<bot>?start=<token>),
 * wird ein Telegram-Kanal mit der Chat-ID dieses Chats angelegt. Nachrichteninhalte werden weder
 * gespeichert noch geloggt. Telegram authentifiziert sich mit dem Header X-Telegram-Bot-Api-Secret-Token.
 */
import { Hono } from "hono";
import { encryptJson, randomId, timingSafeEqual } from "@sendseal/shared";
import type { AppEnv, Env } from "../env.js";
import { secretsKey } from "../dispatch/dispatch.js";
import { callBot, webhookSecret } from "./bot.js";

interface TgChat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
  title?: string;
  first_name?: string;
  username?: string;
}

interface TgMessage {
  message_id: number;
  chat: TgChat;
  text?: string;
  message_thread_id?: number;
  is_topic_message?: boolean;
}

const START = /^\/start(?:@\w+)?(?:\s+(\S+))?\s*$/;
const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

export const telegramWebhook = new Hono<AppEnv>();

telegramWebhook.post("/telegram/webhook", async (c) => {
  const env = c.env;
  if (!env.TELEGRAM_BOT_TOKEN) return c.json({ ok: false, error: "not_found" }, 404);
  const given = c.req.header("x-telegram-bot-api-secret-token") ?? "";
  if (!timingSafeEqual(given, await webhookSecret(env))) return c.json({ ok: false, error: "forbidden" }, 403);

  const update = (await c.req.json().catch(() => null)) as { message?: TgMessage } | null;
  const msg = update?.message;
  const match = msg?.text ? START.exec(msg.text.trim()) : null;
  // Alles andere ignorieren, aber mit 200 bestätigen, sonst schickt Telegram es erneut
  if (!msg || !match) return c.json({ ok: true });

  const token = match[1];
  if (!token) {
    await reply(env, msg, "👋 Hallo! Dieser Bot stellt Formular-Einsendungen von SendSeal zu.\n\nZum Verbinden im SendSeal-Dashboard einen Telegram-Kanal anlegen und den Link öffnen.");
    return c.json({ ok: true });
  }

  const result = TOKEN.test(token) ? await linkChat(env, token, msg) : { ok: false as const };
  await reply(
    env,
    msg,
    result.ok
      ? `✅ Verbunden mit SendSeal als „${result.label}“.\n\nEinsendungen kommen ab jetzt hier an, sobald der Kanal mit einem Formular verbunden ist.`
      : "⚠️ Dieser Link ist ungültig, abgelaufen oder wurde schon benutzt. Bitte im SendSeal-Dashboard einen neuen erzeugen.",
  );
  return c.json({ ok: true });
});

async function linkChat(env: Env, token: string, msg: TgMessage): Promise<{ ok: true; label: string } | { ok: false }> {
  const row = await env.DB.prepare(
    `SELECT user_id, label FROM telegram_links
      WHERE token = ?1 AND channel_id IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  )
    .bind(token)
    .first<{ user_id: string; label: string | null }>();
  if (!row) return { ok: false };

  const chat = msg.chat;
  const label = (row.label ?? chatName(chat)).slice(0, 100);
  const config = {
    chatId: String(chat.id),
    ...(msg.is_topic_message && msg.message_thread_id ? { threadId: msg.message_thread_id } : {}),
  };
  const id = randomId(16, "ch_");
  const encrypted = await encryptJson(await secretsKey(env), config, `channel:${id}`);

  // Beides in einer Transaktion: Kanal nur anlegen, wenn der Token noch frei ist
  const [insert] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO channels (id, user_id, type, label, config_encrypted, verified_at)
       SELECT ?1, user_id, 'telegram', ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         FROM telegram_links WHERE token = ?4 AND channel_id IS NULL`,
    ).bind(id, label, encrypted, token),
    env.DB.prepare("UPDATE telegram_links SET channel_id = ?1 WHERE token = ?2 AND channel_id IS NULL").bind(id, token),
  ]);
  if (!insert?.meta.changes) return { ok: false };
  console.info("telegram_linked", JSON.stringify({ channel: id, chatType: chat.type }));
  return { ok: true, label };
}

function chatName(chat: TgChat): string {
  if (chat.title) return `Telegram · ${chat.title}`;
  if (chat.first_name) return `Telegram · ${chat.first_name}`;
  return "Telegram";
}

async function reply(env: Env, msg: TgMessage, text: string): Promise<void> {
  try {
    await callBot(env, "sendMessage", {
      chat_id: msg.chat.id,
      ...(msg.is_topic_message && msg.message_thread_id ? { message_thread_id: msg.message_thread_id } : {}),
      text,
    });
  } catch (err) {
    console.error("telegram_reply_failed", err instanceof Error ? err.message : String(err));
  }
}
