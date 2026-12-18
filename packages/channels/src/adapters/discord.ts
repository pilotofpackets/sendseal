/**
 * Kanal Discord über Webhooks.
 * https://discord.com/developers/docs/resources/webhook#execute-webhook
 *
 * allowed_mentions: { parse: [] } verhindert @everyone/@here und Rollen-/Nutzer-Pings aus Nutzereingaben.
 */
import { composeChatMessage } from "../compose.js";
import { postJson } from "../http.js";
import type { ChannelAdapter } from "../types.js";
import { asObject, requireHttpsUrl } from "../validate.js";
import { ConfigError } from "../types.js";

export interface DiscordConfig {
  webhookUrl: string;
}

const DISCORD_HOSTS = /^(discord\.com|discordapp\.com|canary\.discord\.com|ptb\.discord\.com)$/;

/** Markdown-Sonderzeichen mit Backslash entschärfen. */
const escapeDiscord = (s: string) => s.replace(/([\\*_~`|>#\-[\]()])/g, "\\$1");

export const discordAdapter: ChannelAdapter<DiscordConfig> = {
  type: "discord",

  parseConfig(raw) {
    const obj = asObject(raw);
    const webhookUrl = requireHttpsUrl(obj, "webhookUrl", DISCORD_HOSTS);
    if (!new URL(webhookUrl).pathname.startsWith("/api/webhooks/")) {
      throw new ConfigError('"webhookUrl" ist keine Discord-Webhook-URL');
    }
    return { webhookUrl };
  },

  async send(sub, cfg, deps) {
    const description = composeChatMessage(sub, {
      escape: escapeDiscord,
      bold: (s) => `**${s}**`,
      italic: (s) => `*${s}*`,
      link: (url, text) => `[${text}](${url})`,
      maxLength: 4000,
      maxValueLength: 1000,
    });
    return postJson(deps, cfg.webhookUrl, {
      username: "SendSeal",
      allowed_mentions: { parse: [] },
      embeds: [{ description, color: 0x5b5bd6, timestamp: sub.meta.receivedAt }],
    });
  },
};
