/**
 * Bindings und Secrets des Workers (siehe wrangler.toml).
 * Wird mit jeder Version um neue Bindings erweitert.
 */
export interface Env {
  /** "production" | "development" */
  ENVIRONMENT: string;
}

export type AppEnv = { Bindings: Env };
