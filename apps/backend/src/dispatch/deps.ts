import { EmailMessage } from "cloudflare:email";
import { connect } from "cloudflare:sockets";
import type { ChannelDeps } from "@sendseal/channels";
import type { Env } from "../env.js";

const DEFAULT_TIMEOUT_MS = 10_000;

/** Baut die Abhängigkeiten für die Kanal-Adapter aus dem Worker-Env. */
export function buildChannelDeps(env: Env): ChannelDeps {
  return {
    fetch: (input, init) => fetch(input, init),
    publicBaseUrl: env.PUBLIC_BASE_URL,
    mailFrom: env.MAIL_FROM,
    telegramBotToken: env.TELEGRAM_BOT_TOKEN,
    sendRawEmail: env.MAILER
      ? async (from, to, raw) => {
          await env.MAILER!.send(new EmailMessage(from, to, raw));
        }
      : undefined,
    // SMTP-Kanal: TLS direkt (465) oder per STARTTLS (587); „none“ nur lokal
    smtpConnect: (host, port, security) =>
      connect({ hostname: host, port }, { secureTransport: security === "tls" ? "on" : security === "starttls" ? "starttls" : "off", allowHalfOpen: false }),
    allowInsecureSmtp: env.ENVIRONMENT === "development",
    timeoutMs: DEFAULT_TIMEOUT_MS,
  };
}
