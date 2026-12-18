import { registerAdapter } from "../registry.js";
import { emailAdapter } from "./email.js";
import { telegramAdapter } from "./telegram.js";

export { emailAdapter, telegramAdapter };

/** Registriert alle eingebauten Kanal-Adapter. */
export function registerBuiltinAdapters(): void {
  registerAdapter(emailAdapter);
  registerAdapter(telegramAdapter);
}
