/**
 * Kanal „E-Mail (SMTP)“: Versand über einen eigenen Mailserver statt über Cloudflare Email Routing.
 * Optional und nicht Standard (docs/konzept.md). Vorteil: beliebige Empfänger ohne Bestätigung in Email Routing,
 * eigener Absender. Zugangsdaten liegen wie alle Kanal-Konfigurationen verschlüsselt in D1.
 *
 * Nur verschlüsselte Verbindungen (TLS auf 465 oder STARTTLS auf 587); „none“ nur lokal zum Testen.
 */
import { buildMime } from "../mime.js";
import { attachmentLines, plainText, title } from "../render.js";
import { sendSmtp, SmtpError, type SmtpSecurity } from "../smtp.js";
import { isBlockedHost } from "../ssrf.js";
import type { ChannelAdapter } from "../types.js";
import { ConfigError } from "../types.js";
import { addressList, asObject, optionalString, requireString } from "../validate.js";
import { MAX_CC, MAX_TO, renderHtml } from "./email.js";

export interface SmtpConfig {
  host: string;
  port: number;
  security: SmtpSecurity;
  username?: string;
  password?: string;
  from: string;
  to: string[];
  cc?: string[];
}

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;
const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const LOCAL = new Set(["localhost", "127.0.0.1"]);

export const smtpAdapter: ChannelAdapter<SmtpConfig> = {
  type: "smtp",

  parseConfig(raw) {
    const obj = asObject(raw);
    const host = requireString(obj, "host").toLowerCase();
    if (!HOST.test(host)) throw new ConfigError('"host" ist kein gültiger Hostname');
    const security = (obj.security ?? "starttls") as SmtpSecurity;
    if (!["tls", "starttls", "none"].includes(security)) throw new ConfigError('"security" muss "tls" oder "starttls" sein');
    // Unverschlüsselt nur gegen einen lokalen Test-Server; interne Hosts sonst nie (SSRF)
    if (security === "none" ? !LOCAL.has(host) : isBlockedHost(host)) {
      throw new ConfigError(security === "none" ? 'Ohne Verschlüsselung nur für "localhost" (Test)' : '"host" zeigt auf einen internen Host');
    }
    const port = obj.port === undefined || obj.port === "" ? (security === "tls" ? 465 : 587) : Number(obj.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ConfigError('"port" ist ungültig');
    if (port === 25) throw new ConfigError("Port 25 ist bei Cloudflare gesperrt – 465 (TLS) oder 587 (STARTTLS) verwenden");
    const username = optionalString(obj, "username");
    const password = optionalString(obj, "password");
    if (username && !password) throw new ConfigError('"password" fehlt');
    if (username && security === "none") throw new ConfigError("Anmeldung nur über eine verschlüsselte Verbindung");
    return {
      host,
      port,
      security,
      ...(username ? { username, password } : {}),
      from: requireString(obj, "from", EMAIL),
      to: addressList(obj, "to", { max: MAX_TO, required: true }),
      ...(() => {
        const cc = addressList(obj, "cc", { max: MAX_CC, required: false });
        return cc.length ? { cc } : {};
      })(),
    };
  },

  async send(sub, cfg, deps) {
    if (!deps.smtpConnect) throw new ConfigError("SMTP ist in dieser Umgebung nicht verfügbar");
    if (cfg.security === "none" && !deps.allowInsecureSmtp) {
      return { ok: false, retryable: false, error: "smtp_insecure" };
    }
    const pgp = sub.envelope?.alg === "pgp";
    const raw = buildMime({
      from: { address: cfg.from, name: `SendSeal · ${sub.formName}` },
      to: cfg.to,
      ...(cfg.cc ? { cc: cfg.cc } : {}),
      replyTo: sub.replyTo,
      subject: title(sub),
      text: pgp ? [sub.envelope!.ct, ...(sub.files?.length ? ["", ...attachmentLines(sub)] : [])].join("\n") + "\n" : plainText(sub),
      ...(pgp ? {} : { html: renderHtml(sub) }),
      messageIdLocal: sub.id,
    });
    try {
      await sendSmtp(
        deps.smtpConnect,
        { ...cfg, to: [...cfg.to, ...(cfg.cc ?? [])], helo: cfg.from.split("@")[1] ?? "localhost", data: raw },
        deps.timeoutMs,
      );
      return { ok: true };
    } catch (err) {
      if (err instanceof SmtpError) return { ok: false, retryable: !err.permanent, error: err.code };
      return { ok: false, retryable: true, error: "network_error" };
    }
  },
};
