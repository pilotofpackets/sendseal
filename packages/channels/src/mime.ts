/**
 * Minimaler MIME-Builder für den Cloudflare Email Service (send_email erwartet rohe MIME-Daten).
 * Keine Abhängigkeiten; UTF-8 durchgehend, Bodies base64-kodiert.
 */
import { randomId, utf8 } from "@sendseal/shared";

export interface MimeMail {
  from: { address: string; name?: string };
  to: string | string[];
  cc?: string[];
  replyTo?: string | null;
  subject: string;
  text: string;
  html?: string;
  messageIdLocal: string;
  date?: Date;
}

export function buildMime(mail: MimeMail): string {
  const domain = mail.from.address.split("@")[1] ?? "localhost";
  const headers: string[] = [
    `From: ${formatAddress(mail.from.address, mail.from.name)}`,
    `To: ${addressHeader(mail.to)}`,
  ];
  if (mail.cc?.length) headers.push(`Cc: ${addressHeader(mail.cc)}`);
  if (mail.replyTo) headers.push(`Reply-To: <${header(mail.replyTo)}>`);
  headers.push(
    `Subject: ${encodeWord(header(mail.subject))}`,
    `Date: ${(mail.date ?? new Date()).toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${header(mail.messageIdLocal)}@${domain}>`,
    "MIME-Version: 1.0",
    "Auto-Submitted: auto-generated",
    "X-Mailer: SendSeal",
  );

  if (!mail.html) {
    headers.push(...partHeaders("text/plain"));
    return headers.join("\r\n") + "\r\n\r\n" + base64Lines(mail.text) + "\r\n";
  }

  const boundary = `sendseal-${randomId(24)}`;
  headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
  const parts = [
    `--${boundary}`,
    ...partHeaders("text/plain"),
    "",
    base64Lines(mail.text),
    `--${boundary}`,
    ...partHeaders("text/html"),
    "",
    base64Lines(mail.html),
    `--${boundary}--`,
    "",
  ];
  return headers.join("\r\n") + "\r\n\r\n" + parts.join("\r\n");
}

function addressHeader(list: string | string[]): string {
  return (Array.isArray(list) ? list : [list]).map((a) => `<${header(a)}>`).join(", ");
}

function partHeaders(type: string): string[] {
  return [`Content-Type: ${type}; charset=UTF-8`, "Content-Transfer-Encoding: base64"];
}

/** Entfernt CR/LF und Steuerzeichen aus Header-Werten (Header-Injection). */
function header(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
}

function formatAddress(address: string, name?: string): string {
  const addr = `<${header(address)}>`;
  return name ? `${encodeWord(header(name))} ${addr}` : addr;
}

/** RFC 2047: Nicht-ASCII als =?UTF-8?B?...?=, in Stücken ≤ 45 Byte. */
export function encodeWord(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value) && !/[=?"]/.test(value)) return value;
  const words: string[] = [];
  let chunk = "";
  for (const ch of value) {
    if (utf8.encode(chunk + ch).length > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${toBase64(utf8.encode(w))}?=`).join("\r\n ");
}

function base64Lines(text: string): string {
  const b64 = toBase64(utf8.encode(text.replace(/\r?\n/g, "\r\n")));
  return b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
