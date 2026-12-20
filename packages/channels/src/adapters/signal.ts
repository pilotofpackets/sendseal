/**
 * Kanal Signal über eine eigene signal-cli-rest-api (https://github.com/bbernhard/signal-cli-rest-api).
 *
 * Signal hat keine offizielle Bot-Schnittstelle. Die Brücke läuft auf einem eigenen Server (Docker) mit
 * einer eigenen Rufnummer, SendSeal ruft deren REST-API auf: POST <apiUrl>/v2/send.
 * Die Brücke sollte nur per HTTPS und mit Zugangsschutz erreichbar sein (z. B. Reverse-Proxy mit Token
 * oder Cloudflare Tunnel + Access Service Token) – sonst kann jeder über sie Nachrichten verschicken.
 */
import { composeChatMessage } from "../compose.js";
import { postJson } from "../http.js";
import { isBlockedHost } from "../ssrf.js";
import type { ChannelAdapter } from "../types.js";
import { ConfigError } from "../types.js";
import { asObject, optionalString, requireHttpsUrl, requireString } from "../validate.js";

export interface SignalConfig {
  apiUrl: string;
  number: string;
  recipients: string[];
  /** optional: Bearer-Token für den Reverse-Proxy vor der Brücke */
  token?: string;
  /** optional: Cloudflare Access Service Token (Client-ID und Secret) */
  accessClientId?: string;
  accessClientSecret?: string;
}

const PHONE = /^\+[1-9]\d{6,14}$/;
const GROUP = /^group\.[A-Za-z0-9+/=_-]{10,200}$/;
const MAX_RECIPIENTS = 10;

export function parseRecipients(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,;\s]+/) : [];
  const out = [...new Set(list.map((r) => String(r).trim()).filter(Boolean))];
  if (out.length === 0) throw new ConfigError('"recipients" fehlt');
  if (out.length > MAX_RECIPIENTS) throw new ConfigError(`höchstens ${MAX_RECIPIENTS} Empfänger`);
  for (const r of out) if (!PHONE.test(r) && !GROUP.test(r)) throw new ConfigError(`Empfänger „${r.slice(0, 40)}“: Rufnummer mit + oder group.<id>`);
  return out;
}

export const signalAdapter: ChannelAdapter<SignalConfig> = {
  type: "signal",

  parseConfig(raw) {
    const obj = asObject(raw);
    const apiUrl = requireHttpsUrl(obj, "apiUrl").replace(/\/+$/, "");
    if (isBlockedHost(new URL(apiUrl).hostname)) throw new ConfigError('"apiUrl" zeigt auf einen internen Host');
    const number = requireString(obj, "number", PHONE);
    const recipients = parseRecipients(obj.recipients);
    const token = optionalString(obj, "token");
    const accessClientId = optionalString(obj, "accessClientId");
    const accessClientSecret = optionalString(obj, "accessClientSecret");
    if (Boolean(accessClientId) !== Boolean(accessClientSecret)) throw new ConfigError("Access-Client-ID und -Secret gehören zusammen");
    for (const [k, v] of [["token", token], ["accessClientId", accessClientId], ["accessClientSecret", accessClientSecret]] as const) {
      if (v !== undefined && !/^[\x21-\x7e]{8,300}$/.test(v)) throw new ConfigError(`"${k}" hat ein ungültiges Format`);
    }
    return {
      apiUrl,
      number,
      recipients,
      ...(token ? { token } : {}),
      ...(accessClientId && accessClientSecret ? { accessClientId, accessClientSecret } : {}),
    };
  },

  async send(sub, cfg, deps) {
    const message = composeChatMessage(sub, {
      escape: (s) => s,
      bold: (s) => s,
      italic: (s) => s,
      link: (url, text) => `${text}: ${url}`,
      maxLength: 2000,
      maxValueLength: 800,
    });
    const headers: Record<string, string> = {};
    if (cfg.token) headers.authorization = `Bearer ${cfg.token}`;
    if (cfg.accessClientId && cfg.accessClientSecret) {
      headers["cf-access-client-id"] = cfg.accessClientId;
      headers["cf-access-client-secret"] = cfg.accessClientSecret;
    }
    return postJson(deps, `${cfg.apiUrl}/v2/send`, { message, number: cfg.number, recipients: cfg.recipients }, headers);
  },
};
