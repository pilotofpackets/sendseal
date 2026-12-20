/** Gemeinsame Typen für Backend, Kanäle und Tools. */
import type { FileSettings, SubmissionFile } from "./files.js";
import type { FormFilter } from "./filters.js";
import type { SpamSettings } from "./spam.js";
import type { UiSettings } from "./ui.js";

export const CHANNEL_TYPES = ["email", "telegram", "slack", "teams", "discord", "webhook", "smtp", "signal", "ntfy"] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];

export type E2eMode = "off" | "pgp" | "hpke";
export type KeyAlg = "pgp" | "hpke-x25519-aes256gcm";

export interface ChannelRef {
  id: string;
  type: ChannelType;
  label: string;
  /** bleibt bis zur Zustellung verschlüsselt (auch im Cache) */
  configEncrypted: string;
  verified: boolean;
}

export interface RouteConfig {
  id: string;
  position: number;
  template: string | null;
  /** JSON-Regel, ab Meilenstein 3 ausgewertet */
  condition: string | null;
  channel: ChannelRef;
  fallback: ChannelRef | null;
}

export interface FormKey {
  id: string;
  alg: KeyAlg;
  publicKey: string;
  fingerprint: string;
}

export interface FormConfig {
  id: string;
  userId: string;
  name: string;
  isActive: boolean;
  redirectUrl: string | null;
  /** leer = alle Origins erlaubt */
  allowedOrigins: string[];
  turnstileRequired: boolean;
  e2eMode: E2eMode;
  e2ePlainFields: string[];
  /** Datei-Uploads; null = aus */
  files: FileSettings | null;
  /** Gestaltung fertiger Formulare und gehostete Seite */
  ui: UiSettings;
  /** Filter vor den Routen (verwerfen / als Spam markieren), ab v0.31 */
  filters: FormFilter[];
  /** Spam-Score (markieren / verwerfen ab Schwellwert), ab v0.41 */
  spam: SpamSettings;
  routes: RouteConfig[];
  keys: FormKey[];
}

export type FieldValue = string | string[];

/** Eine Einsendung, so wie sie an die Kanäle geht. Wird nie gespeichert. */
export interface Submission {
  id: string;
  formId: string;
  formName: string;
  /** Felder ohne Steuerfelder (_subject, _next, ...) */
  fields: Record<string, FieldValue>;
  subject: string | null;
  replyTo: string | null;
  /** gesetzt bei E2E: der verschlüsselte Umschlag */
  envelope: Envelope | null;
  /** E2E-Web-Modus: Link zur Entschlüsselungsseite, Chiffretext im #-Teil */
  openUrl?: string | null;
  /** Datei-Anhänge (R2), in der Reihenfolge des Formulars */
  files?: SubmissionFile[];
  /** aus der Vorlage der Route (pro Kanal gesetzt, unescapter Text) */
  presentation?: Presentation;
  meta: {
    receivedAt: string;
    origin: string | null;
    /** Pfad der Seite mit dem Formular (embed.js sendet _page), ab v0.31 */
    page?: string | null;
    country: string | null;
    /** von einem Filter als Spam markiert, ab v0.31 */
    spam?: boolean;
    /** Punkte des Spam-Scores, wenn er gegriffen hat (ab v0.41) */
    spamScore?: number;
  };
}

/** Darstellung aus einer Vorlage: ersetzt Titel/Betreff bzw. die Feldliste */
export interface Presentation {
  title?: string;
  body?: string;
}

/** E2E-Umschlag (docs/konzept.md, Abschnitt 6.3) */
export interface Envelope {
  v: 1;
  alg: KeyAlg;
  kid: string;
  ct: string;
  plain?: Record<string, string>;
}

export interface DeliveryResult {
  ok: boolean;
  /** 429/5xx/Netzwerk → true; Konfigurationsfehler → false */
  retryable?: boolean;
  error?: string;
}

/**
 * KV-Schlüsselpräfix für gecachte Form-Konfigurationen (Backend und CLI).
 * Hochzählen, sobald sich FormConfig ändert: alte Einträge ohne neue Felder werden dann nicht mehr gelesen
 * und laufen über ihre TTL aus. v2: files (v0.29), ui (v0.30); v3: filters (v0.31); v4: ui.lang (v0.39); v5: spam (v0.41).
 */
export const FORM_CACHE_PREFIX = "form:v5:";
