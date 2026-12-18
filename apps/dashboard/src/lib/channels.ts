/** Eingabefelder und Hilfetexte pro Kanal-Typ (entspricht den Adaptern in packages/channels). */
import type { ChannelType } from "./api.js";

export interface ConfigField {
  key: string;
  label: string;
  input: "text" | "email" | "url" | "number" | "secret";
  placeholder?: string;
  hint?: string;
  required: boolean;
}

export interface ChannelSpec {
  fields: ConfigField[];
  /** kurze Anleitung, woher die Werte kommen */
  help: string;
}

export const CHANNEL_SPECS: Record<ChannelType, ChannelSpec> = {
  email: {
    fields: [{ key: "to", label: "Empfänger-Adresse", input: "email", placeholder: "du@sendseal.de", required: true }],
    help: "Die Adresse muss in Cloudflare Email Routing als Destination Address bestätigt sein (Bestätigungs-Mail von Cloudflare).",
  },
  telegram: {
    fields: [
      { key: "chatId", label: "Chat-ID", input: "text", placeholder: "123456789 oder -100…", required: true, hint: "Eigene Chat-ID oder Gruppen-ID. Ermitteln: dem Bot schreiben, dann pnpm cli telegram:chat-id." },
      { key: "threadId", label: "Thema-ID (optional)", input: "number", placeholder: "nur bei Gruppen mit Themen", required: false },
    ],
    help: "Braucht einen eigenen Bot (@BotFather) und das Secret TELEGRAM_BOT_TOKEN.",
  },
  slack: {
    fields: [{ key: "webhookUrl", label: "Incoming-Webhook-URL", input: "secret", placeholder: "https://hooks.slack.com/services/…", required: true }],
    help: "Slack → App „Incoming Webhooks“ → Kanal wählen → Webhook-URL kopieren.",
  },
  teams: {
    fields: [{ key: "webhookUrl", label: "Workflow-URL", input: "secret", placeholder: "https://….logic.azure.com/workflows/…", required: true }],
    help: "Teams → Workflows → „Bei Empfang einer Webhook-Anforderung in einem Kanal posten“ → URL kopieren.",
  },
  discord: {
    fields: [{ key: "webhookUrl", label: "Webhook-URL", input: "secret", placeholder: "https://discord.com/api/webhooks/…", required: true }],
    help: "Discord → Servereinstellungen → Integrationen → Webhooks → Neuer Webhook → URL kopieren.",
  },
  webhook: {
    fields: [
      { key: "url", label: "Ziel-URL", input: "url", placeholder: "https://example.com/hooks/sendseal", required: true },
      { key: "secret", label: "Signatur-Secret", input: "secret", required: true, hint: "Mindestens 16 Zeichen. Damit prüft dein Server die Signatur X-SendSeal-Signature." },
    ],
    help: "SendSeal schickt die Einsendung als JSON per POST, signiert mit HMAC-SHA256 (siehe docs/setup.md).",
  },
};

/** Formularwerte → Konfigurationsobjekt (leere optionale Felder entfallen). */
export function buildConfig(type: ChannelType, values: Record<string, string>): Record<string, unknown> {
  const config: Record<string, unknown> = {};
  for (const f of CHANNEL_SPECS[type].fields) {
    const v = (values[f.key] ?? "").trim();
    if (!v) continue;
    config[f.key] = f.input === "number" ? Number(v) : v;
  }
  return config;
}

/** Zufälliges Secret für Webhooks (32 Zeichen base64url). */
export function randomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Fehlercodes der Zustellung → verständlicher Text */
export function deliveryErrorText(code: string | null): string {
  if (!code) return "Unbekannter Fehler.";
  if (code === "network_error") return "Ziel nicht erreichbar (Netzwerkfehler).";
  if (code === "timeout") return "Ziel hat nicht rechtzeitig geantwortet.";
  if (code === "not_configured") return "Auf dem Server fehlt etwas (z. B. TELEGRAM_BOT_TOKEN oder Email Routing).";
  if (code === "config_invalid") return "Gespeicherte Konfiguration ist ungültig – bitte neu eintragen.";
  if (code === "config_decrypt_failed") return "Konfiguration lässt sich nicht entschlüsseln (SECRETS_KEY gewechselt?) – bitte neu eintragen.";
  if (code === "email_send_failed") return "E-Mail abgelehnt – ist die Adresse in Email Routing bestätigt?";
  const http = /^(?:http|telegram)_(\d{3})$/.exec(code);
  if (http) {
    const s = Number(http[1]);
    if (s === 401 || s === 403) return `Ziel lehnt ab (HTTP ${s}) – URL oder Token prüfen.`;
    if (s === 404) return "Ziel nicht gefunden (HTTP 404) – wurde der Webhook gelöscht?";
    if (s === 400) return "Ziel lehnt die Nachricht ab (HTTP 400) – Chat-ID bzw. Einstellungen prüfen.";
    return `Ziel antwortet mit HTTP ${s}.`;
  }
  return code;
}
