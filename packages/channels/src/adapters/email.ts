/**
 * Kanal E-Mail über Cloudflare Email Routing (send_email).
 * Geht nur an Adressen, die in Email Routing bestätigt sind (docs/konzept.md 4.3).
 */
import type { Submission } from "@sendseal/shared";
import { buildMime } from "../mime.js";
import { E2E_NOTICE, OPEN_LABEL, escapeHtml, footer, openUrl, plainText, renderFields, title } from "../render.js";
import type { ChannelAdapter } from "../types.js";
import { ConfigError } from "../types.js";
import { asObject, requireString } from "../validate.js";

export interface EmailConfig {
  to: string;
}

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;

export const emailAdapter: ChannelAdapter<EmailConfig> = {
  type: "email",

  parseConfig(raw) {
    const obj = asObject(raw);
    return { to: requireString(obj, "to", EMAIL) };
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
      replyTo: sub.replyTo,
      subject: title(sub),
      text: pgp ? sub.envelope!.ct + "\n" : plainText(sub),
      ...(pgp ? {} : { html: renderHtml(sub) }),
      messageIdLocal: sub.id,
    });
    try {
      await deps.sendRawEmail(deps.mailFrom, cfg.to, raw);
      return { ok: true };
    } catch (err) {
      // z. B. Empfänger nicht bestätigt → Konfigurationsfehler, kein Retry
      const msg = err instanceof Error ? err.message : "";
      return { ok: false, retryable: !/destination|verified|not allowed/i.test(msg), error: "email_send_failed" };
    }
  },
};

function renderHtml(sub: Submission): string {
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
  return `<!DOCTYPE html><html lang="de"><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#222">
<h2 style="margin:0 0 12px">${escapeHtml(title(sub))}</h2>${notice}${button}
${body !== undefined ? `<div style="white-space:pre-wrap">${escapeHtml(body)}</div>` : `<table style="border-collapse:collapse">${rows}</table>`}
<p style="margin-top:24px;color:#777;font-size:12px">${escapeHtml(footer(sub))}</p>
</body></html>`;
}
