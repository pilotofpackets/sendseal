/**
 * Kanal E-Mail über Cloudflare Email Routing (send_email).
 * Geht nur an Adressen, die in Email Routing bestätigt sind (docs/konzept.md 4.3).
 */
import type { Submission } from "@sendseal/shared";
import { buildMime } from "../mime.js";
import { E2E_NOTICE, OPEN_LABEL, attachmentLines, attachments, escapeHtml, footer, openUrl, plainText, renderFields, title } from "../render.js";
import type { ChannelAdapter } from "../types.js";
import { ConfigError } from "../types.js";
import { addressList, asObject } from "../validate.js";

export interface EmailConfig {
  /** Empfänger (bis v0.37 eine einzelne Adresse als Text – wird weiter gelesen) */
  to: string[];
  cc?: string[];
}

export const MAX_TO = 10;
export const MAX_CC = 10;

export const emailAdapter: ChannelAdapter<EmailConfig> = {
  type: "email",

  parseConfig(raw) {
    const obj = asObject(raw);
    const to = addressList(obj, "to", { max: MAX_TO, required: true });
    const cc = addressList(obj, "cc", { max: MAX_CC, required: false });
    return { to, ...(cc.length ? { cc } : {}) };
  },

  async send(sub, cfg, deps) {
    if (!deps.sendRawEmail || !deps.mailFrom) {
      throw new ConfigError("E-Mail-Versand nicht eingerichtet (MAILER/MAIL_FROM fehlt)");
    }
    // E2E (PGP): nur der verschlüsselte Block als Text – Thunderbird, Proton & Co. entschlüsseln ihn direkt
    const pgp = sub.envelope?.alg === "pgp";
    const raw = buildMime({
      from: { address: deps.mailFrom, name: `SendSeal · ${sub.formName}` },
      to: cfg.to,
      ...(cfg.cc ? { cc: cfg.cc } : {}),
      replyTo: sub.replyTo,
      subject: title(sub),
      // Anhang-Links stehen außerhalb des PGP-Blocks (die Dateien selbst sind einzeln PGP-verschlüsselt)
      text: pgp ? [sub.envelope!.ct, ...(sub.files?.length ? ["", ...attachmentLines(sub)] : [])].join("\n") + "\n" : plainText(sub),
      ...(pgp ? {} : { html: renderHtml(sub) }),
      messageIdLocal: sub.id,
    });
    // send_email stellt an genau einen Empfänger zu: dieselbe Nachricht (mit allen To/Cc im Kopf) an jeden einzeln
    const recipients = [...cfg.to, ...(cfg.cc ?? [])];
    let delivered = 0;
    let retryable = true;
    for (const rcpt of recipients) {
      try {
        await deps.sendRawEmail(deps.mailFrom, rcpt, raw);
        delivered++;
      } catch (err) {
        // z. B. Empfänger nicht bestätigt → Konfigurationsfehler, kein Retry
        const msg = err instanceof Error ? err.message : "";
        if (/destination|verified|not allowed/i.test(msg)) retryable = false;
      }
    }
    if (delivered === recipients.length) return { ok: true };
    // Teilweise zugestellt: nicht wiederholen, sonst bekämen die übrigen die Nachricht doppelt
    if (delivered > 0) return { ok: false, retryable: false, error: "email_partial" };
    return { ok: false, retryable, error: "email_send_failed" };
  },
};

export function renderHtml(sub: Submission): string {
  const body = sub.presentation?.body;
  const rows = (body !== undefined ? [] : renderFields(sub))
    .map(
      (f) =>
        `<tr><th style="text-align:left;vertical-align:top;padding:6px 12px 6px 0;white-space:nowrap">${escapeHtml(f.label)}</th>` +
        `<td style="padding:6px 0;white-space:pre-wrap">${escapeHtml(f.value)}</td></tr>`,
    )
    .join("");
  const notice = sub.envelope ? `<p><strong>🔒 ${escapeHtml(E2E_NOTICE)}</strong></p>` : "";
  const url = openUrl(sub);
  const button = url
    ? `<p style="margin:16px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#9f2a2a;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">🔓 ${escapeHtml(OPEN_LABEL)}</a></p>` +
      `<p style="color:#777;font-size:12px">Entschlüsselt wird nur in deinem Browser, mit deiner Schlüsseldatei und deinem Passwort.</p>`
    : "";
  const att = attachments(sub);
  const files = att
    ? `<h3 style="margin:20px 0 6px;font-size:15px">📎 ${escapeHtml(att.heading)}</h3><ul style="margin:0;padding-left:20px">` +
      att.items.map((i) => `<li>${i.url ? `<a href="${escapeHtml(i.url)}">${escapeHtml(i.label)}</a>` : escapeHtml(i.label)}</li>`).join("") +
      `</ul><p style="color:#777;font-size:12px;margin:4px 0 0">${escapeHtml(att.note)}</p>`
    : "";
  return `<!DOCTYPE html><html lang="de"><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#222">
<h2 style="margin:0 0 12px">${escapeHtml(title(sub))}</h2>${notice}${button}
${body !== undefined ? `<div style="white-space:pre-wrap">${escapeHtml(body)}</div>` : `<table style="border-collapse:collapse">${rows}</table>`}${files}
<p style="margin-top:24px;color:#777;font-size:12px">${escapeHtml(footer(sub))}</p>
</body></html>`;
}
