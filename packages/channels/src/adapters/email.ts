/**
 * Kanal E-Mail über den Cloudflare Email Service (send_email-Binding).
 * Die Absender-Domain ist in Email Sending eingerichtet (oder hat, wie früher nötig, Email Routing). Im Free-Plan
 * geht Mail nur an Adressen, die in Cloudflare als Destination Address bestätigt sind (docs/konzept.md 4.3).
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
    let error = "email_send_failed";
    for (const rcpt of recipients) {
      try {
        await deps.sendRawEmail(deps.mailFrom, rcpt, raw);
        delivered++;
      } catch (err) {
        const f = sendFailure(err);
        if (!f.retryable) retryable = false;
        if (f.error !== "email_send_failed") error = f.error;
      }
    }
    if (delivered === recipients.length) return { ok: true };
    // Teilweise zugestellt: nicht wiederholen, sonst bekämen die übrigen die Nachricht doppelt
    if (delivered > 0) return { ok: false, retryable: false, error: "email_partial" };
    return { ok: false, retryable, error };
  },
};

/** Fehler von send_email einordnen: Einrichtungsfehler nicht wiederholen, der Rest kann vorübergehend sein */
export function sendFailure(err: unknown): { retryable: boolean; error: string } {
  const msg = err instanceof Error ? err.message : "";
  const raw = (err as { code?: unknown } | null)?.code;
  const code = typeof raw === "string" ? raw : (/\bE_[A-Z_]+\b/.exec(msg)?.[0] ?? "");
  if (/^E_SENDER_/.test(code)) return { retryable: false, error: "email_sender_domain" };
  if (/^E_RECIPIENT_(NOT_ALLOWED|PLAN_RESTRICTED)$/.test(code)) return { retryable: false, error: "email_recipient_unverified" };
  if (code === "E_RECIPIENT_SUPPRESSED") return { retryable: false, error: "email_recipient_suppressed" };
  if (/^E_(VALIDATION|FIELD|HEADER|CONTENT_TOO_LARGE|ACCOUNT_SUSPENDED)/.test(code)) return { retryable: false, error: "email_send_failed" };
  if (code) return { retryable: true, error: "email_send_failed" };
  // ältere Meldungen ohne Code, z. B. Empfänger nicht bestätigt
  return { retryable: !/destination|verified|not allowed/i.test(msg), error: "email_send_failed" };
}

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
