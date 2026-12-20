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

/** Gestaltung eines fertigen Formulars (aufgelöst aus Dashboard-Vorgaben und Seiten-Optionen) */
export interface UiConfig {
  title: string;
  intro: string;
  fields: ("name" | "email" | "phone" | "subject" | "message" | "file")[];
  submit: string;
  color: string;
  success: string;
  privacyUrl: string;
  /** aufgelöste Sprache der festen Texte */
  lang: "de" | "en";
}

/** Optionen von der Webseite (data-*), überschreiben die Dashboard-Gestaltung */
export interface UiOptions extends Partial<Omit<UiConfig, "fields" | "lang">> {
  /** data-lang: de, en oder auto (Sprache der Webseite) */
  lang?: "auto" | "de" | "en";
  formId: string;
  /** Basis-URL der SendSeal-Installation */
  endpoint: string;
  fields?: string[];
  fingerprint?: string;
  turnstile?: string;
  /** nur schwebender Button */
  button?: string;
  position?: "right" | "left";
  /** gehostete Formularseite /f/<id> */
  hosted?: boolean;
  /** data-css am Skript-Tag: inline (Standard), link oder none */
  css?: "inline" | "link" | "none";
  /** URL, gegen die /v/…-Pfade aufgelöst werden (Adresse von embed.js) */
  assetBase?: string;
}

declare global {
  /** beim Bauen gesetzt: Pfad und SRI-Hash der Krypto-Bundles */
  const __PGP_PATH__: string;
  const __PGP_INTEGRITY__: string;
  const __HPKE_PATH__: string;
  const __HPKE_INTEGRITY__: string;
  const __WIDGET_PATH__: string;
  const __WIDGET_INTEGRITY__: string;
  /** nur im Widget-Bundle: minifiziertes CSS sowie Pfad und SRI-Hash der CSS-Datei */
  const __WIDGET_CSS__: string;
  const __WIDGET_CSS_PATH__: string;
  const __WIDGET_CSS_INTEGRITY__: string;

  interface Window {
    SendSeal?: { version: string; bind: (form: HTMLFormElement) => void };
    __SendSealPGP?: SendSealPgp;
    __SendSealHPKE?: SendSealHpke;
    __SendSealWidget?: {
      mount(opts: UiOptions): Promise<void>;
      inline(container: HTMLElement, opts: UiOptions): Promise<void>;
      popup(trigger: HTMLElement, opts: UiOptions): void;
    };
    turnstile?: {
      reset(container?: Element | string): void;
      render?(container: Element | string, options: { sitekey: string }): string;
    };
  }
}
