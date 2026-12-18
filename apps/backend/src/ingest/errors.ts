/** Fehler, die als definierte Antwort an den Client gehen. */
export class IngestError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: 400 | 403 | 404 | 405 | 413 | 415 | 422 | 429 | 501 | 503,
    message?: string,
  ) {
    super(message ?? code);
  }
}

/** Deutsche Klartexte für die HTML-Fehlerseite. */
export const ERROR_TEXT: Record<string, string> = {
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
  internal_error: "Unerwarteter Fehler. Bitte versuche es später noch einmal.",
};
