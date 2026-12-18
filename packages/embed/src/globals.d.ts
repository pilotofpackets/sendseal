export interface SendSealPgp {
  /** Fingerprint (Großbuchstaben, ohne Leerzeichen) eines öffentlichen Schlüssels */
  fingerprint(armoredKey: string): Promise<string>;
  /** verschlüsselt Text, Ergebnis ASCII-armored */
  encrypt(armoredKey: string, text: string): Promise<string>;
}

declare global {
  interface Window {
    SendSeal?: { version: string; bind: (form: HTMLFormElement) => void };
    __SendSealPGP?: SendSealPgp;
    turnstile?: { reset(container?: Element | string): void };
  }
}
