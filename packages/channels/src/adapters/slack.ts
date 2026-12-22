/**
 * Kanal Slack über Incoming Webhooks.
 * https://api.slack.com/messaging/webhooks
 *
 * Escaping von &, < und > verhindert @channel/@here-Erwähnungen (<!channel>), Nutzer-Erwähnungen
 * (<@U…>) und versteckte Links (<url|text>) aus Nutzereingaben.
 */
import { composeChatMessage } from "../compose.js";
import { postJson } from "../http.js";
import { isBlockedHost } from "../ssrf.js";
import { ConfigError, type ChannelAdapter } from "../types.js";
import { asObject, requireHttpsUrl } from "../validate.js";

export interface SlackConfig {
  webhookUrl: string;
}

const escapeSlack = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const slackAdapter: ChannelAdapter<SlackConfig> = {
  type: "slack",

  parseConfig(raw) {
    const obj = asObject(raw);
    // auch Slack-kompatible Dienste (Mattermost, Rocket.Chat) über eigene Hosts möglich
    const webhookUrl = requireHttpsUrl(obj, "webhookUrl");
    if (isBlockedHost(new URL(webhookUrl).hostname)) throw new ConfigError('"webhookUrl" zeigt auf einen internen Host');
    return { webhookUrl };
  },

  async send(sub, cfg, deps) {
    const text = composeChatMessage(sub, {
      escape: escapeSlack,
      bold: (s) => `*${s}*`,
      italic: (s) => `_${s}_`,
      link: (url, text) => `<${url}|${text}>`,
      maxLength: 3900,
      maxValueLength: 1500,
    });
    return postJson(deps, cfg.webhookUrl, { text, mrkdwn: true, unfurl_links: false, unfurl_media: false });
  },
};
