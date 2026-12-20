/**
 * Kanal ntfy: Push-Benachrichtigung aufs Handy über ntfy.sh oder einen eigenen ntfy-Server.
 * https://docs.ntfy.sh/publish/#publish-as-json
 *
 * Veröffentlicht als JSON an die Server-Wurzel (Thema im Body). Optional mit Access-Token für
 * geschützte Themen. Bei ntfy.sh ist ein Thema ohne Token öffentlich lesbar, wer den Namen kennt –
 * deshalb einen langen, zufälligen Themennamen oder ein Token verwenden.
 */
import { composeChatMessage } from "../compose.js";
import { postJson } from "../http.js";
import { openUrl, title } from "../render.js";
import { isBlockedHost } from "../ssrf.js";
import type { ChannelAdapter } from "../types.js";
import { ConfigError } from "../types.js";
import { asObject, optionalString, requireString } from "../validate.js";

export interface NtfyConfig {
  server: string;
  topic: string;
  token?: string;
  priority: number;
}

const DEFAULT_SERVER = "https://ntfy.sh";
const TOPIC = /^[A-Za-z0-9_-]{1,64}$/;

/** Markdown von ntfy: nur die Zeichen entschärfen, die Formatierung auslösen. */
const escapeMd = (s: string) => s.replace(/([\\*_`[\]#>~|])/g, "\\$1");

export const ntfyAdapter: ChannelAdapter<NtfyConfig> = {
  type: "ntfy",

  parseConfig(raw) {
    const obj = asObject(raw);
    const serverRaw = optionalString(obj, "server") ?? DEFAULT_SERVER;
    let server: URL;
    try {
      server = new URL(serverRaw);
    } catch {
      throw new ConfigError('"server" ist keine gültige URL');
    }
    if (server.protocol !== "https:") throw new ConfigError('"server" muss mit https:// beginnen');
    if (isBlockedHost(server.hostname)) throw new ConfigError('"server" zeigt auf einen internen Host');
    if (server.search || server.hash) throw new ConfigError('"server" darf keine Parameter enthalten');
    const topic = requireString(obj, "topic", TOPIC);
    const token = optionalString(obj, "token");
    if (token !== undefined && !/^[\x21-\x7e]{8,200}$/.test(token)) throw new ConfigError('"token" hat ein ungültiges Format');
    const p = obj.priority === undefined || obj.priority === "" ? 3 : Number(obj.priority);
    if (!Number.isInteger(p) || p < 1 || p > 5) throw new ConfigError('"priority" muss 1 bis 5 sein');
    return { server: server.toString().replace(/\/+$/, ""), topic, ...(token ? { token } : {}), priority: p };
  },

  async send(sub, cfg, deps) {
    const message = composeChatMessage(sub, {
      escape: escapeMd,
      bold: (s) => `**${s}**`,
      italic: (s) => `_${s}_`,
      link: (url, text) => `[${text}](${url})`,
      // ntfy kürzt Nachrichten über 4096 Byte zu einem Anhang – darunter bleiben (Umlaute: 2 Byte)
      maxLength: 1900,
      maxValueLength: 600,
    });
    const click = openUrl(sub);
    return postJson(
      deps,
      `${cfg.server}/`,
      {
        topic: cfg.topic,
        title: title(sub).slice(0, 200),
        message,
        markdown: true,
        priority: cfg.priority,
        tags: [sub.envelope ? "lock" : "envelope_with_arrow"],
        ...(click ? { click } : {}),
      },
      cfg.token ? { authorization: `Bearer ${cfg.token}` } : {},
    );
  },
};
