/**
 * Darstellung einer Einsendung, unabhängig vom Kanal.
 * Alle Nutzereingaben gelten als unsicher und werden erst im jeweiligen Kanal escaped.
 */
import { formatBytes, formatDay, type Submission } from "@sendseal/shared";

export interface RenderedField {
  name: string;
  label: string;
  value: string;
}

/** "first_name" → "First name", "e-mail" → "E mail" */
export function humanize(name: string): string {
  const s = name.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : name;
}

export function renderFields(sub: Submission): RenderedField[] {
  if (sub.envelope) {
    return Object.entries(sub.envelope.plain ?? {}).map(([name, value]) => ({ name, label: humanize(name), value }));
  }
  return Object.entries(sub.fields).map(([name, value]) => ({
    name,
    label: humanize(name),
    value: Array.isArray(value) ? value.join(", ") : value,
  }));
}

export const SPAM_PREFIX = "[Spam?] ";

export function title(sub: Submission): string {
  // Von einem Filter markiert: immer sichtbar, auch mit eigener Vorlage oder Betreff
  const prefix = sub.meta.spam ? SPAM_PREFIX : "";
  if (sub.presentation?.title) return prefix + sub.presentation.title;
  if (sub.subject) return prefix + sub.subject;
  return prefix + (sub.envelope
    ? `🔒 Neue verschlüsselte Nachricht über „${sub.formName}"`
    : `Neue Nachricht über „${sub.formName}"`);
}

export const E2E_NOTICE =
  "Diese Nachricht ist Ende-zu-Ende-verschlüsselt. Der Inhalt ist nur mit deinem privaten Schlüssel lesbar.";

export const OPEN_LABEL = "Nachricht öffnen";
export const OPEN_TOO_LONG =
  "Zu lang für einen Link in diesem Kanal – die Nachricht ist im E-Mail-Kanal bzw. per Webhook mit Link „Nachricht öffnen“ enthalten.";

/** Link zur Entschlüsselungsseite (nur E2E-Web-Modus). */
export function openUrl(sub: Submission): string | null {
  return sub.envelope && sub.envelope.alg !== "pgp" && sub.openUrl ? sub.openUrl : null;
}

export interface AttachmentInfo {
  /** Überschrift, z. B. „Anhänge (2)“ */
  heading: string;
  /** einzelne Dateien; url = null, wenn sie nur über „Nachricht öffnen“ sinnvoll ist (Web-Modus) */
  items: { label: string; url: string | null }[];
  note: string;
}

/** Anhänge für die Darstellung – null, wenn es keine gibt. */
export function attachments(sub: Submission): AttachmentInfo | null {
  const files = sub.files ?? [];
  if (files.length === 0) return null;
  const until = formatDay(files[0]!.expiresOn);
  const heading = files.length === 1 ? "Anhang" : `Anhänge (${files.length})`;
  if (openUrl(sub)) {
    // Web-Modus: Schlüssel und Dateinamen stecken im verschlüsselten Text – Download nur über /open/
    const total = files.reduce((n, f) => n + f.size, 0);
    return {
      heading,
      items: [{ label: `${files.length} verschlüsselte Datei${files.length === 1 ? "" : "en"}, ${formatBytes(total)}`, url: null }],
      note: `Herunterladen über „${OPEN_LABEL}“ – abrufbar bis ${until}.`,
    };
  }
  const pgp = sub.envelope?.alg === "pgp";
  return {
    heading,
    items: files.map((f) => ({ label: `${f.name} (${formatBytes(f.size)})`, url: f.url })),
    note: pgp
      ? `Verschlüsselt – mit deinem PGP-Programm öffnen. Abrufbar bis ${until}, danach automatisch gelöscht.`
      : `Abrufbar bis ${until}, danach automatisch gelöscht.`,
  };
}

/** Anhänge als Textzeilen (Mail-Text, Webhook-freie Kanäle) */
export function attachmentLines(sub: Submission): string[] {
  const a = attachments(sub);
  if (!a) return [];
  return [`${a.heading}:`, ...a.items.map((i) => (i.url ? `- ${i.label}: ${i.url}` : `- ${i.label}`)), a.note];
}

export function footer(sub: Submission): string {
  const parts = [`Formular: ${sub.formName}`, `Zeit: ${sub.meta.receivedAt}`];
  if (sub.meta.origin || sub.meta.page) parts.push(`Seite: ${(sub.meta.origin ?? "") + (sub.meta.page ?? "")}`);
  if (sub.meta.spamScore !== undefined) parts.push(`Spam-Score: ${sub.meta.spamScore}`);
  parts.push(`ID: ${sub.id}`);
  return parts.join(" · ");
}

export function plainText(sub: Submission): string {
  const lines: string[] = [title(sub), ""];
  if (sub.envelope) lines.push(E2E_NOTICE, "");
  const url = openUrl(sub);
  if (url) lines.push(`${OPEN_LABEL}:`, url, "");
  if (sub.presentation?.body !== undefined) {
    lines.push(sub.presentation.body);
  } else {
    for (const f of renderFields(sub)) {
      lines.push(f.value.includes("\n") ? `${f.label}:\n${f.value}\n` : `${f.label}: ${f.value}`);
    }
  }
  const files = attachmentLines(sub);
  if (files.length) lines.push("", ...files);
  lines.push("", "—", footer(sub));
  return lines.join("\n");
}

export function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, Math.max(0, max - 1)) + "…";
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
