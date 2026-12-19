/**
 * Einzige Quelle der Versionsnummer (siehe docs/plan.md).
 * Format vX.Y.Z laut Spezifikation: X = Auftraggeber, Y = Feature, Z = Bugfix.
 */
export const VERSION = "0.30.0";

export const PRODUCT_NAME = "SendSeal";

/** Footer-Text laut Spezifikation (Abschnitt 6). */
export function footerText(year = new Date().getUTCFullYear()): string {
  return `© ${year} ${PRODUCT_NAME} | Systemstatus: Operational | Version v${VERSION}`;
}
