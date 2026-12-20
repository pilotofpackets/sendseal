/**
 * Texte für Besucher der Webseite (embed.js, fertige Formulare, Formularseite, Seiten ohne JavaScript)
 * auf Deutsch und Englisch. Nachrichten an den Empfänger bleiben deutsch.
 */
export const LANGS = ["de", "en"] as const;
export type Lang = (typeof LANGS)[number];

/** "en-GB" → en, alles andere (auch leer) → de */
export function pickLang(value: string | null | undefined): Lang {
  return (value ?? "").trim().toLowerCase().startsWith("en") ? "en" : "de";
}

/** Accept-Language auswerten: erste unterstützte Sprache nach Gewicht, sonst de */
export function langFromAcceptLanguage(header: string | null | undefined): Lang {
  if (!header) return "de";
  const prefs = header
    .split(",")
    .map((part) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.map((p) => /^q=([\d.]+)$/.exec(p.trim())?.[1]).find(Boolean);
      return { tag: tag.toLowerCase(), q: q ? Number(q) : 1 };
    })
    .filter((p) => p.tag && p.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const p of prefs) {
    if (p.tag.startsWith("de")) return "de";
    if (p.tag.startsWith("en")) return "en";
  }
  return "de";
}

export const ERROR_TEXTS: Record<Lang, Record<string, string>> = {
  de: {
    not_found: "Dieses Formular gibt es nicht.",
    form_disabled: "Dieses Formular ist deaktiviert.",
    no_channels: "Für dieses Formular ist noch kein Ziel eingerichtet.",
    payload_too_large: "Die Nachricht ist zu groß.",
    unsupported_media_type: "Dieses Datenformat wird nicht unterstützt.",
    invalid_body: "Die Daten konnten nicht gelesen werden.",
    too_many_fields: "Das Formular enthält zu viele Felder.",
    field_too_long: "Ein Feld ist zu lang.",
    empty_submission: "Das Formular ist leer.",
    origin_not_allowed: "Diese Webseite darf das Formular nicht verwenden.",
    rate_limited: "Zu viele Anfragen. Bitte versuche es gleich noch einmal.",
    turnstile_failed: "Die Bot-Prüfung ist fehlgeschlagen. Bitte versuche es noch einmal.",
    e2e_required: "Dieses Formular erfordert Verschlüsselung (JavaScript aktivieren).",
    invalid_envelope: "Die verschlüsselte Nachricht ist ungültig.",
    key_mismatch: "Der Schlüssel dieses Formulars stimmt nicht mit dem erwarteten überein. Bitte informiere den Betreiber der Webseite.",
    too_many_files: "Zu viele Dateien angehängt.",
    file_too_large: "Eine Datei ist zu groß.",
    file_type_not_allowed: "Dieser Dateityp ist nicht erlaubt.",
    files_not_allowed: "Dieses Formular nimmt keine Dateien an.",
    internal_error: "Unerwarteter Fehler. Bitte versuche es später noch einmal.",
  },
  en: {
    not_found: "This form does not exist.",
    form_disabled: "This form is disabled.",
    no_channels: "This form has no destination yet.",
    payload_too_large: "The message is too large.",
    unsupported_media_type: "This data format is not supported.",
    invalid_body: "The data could not be read.",
    too_many_fields: "The form contains too many fields.",
    field_too_long: "A field is too long.",
    empty_submission: "The form is empty.",
    origin_not_allowed: "This website is not allowed to use the form.",
    rate_limited: "Too many requests. Please try again in a moment.",
    turnstile_failed: "The bot check failed. Please try again.",
    e2e_required: "This form requires encryption (please enable JavaScript).",
    invalid_envelope: "The encrypted message is invalid.",
    key_mismatch: "This form's key does not match the expected one. Please let the website owner know.",
    too_many_files: "Too many files attached.",
    file_too_large: "A file is too large.",
    file_type_not_allowed: "This file type is not allowed.",
    files_not_allowed: "This form does not accept files.",
    internal_error: "Unexpected error. Please try again later.",
  },
};

export const TEXTS = {
  de: {
    success: "Danke! Deine Nachricht wurde sicher übermittelt.",
    successTitle: "Danke!",
    successPage: "Deine Nachricht wurde sicher übermittelt.",
    errorTitle: "Das hat nicht geklappt",
    back: "← Zurück zur Webseite",
    sending: "Wird gesendet …",
    uploading: "Wird hochgeladen …",
    encrypting: "Wird verschlüsselt …",
    error: "Fehler",
    name: "Name",
    email: "E-Mail",
    phone: "Telefon",
    subject: "Betreff",
    message: "Nachricht",
    file: "Anhang",
    files: "Anhänge",
    privacyBefore: "Ich habe die ",
    privacyLink: "Datenschutzerklärung",
    privacyAfter: " gelesen und bin einverstanden.",
    close: "Schließen",
    button: "Kontakt",
    title: "Schreib uns",
    submit: "Senden",
    note: "Sicher übermittelt mit SendSeal",
    noscript: "Für dieses Formular wird JavaScript benötigt.",
    imprint: "Impressum",
    privacy: "Datenschutz",
  },
  en: {
    success: "Thank you! Your message has been delivered securely.",
    successTitle: "Thank you!",
    successPage: "Your message has been delivered securely.",
    errorTitle: "Something went wrong",
    back: "← Back to the website",
    sending: "Sending …",
    uploading: "Uploading …",
    encrypting: "Encrypting …",
    error: "Error",
    name: "Name",
    email: "Email",
    phone: "Phone",
    subject: "Subject",
    message: "Message",
    file: "Attachment",
    files: "Attachments",
    privacyBefore: "I have read and agree to the ",
    privacyLink: "privacy policy",
    privacyAfter: ".",
    close: "Close",
    button: "Contact",
    title: "Contact us",
    submit: "Send",
    note: "Securely delivered with SendSeal",
    noscript: "This form requires JavaScript.",
    imprint: "Imprint",
    privacy: "Privacy",
  },
} as const satisfies Record<Lang, Record<string, string>>;

export type TextKey = keyof (typeof TEXTS)["de"];

export function errorText(code: string, lang: Lang = "de"): string {
  return ERROR_TEXTS[lang][code] ?? ERROR_TEXTS[lang].internal_error!;
}
