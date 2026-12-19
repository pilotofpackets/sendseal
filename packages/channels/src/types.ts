import type { ChannelType, DeliveryResult, Submission } from "@sendseal/shared";
import type { SmtpConnect } from "./smtp.js";

/**
 * Was ein Adapter von außen braucht. Bewusst unabhängig vom Worker-Env,
 * damit die Adapter auch in Tools (z. B. „Test senden" im CLI) laufen.
 */
export interface ChannelDeps {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  /** Cloudflare Email Routing: rohe MIME-Nachricht an eine bestätigte Adresse */
  sendRawEmail?: (from: string, to: string, raw: string) => Promise<void>;
  /** Absenderadresse auf der eigenen Domain, z. B. formular@sendseal.de */
  mailFrom?: string;
  /** Token des eigenen Telegram-Bots */
  telegramBotToken?: string;
  /** öffentliche Basis-URL der Installation, z. B. https://f.sendseal.de */
  publicBaseUrl?: string;
  /** TCP/TLS-Verbindung für den SMTP-Kanal (im Worker: cloudflare:sockets) */
  smtpConnect?: SmtpConnect;
  /** nur lokal: SMTP ohne Verschlüsselung gegen localhost erlauben */
  allowInsecureSmtp?: boolean;
  /** Zeitlimit pro Zustellung */
  timeoutMs: number;
}

export interface ChannelAdapter<Config = unknown> {
  type: ChannelType;
  /** prüft die (entschlüsselte) Konfiguration; wirft ConfigError */
  parseConfig(raw: unknown): Config;
  send(submission: Submission, config: Config, deps: ChannelDeps): Promise<DeliveryResult>;
}

export class ConfigError extends Error {
  override name = "ConfigError";
}
