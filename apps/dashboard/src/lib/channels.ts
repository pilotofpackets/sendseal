/** Eingabefelder und Hilfetexte pro Kanal-Typ (entspricht den Adaptern in packages/channels). */
import type { ChannelType } from "./api.js";

export interface ConfigField {
  key: string;
  label: string;
  input: "text" | "email" | "url" | "number" | "secret" | "password" | "select";
  placeholder?: string;
  /** nur bei input = "select" */
  options?: { value: string; label: string }[];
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
    fields: [
      { key: "to", label: "Empfänger", input: "text", placeholder: "du@sendseal.de, kollegin@sendseal.de", required: true, hint: "Eine oder mehrere Adressen, mit Komma getrennt (höchstens 10)." },
      { key: "cc", label: "Kopie an (CC, optional)", input: "text", placeholder: "chef@sendseal.de", required: false, hint: "Steht für alle sichtbar in der Mail, höchstens 10." },
    ],
    help: "Jede Adresse (auch in CC) muss in Cloudflare als Destination Address bestätigt sein (Bestätigungs-Mail von Cloudflare).",
  },
  telegram: {
    fields: [
      { key: "chatId", label: "Chat-ID", input: "text", placeholder: "123456789 oder -100…", required: true, hint: "Eigene Chat-ID oder Gruppen-ID. Einfacher: „Per Link verbinden“." },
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
  smtp: {
    fields: [
      { key: "host", label: "SMTP-Server", input: "text", placeholder: "smtp.example.com", required: true },
      {
        key: "security",
        label: "Verschlüsselung",
        input: "select",
        required: true,
        options: [
          { value: "starttls", label: "STARTTLS (meist Port 587)" },
          { value: "tls", label: "TLS/SSL (meist Port 465)" },
        ],
      },
      { key: "port", label: "Port (optional)", input: "number", placeholder: "587 bzw. 465", required: false, hint: "Port 25 ist bei Cloudflare gesperrt." },
      { key: "username", label: "Benutzername (optional)", input: "text", placeholder: "formular@example.com", required: false },
      { key: "password", label: "Passwort", input: "password", required: false, hint: "Nur nötig mit Benutzername. Am besten ein App-Passwort nur für SendSeal." },
      { key: "from", label: "Absender-Adresse", input: "email", placeholder: "formular@example.com", required: true, hint: "Muss der Server für dieses Konto erlauben (SPF/DKIM der Domain)." },
      { key: "to", label: "Empfänger", input: "text", placeholder: "du@example.com, team@example.com", required: true, hint: "Eine oder mehrere Adressen, mit Komma getrennt (höchstens 10)." },
      { key: "cc", label: "Kopie an (CC, optional)", input: "text", placeholder: "chef@example.com", required: false },
    ],
    help: "Versand über einen eigenen Mailserver statt über Cloudflare – optional. Nur verschlüsselte Verbindungen; Zugangsdaten werden verschlüsselt gespeichert.",
  },
  signal: {
    fields: [
      { key: "apiUrl", label: "Adresse der Signal-Brücke", input: "url", placeholder: "https://signal.example.com", required: true, hint: "signal-cli-rest-api auf eigenem Server, nur per HTTPS und mit Zugangsschutz." },
      { key: "number", label: "Rufnummer der Brücke", input: "text", placeholder: "+4915112345678", required: true, hint: "Die bei der Brücke registrierte Signal-Nummer (Absender)." },
      { key: "recipients", label: "Empfänger", input: "text", placeholder: "+4917012345678, group.abc…", required: true, hint: "Rufnummern mit + oder Gruppen-IDs (group.…), mit Komma getrennt, höchstens 10." },
      { key: "token", label: "Token (optional)", input: "password", required: false, hint: "Wird als „Authorization: Bearer …“ an die Brücke geschickt, z. B. für einen Reverse-Proxy." },
      { key: "accessClientId", label: "Cloudflare Access Client-ID (optional)", input: "text", required: false, hint: "Wenn die Brücke hinter Cloudflare Tunnel und Access liegt (Service Token)." },
      { key: "accessClientSecret", label: "Cloudflare Access Client-Secret (optional)", input: "password", required: false },
    ],
    help: "Signal hat keine offizielle Bot-Schnittstelle. Nötig ist eine eigene signal-cli-rest-api mit eigener Rufnummer (Anleitung in docs/setup.md). Mit Ende-zu-Ende-Verschlüsselung bekommt Signal nur den Link „Nachricht öffnen“.",
  },
  ntfy: {
    fields: [
      { key: "server", label: "Server (optional)", input: "url", placeholder: "https://ntfy.sh", required: false, hint: "Leer lassen für ntfy.sh, sonst die Adresse des eigenen ntfy-Servers." },
      { key: "topic", label: "Thema", input: "text", placeholder: "sendseal-k7Qp2xVb9…", required: true, hint: "Buchstaben, Ziffern, - und _. Bei ntfy.sh ohne Token kann mitlesen, wer den Namen kennt: lang und zufällig wählen." },
      { key: "token", label: "Access-Token (optional)", input: "password", required: false, hint: "Für geschützte Themen (tk_…)." },
      {
        key: "priority",
        label: "Priorität",
        input: "select",
        required: true,
        options: [
          { value: "3", label: "Normal" },
          { value: "4", label: "Hoch" },
          { value: "5", label: "Dringend" },
          { value: "2", label: "Niedrig" },
          { value: "1", label: "Minimal" },
        ],
      },
    ],
    help: "Push-Nachricht aufs Handy mit der ntfy-App (Android, iOS, Browser). In der App das Thema abonnieren, fertig.",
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
  if (code === "not_configured") return "Auf dem Server fehlt etwas (z. B. TELEGRAM_BOT_TOKEN oder MAIL_FROM).";
  if (code === "config_invalid") return "Gespeicherte Konfiguration ist ungültig – bitte neu eintragen.";
  if (code === "config_decrypt_failed") return "Konfiguration lässt sich nicht entschlüsseln (SECRETS_KEY gewechselt?) – bitte neu eintragen.";
  if (code === "email_send_failed") return "E-Mail abgelehnt – ist die Adresse in Cloudflare als Destination Address bestätigt?";
  if (code === "email_sender_domain") return "Cloudflare lehnt den Absender ab – ist die Domain von MAIL_FROM unter Email Service → Email Sending eingerichtet?";
  if (code === "email_recipient_unverified") return "Diese Adresse ist in Cloudflare noch nicht als Destination Address bestätigt.";
  if (code === "email_recipient_suppressed") return "Cloudflare hat diese Adresse gesperrt (frühere Mails kamen zurück) – unter Email Service → Email Sending aus der Suppression-Liste entfernen.";
  if (code === "email_partial") return "Nur an einen Teil der Empfänger zugestellt – sind alle Adressen in Cloudflare als Destination Address bestätigt?";
  if (code === "smtp_auth_failed") return "SMTP-Anmeldung fehlgeschlagen – Benutzername und Passwort prüfen.";
  if (code === "smtp_rejected_recipient") return "Der Mailserver nimmt diesen Empfänger nicht an.";
  if (code === "smtp_no_starttls") return "Der Mailserver bietet kein STARTTLS an – „TLS/SSL“ und Port 465 versuchen.";
  if (code === "smtp_closed" || code === "smtp_protocol") return "Der Mailserver hat unerwartet geantwortet oder die Verbindung beendet – Port und Verschlüsselung prüfen.";
  if (code === "smtp_insecure") return "Unverschlüsseltes SMTP ist nur lokal zum Testen erlaubt.";
  if (/^smtp_5\d\d$/.test(code)) return `Der Mailserver lehnt ab (${code.slice(5)}).`;
  if (/^smtp_4\d\d$/.test(code)) return `Der Mailserver meldet einen vorübergehenden Fehler (${code.slice(5)}), es wird erneut versucht.`;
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
