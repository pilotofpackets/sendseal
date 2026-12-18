/**
 * Kleiner Client für die Telegram Bot API – nur was SendSeal für die Verknüpfung braucht.
 * Der Token kommt aus TELEGRAM_BOT_TOKEN und wird nie geloggt.
 */
import { hmacSha256Hex } from "@sendseal/shared";
import type { Env } from "../env.js";

const TIMEOUT_MS = 8_000;

export class TelegramApiError extends Error {
  override name = "TelegramApiError";
}

export async function callBot<T>(env: Env, method: string, body: Record<string, unknown> = {}): Promise<T> {
  if (!env.TELEGRAM_BOT_TOKEN) throw new TelegramApiError("not_configured");
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new TelegramApiError("unreachable");
  }
  const data = (await res.json().catch(() => null)) as { ok?: boolean; result?: T; description?: string } | null;
  if (!res.ok || !data?.ok) throw new TelegramApiError(`telegram_${res.status}`);
  return data.result as T;
}

let botUsername: { token: string; name: Promise<string> } | null = null;

/** Benutzername des Bots (für t.me-Links), einmal pro Isolate abgefragt. */
export function getBotUsername(env: Env): Promise<string> {
  const token = env.TELEGRAM_BOT_TOKEN ?? "";
  if (!botUsername || botUsername.token !== token) {
    const name = callBot<{ username: string }>(env, "getMe").then((r) => r.username);
    name.catch(() => (botUsername = null));
    botUsername = { token, name };
  }
  return botUsername.name;
}

/** Geheimnis für den Header X-Telegram-Bot-Api-Secret-Token – abgeleitet, kein weiteres Secret nötig. */
export async function webhookSecret(env: Env): Promise<string> {
  return (await hmacSha256Hex(env.SECRETS_KEY, "telegram-webhook:v1")).slice(0, 64);
}

export function webhookUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/telegram/webhook`;
}

let webhookReady: string | null = null;

/** Stellt sicher, dass Telegram Updates an diese Installation schickt (setWebhook nur bei Bedarf). */
export async function ensureWebhook(env: Env, baseUrl: string): Promise<void> {
  const url = webhookUrl(baseUrl);
  if (webhookReady === url) return;
  const info = await callBot<{ url: string }>(env, "getWebhookInfo");
  if (info.url !== url) {
    await callBot(env, "setWebhook", {
      url,
      secret_token: await webhookSecret(env),
      allowed_updates: ["message"],
      drop_pending_updates: true,
    });
    console.info("telegram_webhook_set");
  }
  webhookReady = url;
}
