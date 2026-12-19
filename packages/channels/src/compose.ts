/**
 * Baut eine Chat-Nachricht aus Zeilen, ohne ein Zeichenlimit zu überschreiten.
 * Werte werden vor dem Escapen gekürzt, damit keine Escape-Sequenzen zerschnitten werden.
 */
import type { Submission } from "@sendseal/shared";
import { E2E_NOTICE, OPEN_LABEL, OPEN_TOO_LONG, attachments, footer, openUrl, renderFields, title, truncate } from "./render.js";

export interface ChatFormat {
  escape: (s: string) => string;
  bold: (escaped: string) => string;
  italic: (escaped: string) => string;
  /** Link mit bereits escaptem Text; die URL besteht nur aus URL-sicheren Zeichen */
  link: (url: string, escapedText: string) => string;
  maxLength: number;
  maxValueLength: number;
}

export function composeChatMessage(sub: Submission, fmt: ChatFormat): string {
  const head = fmt.bold(fmt.escape(title(sub)));
  const foot = fmt.italic(fmt.escape(footer(sub)));
  const notice = sub.envelope ? `🔒 ${fmt.escape(E2E_NOTICE)}` : "";
  const cutNotice = fmt.italic(fmt.escape("… gekürzt, vollständige Nachricht per E-Mail"));

  // Web-Modus: Link „Nachricht öffnen“ – passt er nicht ins Limit, lieber ein Hinweis als ein abgeschnittener Link
  const url = openUrl(sub);
  let open = "";
  if (url) {
    const room = fmt.maxLength - head.length - foot.length - notice.length - cutNotice.length - 32;
    const link = `🔓 ${fmt.bold(fmt.link(url, fmt.escape(OPEN_LABEL)))}`;
    open = link.length <= room ? link : fmt.italic(fmt.escape(OPEN_TOO_LONG));
  }

  // Anhänge: Links haben Vorrang vor langen Feldwerten; passt die Liste nicht, nur eine Zusammenfassung
  let files = "";
  const att = attachments(sub);
  if (att) {
    const full = [
      fmt.bold(fmt.escape(`📎 ${att.heading}`)),
      ...att.items.map((i) => (i.url ? `• ${fmt.link(i.url, fmt.escape(i.label))}` : `• ${fmt.escape(i.label)}`)),
      fmt.italic(fmt.escape(att.note)),
    ].join("\n");
    const room = fmt.maxLength - head.length - foot.length - notice.length - open.length - cutNotice.length - 64;
    files = full.length <= room ? full : fmt.italic(fmt.escape(`📎 ${att.heading} – Links in der E-Mail bzw. im Webhook.`));
  }

  const budget = fmt.maxLength - head.length - foot.length - cutNotice.length - notice.length - open.length - files.length - 16;
  const lines: string[] = [];
  let used = 0;
  let cut = false;
  // Vorlage: freier Text statt Feldliste (vor dem Escapen kürzen, damit keine Escape-Sequenz zerschnitten wird)
  const body = sub.presentation?.body;
  if (body !== undefined) {
    let text = body;
    while (text.length > 0 && fmt.escape(text).length > budget) {
      text = text.slice(0, Math.floor(text.length * 0.9));
      cut = true;
    }
    if (text) lines.push(fmt.escape(text));
  }
  for (const f of body !== undefined ? [] : renderFields(sub)) {
    const value = truncate(f.value, fmt.maxValueLength);
    const line = value.includes("\n")
      ? `${fmt.bold(fmt.escape(f.label + ":"))}\n${fmt.escape(value)}`
      : `${fmt.bold(fmt.escape(f.label + ":"))} ${fmt.escape(value)}`;
    if (used + line.length + 1 > budget) {
      cut = true;
      break;
    }
    lines.push(line);
    used += line.length + 1;
  }

  return [head, notice, open, lines.join("\n"), cut ? cutNotice : "", files, foot].filter(Boolean).join("\n\n");
}
