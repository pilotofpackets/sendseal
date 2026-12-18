import { registerAdapter } from "../registry.js";
import { emailAdapter } from "./email.js";
import { telegramAdapter } from "./telegram.js";
import { slackAdapter } from "./slack.js";
import { discordAdapter } from "./discord.js";
import { teamsAdapter } from "./teams.js";

export { emailAdapter, telegramAdapter, slackAdapter, discordAdapter, teamsAdapter };

/** Registriert alle eingebauten Kanal-Adapter. */
export function registerBuiltinAdapters(): void {
  registerAdapter(emailAdapter);
  registerAdapter(telegramAdapter);
  registerAdapter(slackAdapter);
  registerAdapter(discordAdapter);
  registerAdapter(teamsAdapter);
}
