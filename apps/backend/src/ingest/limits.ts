/** Grenzen für eingehende Einsendungen (ohne Datei-Uploads). */
export const LIMITS = {
  maxBodyBytes: 64 * 1024,
  maxFields: 50,
  maxFieldNameLength: 100,
  maxFieldValueLength: 10_000,
  maxValuesPerField: 20,
  maxSubjectLength: 200,
  /** E2E-Umschlag darf größer sein (Chiffretext + Armor) */
  maxEnvelopeBytes: 60 * 1024,
  /** Schutz vor sehr vielen leeren Datei-Teilen, unabhängig von den Formular-Einstellungen */
  maxFileParts: 10,
  /** Verwaltungsaufschlag pro Datei (Multipart-Header, bei E2E Chiffretext-Overhead) */
  fileOverheadBytes: 64 * 1024,
} as const;
