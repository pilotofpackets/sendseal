export interface SendSealPgp {
  /** Fingerprint (Großbuchstaben, ohne Leerzeichen) eines öffentlichen Schlüssels */
  fingerprint(armoredKey: string): Promise<string>;
  /** verschlüsselt Text, Ergebnis ASCII-armored */
  encrypt(armoredKey: string, text: string): Promise<string>;
}

declare global {
  /** beim Bauen gesetzt: Pfad und SRI-Hash des openpgp-Bundles */
  const __PGP_PATH__: string;
  const __PGP_INTEGRITY__: string;

  interface Window {
    SendSeal?: { version: string; bind: (form: HTMLFormElement) => void };
    __SendSealPGP?: SendSealPgp;
    turnstile?: { reset(container?: Element | string): void };
  }
}
