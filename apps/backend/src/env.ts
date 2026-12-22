import type { DeliveryJob } from "./dispatch/queue.js";

/**
 * Bindings und Secrets des Workers (siehe wrangler.toml).
 * Wird mit jeder Version um neue Bindings erweitert.
 */
export interface Env {
  /** "production" | "development" */
  ENVIRONMENT: string;
  /** öffentliche Basis-URL dieser Installation, z. B. https://f.sendseal.de */
  PUBLIC_BASE_URL?: string;
  /** Cloudflare Email Service (send_email-Binding) */
  MAILER?: SendEmail;
  /** Absenderadresse auf der Email-Routing-Domain, z. B. formular@sendseal.de */
  MAIL_FROM?: string;
  /** optional: Workers Analytics Engine für Zähler (ohne Inhalte) */
  ANALYTICS?: AnalyticsEngineDataset;
  /** optional: Queue für die Zustellung (Retries + Dead-Letter-Queue); ohne Queue direkt per waitUntil */
  DELIVERY_QUEUE?: Queue<DeliveryJob>;
  /** D1: Users, Forms, Kanäle, Schlüssel – nie Formular-Inhalte */
  DB: D1Database;
  /** KV: Cache für Form-Konfigurationen (FORM_CACHE_PREFIX + id) */
  FORMS_CACHE: KVNamespace;
  /** optional: TTL des KV-Caches in Sekunden (Standard 3600, mindestens 60) */
  FORM_CACHE_TTL?: string;
  /** optional: Rate Limit pro IP und Formular */
  RL_IP?: RateLimit;
  /** optional: Rate Limit pro Formular insgesamt */
  RL_FORM?: RateLimit;
  /** optional: R2-Bucket für Datei-Uploads (nur verschlüsselt, mit Ablauftag) */
  FILES?: R2Bucket;
  /** Static Assets (embed.js, Dashboard, /open/) – für Antworten mit eigenen Headern */
  ASSETS?: Fetcher;
  /** REST-API (/v1): Anfragen pro API-Schlüssel. */
  RL_API?: RateLimit;
  /** Admin-API: Team-Domain von Cloudflare Access, z. B. "meinteam.cloudflareaccess.com" */
  ACCESS_TEAM_DOMAIN?: string;
  /** Admin-API: Application Audience (AUD) Tag der Access-Anwendung */
  ACCESS_AUD?: string;
  /** optional: diese E-Mail wird beim ersten Login über Access automatisch Admin */
  BOOTSTRAP_ADMIN_EMAIL?: string;
  /** nur lokal (ENVIRONMENT=development): ersetzt den Access-Login */
  DEV_ADMIN_EMAIL?: string;
  /** optional: öffentlicher Turnstile-Site-Key – fertige Formulare und die gehostete Seite binden Turnstile damit selbst ein */
  TURNSTILE_SITE_KEY?: string;
  /** Secret (optional): Turnstile Secret Key, Pflicht sobald ein Formular Turnstile verlangt */
  TURNSTILE_SECRET?: string;
  /** optional: Benutzername des Bots (ohne @) – spart den getMe-Aufruf für Deep-Links */
  TELEGRAM_BOT_USERNAME?: string;
  /** Update-Hinweis (ab v0.45): "off", "owner/repo" (Standard: das SendSeal-Repository) oder https-URL zu { "latest": "x.y.z" } */
  UPDATE_CHECK?: string;
  /** Secret (optional): Token des eigenen Telegram-Bots (von @BotFather) */
  TELEGRAM_BOT_TOKEN?: string;
  /**
   * Impressum (/impressum, /imprint) – ab v0.47 als Worker-Secrets je Installation (pnpm cli imprint),
   * nicht in wrangler.toml. Name bzw. Firma; ohne diesen Wert gibt es keine Impressumsseite.
   */
  IMPRINT_NAME?: string;
  /** Impressum: Anschrift, Zeilen mit \n oder | getrennt */
  IMPRINT_ADDRESS?: string;
  /** Impressum: Land als ISO-Code (Standard DE) */
  IMPRINT_COUNTRY?: string;
  /** Impressum: E-Mail (IMPRINT_EMAIL_EN optional für die englische Seite), Telefon, Fax */
  IMPRINT_EMAIL?: string;
  IMPRINT_EMAIL_EN?: string;
  IMPRINT_PHONE?: string;
  IMPRINT_FAX?: string;
  /** "off": bewusst ohne Impressum (z. B. weil SendSeal keine eigenen Seiten zeigt); sonst verlangt der Deploy die Angaben */
  IMPRINT?: string;
  /** optional: Link zur Datenschutzerklärung (https://…), PRIVACY_URL_EN für Englisch */
  PRIVACY_URL?: string;
  PRIVACY_URL_EN?: string;
  /** Secret: verschlüsselt Kanal-Konfigurationen. 32 Byte base64url (pnpm cli secrets-key) oder ein zufälliges Passwort mit mindestens 32 Zeichen */
  /** Secret (optional): Deploy Hook von Workers Builds für automatische Updates (Installation ohne Rechner) */
  UPDATE_DEPLOY_HOOK?: string;
  /** "off": neue Versionen nicht automatisch installieren, nur per Knopf im Dashboard */
  AUTO_UPDATE?: string;
  SECRETS_KEY: string;
}

export type AppEnv = { Bindings: Env };
