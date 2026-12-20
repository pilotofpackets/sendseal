import { registerAdapter } from "../registry.js";
import { emailAdapter } from "./email.js";
import { telegramAdapter } from "./telegram.js";
import { slackAdapter } from "./slack.js";
import { discordAdapter } from "./discord.js";
import { teamsAdapter } from "./teams.js";
import { webhookAdapter } from "./webhook.js";
import { smtpAdapter } from "./smtp.js";
import { signalAdapter } from "./signal.js";
import { ntfyAdapter } from "./ntfy.js";

export { emailAdapter, telegramAdapter, slackAdapter, discordAdapter, teamsAdapter, webhookAdapter, smtpAdapter, signalAdapter, ntfyAdapter };

/** Registriert alle eingebauten Kanal-Adapter. */
export function registerBuiltinAdapters(): void {
  registerAdapter(emailAdapter);
  registerAdapter(telegramAdapter);
  registerAdapter(slackAdapter);
  registerAdapter(discordAdapter);
  registerAdapter(teamsAdapter);
  registerAdapter(webhookAdapter);
  registerAdapter(smtpAdapter);
  registerAdapter(signalAdapter);
  registerAdapter(ntfyAdapter);
}
