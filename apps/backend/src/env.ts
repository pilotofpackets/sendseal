/**
 * Bindings und Secrets des Workers (siehe wrangler.toml).
 * Wird mit jeder Version um neue Bindings erweitert.
 */
export interface Env {
  /** "production" | "development" */
  ENVIRONMENT: string;
  /** D1: Users, Forms, Kanäle, Schlüssel – nie Formular-Inhalte */
  DB: D1Database;
  /** Secret: 32 Byte base64url, verschlüsselt Kanal-Konfigurationen (wrangler secret put SECRETS_KEY) */
  SECRETS_KEY: string;
}

export type AppEnv = { Bindings: Env };
