/**
 * Baut eine Chat-Nachricht aus Zeilen, ohne ein Zeichenlimit zu überschreiten.
 * Werte werden vor dem Escapen gekürzt, damit keine Escape-Sequenzen zerschnitten werden.
 */
import type { Submission } from "@sendseal/shared";
import { E2E_NOTICE, footer, renderFields, title, truncate } from "./render.js";

export interface ChatFormat {
  escape: (s: string) => string;
  bold: (escaped: string) => string;
  italic: (escaped: string) => string;
  maxLength: number;
  maxValueLength: number;
}

export function composeChatMessage(sub: Submission, fmt: ChatFormat): string {
  const head = fmt.bold(fmt.escape(title(sub)));
  const foot = fmt.italic(fmt.escape(footer(sub)));
  const notice = sub.envelope ? `🔒 ${fmt.escape(E2E_NOTICE)}` : "";
  const cutNotice = fmt.italic(fmt.escape("… gekürzt, vollständige Nachricht per E-Mail"));

  const budget = fmt.maxLength - head.length - foot.length - cutNotice.length - notice.length - 16;
  const lines: string[] = [];
  let used = 0;
  let cut = false;
  for (const f of renderFields(sub)) {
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

  return [head, notice, lines.join("\n"), cut ? cutNotice : "", foot].filter(Boolean).join("\n\n");
}
