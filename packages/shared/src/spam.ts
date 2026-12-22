/**
 * Spam-Score: einfache, nachvollziehbare Punkte für typische Merkmale von Formular-Spam.
 *
 * Läuft auf dem Server nach den Filtern, nur auf dem, was der Server sieht: bei E2E also nur die unverschlüsselt
 * erlaubten Felder und die Antwortadresse. Ab dem eingestellten Schwellwert wird die Nachricht je nach Einstellung
 * als Spam markiert („[Spam?]“ im Betreff) oder still verworfen.
 *
 * Keine externen Dienste, keine gespeicherten Daten – nur Regeln über den Text dieser einen Nachricht.
 */
import type { Submission } from "./types.js";

export const SPAM_MODES = ["off", "mark", "drop"] as const;
export type SpamMode = (typeof SPAM_MODES)[number];

export interface SpamSettings {
  mode: SpamMode;
  /** ab dieser Punktzahl gilt eine Nachricht als Spam (1–20) */
  threshold: number;
}

export const DEFAULT_SPAM: SpamSettings = { mode: "off", threshold: 5 };
export const SPAM_THRESHOLD = { min: 1, max: 20 } as const;

export class SpamSettingsError extends Error {}

export function parseSpamSettings(input: unknown): SpamSettings {
  if (input === null || input === undefined) return { ...DEFAULT_SPAM };
  if (typeof input !== "object" || Array.isArray(input)) throw new SpamSettingsError("spam muss ein Objekt sein.");
  const o = input as Record<string, unknown>;
  const mode = o.mode ?? DEFAULT_SPAM.mode;
  if (typeof mode !== "string" || !(SPAM_MODES as readonly string[]).includes(mode)) {
    throw new SpamSettingsError(`spam.mode: erlaubt sind ${SPAM_MODES.join(", ")}.`);
  }
  const threshold = o.threshold ?? DEFAULT_SPAM.threshold;
  if (typeof threshold !== "number" || !Number.isInteger(threshold) || threshold < SPAM_THRESHOLD.min || threshold > SPAM_THRESHOLD.max) {
    throw new SpamSettingsError(`spam.threshold: ganze Zahl von ${SPAM_THRESHOLD.min} bis ${SPAM_THRESHOLD.max}.`);
  }
  return { mode: mode as SpamMode, threshold };
}

/** Aus der Datenbank lesen; Kaputtes oder Fehlendes → Standard (aus) */
export function readSpamSettings(json: string | null | undefined): SpamSettings {
  if (!json) return { ...DEFAULT_SPAM };
  try {
    return parseSpamSettings(JSON.parse(json));
  } catch {
    return { ...DEFAULT_SPAM };
  }
}

export type SpamReasonCode = "links" | "link_markup" | "only_link" | "keywords" | "disposable_email" | "shouting" | "link_in_name";

export interface SpamReason {
  code: SpamReasonCode;
  points: number;
  /** z. B. Anzahl der Links oder gefundene Wörter */
  detail?: string;
}

export interface SpamResult {
  score: number;
  reasons: SpamReason[];
}

export const SPAM_REASON_TEXT: Record<SpamReasonCode, string> = {
  links: "Links im Text",
  link_markup: "Link-Markup (BBCode/HTML)",
  only_link: "fast nur ein Link",
  keywords: "typische Spam-Wörter",
  disposable_email: "Wegwerf-E-Mail-Adresse",
  shouting: "fast alles in Großbuchstaben",
  link_in_name: "Link im Namensfeld",
};

/** Bekannte Wegwerf-Adressen (Auswahl, Subdomains zählen mit) */
export const DISPOSABLE_DOMAINS: readonly string[] = [
  "10minutemail.com", "burnermail.io", "discard.email", "dispostable.com", "emailfake.com", "emailondeck.com",
  "fakeinbox.com", "getnada.com", "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "inboxkitten.com",
  "mailcatch.com", "maildrop.cc", "mailinator.com", "mailnesia.com", "mintemail.com", "moakt.com", "mohmal.com",
  "mytemp.email", "sharklasers.com", "spamgourmet.com", "temp-mail.org", "tempail.com", "tempmail.com",
  "tempmail.dev", "tempr.email", "throwawaymail.com", "tmpmail.org", "trashmail.com", "trashmail.de", "yopmail.com",
  "yopmail.fr", "wegwerfemail.de", "einrot.com", "spam4.me",
];

