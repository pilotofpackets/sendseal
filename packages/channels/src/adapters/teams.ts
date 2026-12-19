/**
 * Kanal Microsoft Teams über einen Workflows-Webhook (Power Automate) mit Adaptive Card.
 * Die alten Office-365-Connector-Webhooks sind abgekündigt, daher direkt Workflows.
 * Vorlage in Teams: „Post to a channel when a webhook request is received".
 */
import type { Submission } from "@sendseal/shared";
import { postJson } from "../http.js";
import { E2E_NOTICE, OPEN_LABEL, attachments, footer, openUrl, renderFields, title, truncate } from "../render.js";
import type { ChannelAdapter } from "../types.js";
import { asObject, requireHttpsUrl } from "../validate.js";

export interface TeamsConfig {
  webhookUrl: string;
}

const TEAMS_HOSTS = /(\.logic\.azure\.com|\.powerplatform\.com|\.webhook\.office\.com)$/;
const MAX_FIELDS = 30;
const MAX_VALUE = 1000;
const SHORT_VALUE = 120;

/**
 * Adaptive-Card-Markdown lässt sich nicht zuverlässig escapen. Wir entschärfen daher
 * Link-Syntax ([text](url)) und Hervorhebungen, damit Nutzereingaben keine versteckten Links erzeugen.
 */
const defuse = (s: string) => s.replace(/\]\(/g, "]\u200B(").replace(/([*_~])/g, "\u200B$1");

type CardElement = Record<string, unknown>;

function buildCard(sub: Submission): CardElement {
  const body: CardElement[] = [
    { type: "TextBlock", text: defuse(title(sub)), weight: "Bolder", size: "Medium", wrap: true },
  ];
  if (sub.envelope) body.push({ type: "TextBlock", text: `🔒 ${E2E_NOTICE}`, wrap: true, isSubtle: true });

  const tplBody = sub.presentation?.body;
  if (tplBody !== undefined) body.push({ type: "TextBlock", text: defuse(truncate(tplBody, 20_000)), wrap: true });
  const fields = (tplBody !== undefined ? [] : renderFields(sub)).slice(0, MAX_FIELDS);
  const facts = fields.filter((f) => f.value.length <= SHORT_VALUE && !f.value.includes("\n"));
  const long = fields.filter((f) => !facts.includes(f));

  if (facts.length > 0) {
    body.push({ type: "FactSet", facts: facts.map((f) => ({ title: defuse(f.label), value: defuse(f.value) })) });
  }
  for (const f of long) {
    body.push(
      { type: "TextBlock", text: defuse(f.label), weight: "Bolder", wrap: true, spacing: "Medium" },
      { type: "TextBlock", text: defuse(truncate(f.value, MAX_VALUE)), wrap: true },
    );
  }
  const att = attachments(sub);
  if (att) {
    body.push({ type: "TextBlock", text: `📎 ${att.heading}`, weight: "Bolder", wrap: true, spacing: "Medium" });
    for (const i of att.items) {
      // URLs sind URL-sicher; nur der Name wird entschärft
      body.push({ type: "TextBlock", text: i.url ? `[${defuse(i.label).replace(/[[\]]/g, "")}](${i.url})` : defuse(i.label), wrap: true });
    }
    body.push({ type: "TextBlock", text: att.note, wrap: true, isSubtle: true, size: "Small" });
  }
  body.push({ type: "TextBlock", text: defuse(footer(sub)), isSubtle: true, size: "Small", wrap: true, spacing: "Large" });

  const url = openUrl(sub);
  return {
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    type: "AdaptiveCard",
    version: "1.4",
    body,
    ...(url ? { actions: [{ type: "Action.OpenUrl", title: `🔓 ${OPEN_LABEL}`, url }] } : {}),
  };
}

export const teamsAdapter: ChannelAdapter<TeamsConfig> = {
  type: "teams",

  parseConfig(raw) {
    const obj = asObject(raw);
    return { webhookUrl: requireHttpsUrl(obj, "webhookUrl", TEAMS_HOSTS) };
  },

  async send(sub, cfg, deps) {
    return postJson(deps, cfg.webhookUrl, {
      type: "message",
      attachments: [
        {
          contentType: "application/vnd.microsoft.card.adaptive",
          contentUrl: null,
          content: buildCard(sub),
        },
      ],
    });
  },
};
