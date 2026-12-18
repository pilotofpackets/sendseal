/**
 * Bindings und Secrets des Workers (siehe wrangler.toml).
 * Wird mit jeder Version um neue Bindings erweitert.
 */
export interface Env {
  /** "production" | "development" */
  ENVIRONMENT: string;
  /** D1: Users, Forms, Kanäle, Schlüssel – nie Formular-Inhalte */
  DB: D1Database;
  /** KV: Cache für Form-Konfigurationen (form:v1:<id>) */
  FORMS_CACHE: KVNamespace;
  /** optional: TTL des KV-Caches in Sekunden (Standard 3600, mindestens 60) */
  FORM_CACHE_TTL?: string;
  /** Secret: 32 Byte base64url, verschlüsselt Kanal-Konfigurationen (wrangler secret put SECRETS_KEY) */
  SECRETS_KEY: string;
}

export type AppEnv = { Bindings: Env };