/** Wörter und Wendungen, die in echten Kontaktanfragen fast nie vorkommen (als ganze Wörter) */
const KEYWORDS: readonly string[] = [
  "viagra", "cialis", "casino", "porn", "escort", "sex dating", "bitcoin", "crypto", "forex", "backlinks",
  "seo services", "rank your website", "first page of google", "guest post", "make money", "work from home",
  "free money", "investment opportunity", "payday loan", "click here", "unsubscribe", "dear sir/madam",
];

const URL_RE = /\bhttps?:\/\/[^\s<>"']+|\bwww\.[a-z0-9-]+\.[a-z]{2,}[^\s<>"']*/gi;
const URL_TEST = new RegExp(URL_RE.source, "i");
const MARKUP_RE = /\[url[=\]]|\[link[=\]]|<a\s+href\s*=/i;
// Längen begrenzt (RFC 5321): sonst wächst die Laufzeit bei langen Texten ohne @ quadratisch
const EMAIL_RE = /[a-z0-9._%+-]{1,64}@([a-z0-9.-]{1,253}\.[a-z]{2,63})/gi;
const NAME_FIELDS = new Set(["name", "vorname", "nachname", "firstname", "lastname", "first_name", "last_name", "full_name"]);

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}
const KEYWORD_RES = KEYWORDS.map((k) => ({ k, re: new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(k)}($|[^\\p{L}\\p{N}])`, "iu") }));

export function isDisposableDomain(domain: string): boolean {
  const d = domain.toLowerCase().replace(/\.+$/, "");
  return DISPOSABLE_DOMAINS.some((x) => d === x || d.endsWith(`.${x}`));
}

/** Was der Server von dieser Nachricht sieht: Klartext-Felder bzw. bei E2E die unverschlüsselten */
function visibleFields(sub: Pick<Submission, "fields" | "envelope">): [string, string][] {
  const src: Record<string, string | string[]> = sub.envelope ? (sub.envelope.plain ?? {}) : sub.fields;
  return Object.entries(src).map(([k, v]) => [k, Array.isArray(v) ? v.join("\n") : String(v)]);
}

export function spamScore(sub: Pick<Submission, "fields" | "envelope" | "replyTo" | "subject">): SpamResult {
  const fields = visibleFields(sub);
  const text = [...fields.map(([, v]) => v), sub.subject ?? ""].join("\n");
  const reasons: SpamReason[] = [];
  const add = (code: SpamReasonCode, points: number, detail?: string) => reasons.push(detail ? { code, points, detail } : { code, points });

  // Links: einer ist normal (eigene Webseite), mehrere sind typisch für Werbung
  const links = text.match(URL_RE) ?? [];
  if (links.length > 0) add("links", links.length === 1 ? 1 : links.length === 2 ? 2 : 4, String(links.length));
  if (MARKUP_RE.test(text)) add("link_markup", 3);
  const longest = fields.reduce((a, [, v]) => (v.length > a.length ? v : a), "");
  if (links.length > 0 && longest.replace(URL_RE, "").replace(/\s+/g, "").length < 15) add("only_link", 2);

  const hits = KEYWORD_RES.filter(({ re }) => re.test(text)).map(({ k }) => k);
  if (hits.length) add("keywords", Math.min(6, hits.length * 2), hits.slice(0, 3).join(", "));

  // Wegwerf-Adressen: Antwortadresse und jede Adresse in den Feldern
  const domains = new Set<string>();
  for (const s of [sub.replyTo ?? "", text]) for (const m of s.matchAll(EMAIL_RE)) domains.add(m[1]!.toLowerCase());
  const disposable = [...domains].find(isDisposableDomain);
  if (disposable) add("disposable_email", 3, disposable);

  const letters = text.replace(URL_RE, "").match(/\p{L}/gu) ?? [];
  const upper = letters.filter((ch) => ch !== ch.toLowerCase()).length;
  if (letters.length >= 20 && upper / letters.length > 0.7) add("shouting", 2);

  if (fields.some(([k, v]) => NAME_FIELDS.has(k.toLowerCase()) && (URL_TEST.test(v) || /\.[a-z]{2,}\//i.test(v)))) add("link_in_name", 3);

  return { score: reasons.reduce((n, r) => n + r.points, 0), reasons };
}

/** Was mit der Nachricht passiert: null = normal zustellen */
export function spamVerdict(settings: SpamSettings, result: SpamResult): "mark" | "drop" | null {
  if (settings.mode === "off" || result.score < settings.threshold) return null;
  return settings.mode;
}

/** „3 Links im Text (+4), Wegwerf-E-Mail-Adresse (+3)“ */
export function describeSpam(result: SpamResult): string {
  return result.reasons
    .map((r) => `${SPAM_REASON_TEXT[r.code]}${r.detail ? ` (${r.detail})` : ""} +${r.points}`)
    .join(", ");
}
