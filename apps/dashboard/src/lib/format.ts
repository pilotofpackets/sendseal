import type { ChannelType, FormWarning } from "./api.js";

export const CHANNEL_LABEL: Record<ChannelType, string> = {
  email: "E-Mail",
  telegram: "Telegram",
  slack: "Slack",
  teams: "Microsoft Teams",
  discord: "Discord",
  webhook: "Webhook",
  smtp: "E-Mail (SMTP)",
  signal: "Signal",
  ntfy: "ntfy (Push)",
};

export const WARNING_TEXT: Record<FormWarning, string> = {
  no_routes: "Noch kein Kanal verbunden – Einsendungen werden angenommen, aber nirgends zugestellt.",
  turnstile_secret_missing: "Turnstile ist verlangt, aber TURNSTILE_SECRET ist nicht gesetzt – Einsendungen schlagen fehl.",
  mailer_missing: "E-Mail-Kanal verbunden, aber Email Routing (MAILER/MAIL_FROM) ist nicht eingerichtet.",
  telegram_token_missing: "Telegram-Kanal verbunden, aber TELEGRAM_BOT_TOKEN ist nicht gesetzt.",
  all_origins_allowed: "Keine Origins eingetragen – jede Webseite darf an dieses Formular senden.",
  routes_may_miss: "Alle Kanäle haben eine Bedingung – passt keine, wird die Einsendung nirgends zugestellt. Tipp: einen Kanal mit „sonst“ anlegen.",
  condition_field_encrypted: "Eine Bedingung oder ein Filter prüft ein bei E2E verschlüsseltes Feld und greift deshalb nie (markiert mit „greift nicht“). Nur unverschlüsselt freigegebene Felder, Seite, Webseite und Land sind auswertbar.",
  files_bucket_missing: "Datei-Uploads sind eingeschaltet, aber der R2-Bucket (Binding FILES) fehlt – Dateien werden ignoriert.",
  ui_file_without_uploads: "Die Gestaltung zeigt ein Datei-Feld, aber Datei-Uploads sind aus – das Feld wird nicht angezeigt.",
  turnstile_site_key_missing: "Turnstile ist verlangt, aber TURNSTILE_SITE_KEY ist nicht gesetzt – die Formularseite kann keinen Bot-Schutz anzeigen. Eingebettete Formulare brauchen dann data-turnstile.",
};

const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" });

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : dateFmt.format(d);
}

const dayFmt = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

/** UTC-Tag "2026-12-20" → "20.12.2026" */
export function formatDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? day : dayFmt.format(d);
}

/** Fingerprint in Vierergruppen: AF31 81CE … */
export function groupFingerprint(fp: string): string {
  return fp.replace(/(.{4})/g, "$1 ").trim();
}

/** Zeilen oder Kommas → Liste */
export function splitList(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}
