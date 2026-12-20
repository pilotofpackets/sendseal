/**
 * Gestaltung fertiger Formulare (eingebettet, Pop-up, schwebender Button, gehostete Seite, iframe).
 *
 * Wird pro Formular im Dashboard gepflegt und über GET /f/:id/key ausgeliefert, damit Änderungen überall
 * ankommen, ohne dass der Code auf der Webseite neu kopiert werden muss. data-*-Attribute überschreiben einzelne Werte.
 * Das eigene Formular (data-sendseal am <form>) nutzt die Gestaltung nicht.
 */

/** Sprache fertiger Formulare: auto = Sprache der Webseite (<html lang>) bzw. des Browsers */
export const UI_LANGS = ["auto", "de", "en"] as const;
export type UiLang = (typeof UI_LANGS)[number];

/** Felder, die ein fertiges Formular haben kann (Reihenfolge = Anzeige) */
export const UI_FIELDS = ["name", "email", "phone", "subject", "message", "file"] as const;
export type UiField = (typeof UI_FIELDS)[number];

export interface UiSettings {
  title: string;
  /** kurzer Text über dem Formular (nur Seite/iframe/eingebettet) */
  intro: string;
  fields: UiField[];
  submit: string;
  /** Akzentfarbe #rrggbb */
  color: string;
  success: string;
  /** Link zur Datenschutzerklärung → Pflicht-Häkchen im Formular; leer = keins */
  privacyUrl: string;
  /** gehostete Formularseite /f/<id> (Link, QR-Code, iframe) einschalten */
  hostedPage: boolean;
  /** Sprache der festen Texte (Feldnamen, Statusmeldungen); ab v0.39 */
  lang: UiLang;
}

export const DEFAULT_UI: UiSettings = {
  title: "Schreib uns",
  intro: "",
  fields: ["name", "email", "message"],
  submit: "Senden",
  color: "#9f2a2a",
  success: "",
  privacyUrl: "",
  hostedPage: false,
  lang: "auto",
};

export const UI_LIMITS = { title: 100, intro: 1000, submit: 40, success: 300, privacyUrl: 500 } as const;

export class UiSettingsError extends Error {}

const COLOR = /^#[0-9a-fA-F]{6}$/;

/** Prüft Eingaben aus der API (fehlende Werte → Standard); wirft UiSettingsError mit deutschem Text. */
export function parseUiSettings(input: unknown): UiSettings {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new UiSettingsError("ui muss ein Objekt sein.");
  const o = input as Record<string, unknown>;
  const text = (key: keyof typeof UI_LIMITS, multiline = false): string => {
    const v = o[key] ?? DEFAULT_UI[key];
    if (typeof v !== "string") throw new UiSettingsError(`${key} muss Text sein.`);
    const t = (multiline ? v.replace(/\r\n?/g, "\n") : v.replace(/[\r\n]+/g, " ")).trim();
    if (t.length > UI_LIMITS[key]) throw new UiSettingsError(`${key} ist zu lang (höchstens ${UI_LIMITS[key]} Zeichen).`);
    return t;
  };
  const rawFields = o.fields ?? DEFAULT_UI.fields;
  if (!Array.isArray(rawFields)) throw new UiSettingsError("fields muss eine Liste sein.");
  const fields = UI_FIELDS.filter((f) => rawFields.includes(f));
  if (rawFields.some((f) => !UI_FIELDS.includes(f as UiField))) throw new UiSettingsError(`Erlaubte Felder: ${UI_FIELDS.join(", ")}.`);
  if (!fields.includes("email") && !fields.includes("message")) throw new UiSettingsError("Mindestens E-Mail oder Nachricht wird gebraucht.");
  const color = o.color ?? DEFAULT_UI.color;
  if (typeof color !== "string" || !COLOR.test(color)) throw new UiSettingsError("color muss eine Farbe wie #9f2a2a sein.");
  const privacyUrl = text("privacyUrl");
  if (privacyUrl && !/^https:\/\/[^\s"'<>]+$/.test(privacyUrl)) throw new UiSettingsError("privacyUrl muss mit https:// beginnen.");
  const hosted = o.hostedPage ?? DEFAULT_UI.hostedPage;
  if (typeof hosted !== "boolean") throw new UiSettingsError("hostedPage muss true oder false sein.");
  const lang = o.lang ?? DEFAULT_UI.lang;
  if (typeof lang !== "string" || !(UI_LANGS as readonly string[]).includes(lang)) throw new UiSettingsError(`lang muss ${UI_LANGS.join(", ")} sein.`);
  return {
    title: text("title") || DEFAULT_UI.title,
    intro: text("intro", true),
    fields,
    submit: text("submit") || DEFAULT_UI.submit,
    color: color.toLowerCase(),
    success: text("success"),
    privacyUrl,
    hostedPage: hosted,
    lang: lang as UiLang,
  };
}

/** Gespeicherten Wert lesen – leer oder kaputt → Standard */
export function readUiSettings(json: string | null | undefined): UiSettings {
  if (!json) return { ...DEFAULT_UI };
  try {
    return parseUiSettings(JSON.parse(json));
  } catch {
    return { ...DEFAULT_UI };
  }
}
