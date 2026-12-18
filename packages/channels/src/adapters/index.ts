import { registerAdapter } from "../registry.js";
import { emailAdapter } from "./email.js";

export { emailAdapter };

/** Registriert alle eingebauten Kanal-Adapter. */
export function registerBuiltinAdapters(): void {
  registerAdapter(emailAdapter);
}
