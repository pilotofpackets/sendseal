/**
 * Kanal Telegram über die Bot API (eigener Bot pro Installation, Token als Secret).
 * https://core.telegram.org/bots/api#sendmessage
 */
import { composeChatMessage } from "../compose.js";
import { resultFromError } from "../http.js";
import type { ChannelAdapter } from "../types.js";
import { ConfigError } from "../types.js";
import { asObject } from "../validate.js";

export interface TelegramConfig {
  /** numerische Chat-ID (auch negativ für Gruppen) oder @kanalname */
  chatId: string;
  /** optional: Thema in Gruppen mit Topics */
  threadId?: number;
}

const CHAT_ID = /^(-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/;

/** Telegram-HTML: nur &, < und > müssen escaped werden. */
const escapeTelegram = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const telegramAdapter: ChannelAdapter<TelegramConfig> = {
  type: "telegram",

  parseConfig(raw) {
    const obj = asObject(raw);
    const chatId = String(obj.chatId ?? "").trim();
    if (!CHAT_ID.test(chatId)) throw new ConfigError('"chatId" hat ein ungültiges Format');
    if (obj.threadId === undefined || obj.threadId === null || obj.threadId === "") return { chatId };
    const threadId = Number(obj.threadId);
    if (!Number.isInteger(threadId)) throw new ConfigError('"threadId" muss eine Zahl sein');
    return { chatId, threadId };
  },

  async send(sub, cfg, deps) {
    if (!deps.telegramBotToken) throw new ConfigError("TELEGRAM_BOT_TOKEN fehlt");
    const text = composeChatMessage(sub, {
      escape: escapeTelegram,
      bold: (s) => `<b>${s}</b>`,
      italic: (s) => `<i>${s}</i>`,
      link: (url, text) => `<a href="${url}">${text}</a>`,
      maxLength: 4096,
      maxValueLength: 1500,
    });
    try {
      const res = await deps.fetch(`https://api.telegram.org/bot${deps.telegramBotToken}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: cfg.chatId,
          ...(cfg.threadId !== undefined ? { message_thread_id: cfg.threadId } : {}),
          text,
          parse_mode: "HTML",
          link_preview_options: { is_disabled: true },
        }),
        signal: AbortSignal.timeout(deps.timeoutMs),
      });
      if (res.ok) return { ok: true };
      // 400 (Chat nicht gefunden, Bot nicht im Chat), 401/403 (Token, blockiert) → kein Retry
      return { ok: false, retryable: res.status === 429 || res.status >= 500, error: `telegram_${res.status}` };
    } catch (err) {
      return resultFromError(err);
    }
  },
};
