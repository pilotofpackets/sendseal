/**
 * Kanal Webhook (generisch): POST JSON an eine eigene URL, signiert mit HMAC-SHA256.
 *
 * Header:
 *   X-SendSeal-Event:     submission
 *   X-SendSeal-Timestamp: Unix-Zeit in Sekunden
 *   X-SendSeal-Signature: sha256=<hex(HMAC_SHA256(secret, `${timestamp}.${body}`))>
 *
 * Empfänger prüfen die Signatur und verwerfen alte Zeitstempel (z. B. > 5 Minuten).
 * Funktioniert auch mit n8n, Zapier, Make usw.
 */
import { hmacSha256Hex, VERSION } from "@sendseal/shared";
import { resultFromError, resultFromResponse } from "../http.js";
import { isBlockedHost } from "../ssrf.js";
import type { ChannelAdapter } from "../types.js";
import { ConfigError } from "../types.js";
import { asObject, requireHttpsUrl, requireString } from "../validate.js";

export interface WebhookConfig {
  url: string;
  secret: string;
}

export const webhookAdapter: ChannelAdapter<WebhookConfig> = {
  type: "webhook",

  parseConfig(raw) {
    const obj = asObject(raw);
    const url = requireHttpsUrl(obj, "url");
    if (isBlockedHost(new URL(url).hostname)) throw new ConfigError('"url" zeigt auf einen internen Host');
    const secret = requireString(obj, "secret");
    if (secret.length < 16) throw new ConfigError('"secret" muss mindestens 16 Zeichen lang sein');
    return { url, secret };
  },

  async send(sub, cfg, deps) {
    const body = JSON.stringify({
      event: "submission",
      version: 1,
      submission: {
        id: sub.id,
        formId: sub.formId,
        formName: sub.formName,
        subject: sub.subject,
        replyTo: sub.replyTo,
        fields: sub.envelope ? {} : sub.fields,
        envelope: sub.envelope,
        openUrl: sub.openUrl ?? null,
        files: sub.files ?? [],
        meta: sub.meta,
      },
    });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = await hmacSha256Hex(cfg.secret, `${timestamp}.${body}`);
    try {
      const res = await deps.fetch(cfg.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": `SendSeal/${VERSION}`,
          "x-sendseal-event": "submission",
          "x-sendseal-timestamp": timestamp,
          "x-sendseal-signature": `sha256=${signature}`,
        },
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(deps.timeoutMs),
      });
      return resultFromResponse(res);
    } catch (err) {
      return resultFromError(err);
    }
  },
};
