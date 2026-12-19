export interface SendSealPgp {
  /** Fingerprint (Großbuchstaben, ohne Leerzeichen) eines öffentlichen Schlüssels */
  fingerprint(armoredKey: string): Promise<string>;
  /** verschlüsselt Text, Ergebnis ASCII-armored */
  encrypt(armoredKey: string, text: string): Promise<string>;
  /** verschlüsselt eine Datei binär (für Anhänge) */
  encryptFile(armoredKey: string, bytes: Uint8Array, filename: string): Promise<Uint8Array<ArrayBuffer>>;
}

export interface SendSealHpke {
  /** SHA-256 des öffentlichen Schlüssels (base64url), Hex in Großbuchstaben */
  fingerprint(publicKey: string): Promise<string>;
  /** verschlüsselt Text per HPKE, gebunden an info */
  seal(publicKey: string, text: string, info: string): Promise<string>;
}

export interface WidgetConfig {
  formId: string;
  title: string;
  button: string;
  color: string | null;
  position: "right" | "left";
  fingerprint: string | null;
  turnstile: string | null;
}

declare global {
  /** beim Bauen gesetzt: Pfad und SRI-Hash der Krypto-Bundles */
  const __PGP_PATH__: string;
  const __PGP_INTEGRITY__: string;
  const __HPKE_PATH__: string;
  const __HPKE_INTEGRITY__: string;
  const __WIDGET_PATH__: string;
  const __WIDGET_INTEGRITY__: string;

  interface Window {
    SendSeal?: { version: string; bind: (form: HTMLFormElement) => void };
    __SendSealPGP?: SendSealPgp;
    __SendSealHPKE?: SendSealHpke;
    __SendSealWidget?: { mount(cfg: WidgetConfig): void };
    turnstile?: {
      reset(container?: Element | string): void;
      render?(container: Element | string, options: { sitekey: string }): string;
    };
  }
}
