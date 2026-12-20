/**
 * Krypto-Helfer auf Basis von WebCrypto (keine Abhängigkeiten).
 *
 * - AES-256-GCM für Kanal-Secrets in D1 (Schlüssel als Worker-Secret SECRETS_KEY)
 * - SHA-256 / HMAC-SHA256 (API-Keys, Webhook-Signaturen)
 * - zufällige, nicht erratbare IDs
 */
import { fromBase64Url, toBase64Url, toHex, utf8 } from "./encoding.js";

const CIPHER_VERSION = "v1";

/** Mindestlänge für SECRETS_KEY als Passwort (z. B. vom Passwort-Manager erzeugt). */
export const SECRETS_KEY_MIN_LENGTH = 32;

/**
 * Importiert den AES-Schlüssel aus SECRETS_KEY. Zwei Formen:
 *  - 32 Byte base64url (43 Zeichen, `pnpm cli secrets-key`): wird direkt verwendet.
 *  - jedes andere zufällige Passwort mit mindestens 32 Zeichen (Installation ohne Rechner, z. B. aus dem
 *    Passwort-Manager): der Schlüssel wird per HKDF-SHA256 daraus abgeleitet. Ein langsamer KDF ist nicht
 *    nötig, weil der Wert zufällig erzeugt und nicht von Menschen ausgedacht wird.
 */
export async function importSecretsKey(secret: string): Promise<CryptoKey> {
  const s = secret.trim();
  if (/^[A-Za-z0-9_-]{43}=?$/.test(s)) {
    const raw = fromBase64Url(s.replace(/=$/, ""));
    if (raw.length === 32) return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  }
  if (s.length < SECRETS_KEY_MIN_LENGTH) {
    throw new Error(`SECRETS_KEY ist zu kurz: mindestens ${SECRETS_KEY_MIN_LENGTH} zufällige Zeichen (z. B. vom Passwort-Manager erzeugt)`);
  }
  const base = await crypto.subtle.importKey("raw", utf8.encode(s), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: utf8.encode("SendSeal SECRETS_KEY"), info: utf8.encode("AES-256-GCM v1") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/**
 * Verschlüsselt einen Text. `context` wird als Additional Data gebunden
 * (z. B. "channel:<id>"), damit ein Chiffretext nicht in eine andere Zeile kopiert werden kann.
 * Format: v1.<iv>.<ciphertext> (base64url)
 */
export async function encryptString(key: CryptoKey, plaintext: string, context: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf8.encode(context) },
    key,
    utf8.encode(plaintext),
  );
  return `${CIPHER_VERSION}.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(ct))}`;
}

export async function decryptString(key: CryptoKey, payload: string, context: string): Promise<string> {
  const [version, ivPart, ctPart] = payload.split(".");
  if (version !== CIPHER_VERSION || !ivPart || !ctPart) {
    throw new Error("Unbekanntes Chiffretext-Format");
  }
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64Url(ivPart), additionalData: utf8.encode(context) },
    key,
    fromBase64Url(ctPart),
  );
  return utf8.decode(new Uint8Array(pt));
}

/** Wie encryptString, aber für Bytes. Format: iv (12 Byte) ‖ Chiffretext. */
export async function encryptBytes(key: CryptoKey, data: Uint8Array<ArrayBuffer>, context: string): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8.encode(context) }, key, data));
  const out = new Uint8Array(12 + ct.byteLength);
  out.set(iv);
  out.set(ct, 12);
  return out;
}

export async function decryptBytes(key: CryptoKey, data: Uint8Array<ArrayBuffer>, context: string): Promise<Uint8Array<ArrayBuffer>> {
  if (data.byteLength < 28) throw new Error("Unbekanntes Chiffretext-Format");
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: data.subarray(0, 12), additionalData: utf8.encode(context) },
    key,
    data.subarray(12),
  );
  return new Uint8Array(pt);
}

export async function encryptJson(key: CryptoKey, value: unknown, context: string): Promise<string> {
  return encryptString(key, JSON.stringify(value), context);
}

export async function decryptJson<T = unknown>(key: CryptoKey, payload: string, context: string): Promise<T> {
  return JSON.parse(await decryptString(key, payload, context)) as T;
}

export async function sha256Hex(input: string | Uint8Array<ArrayBuffer>): Promise<string> {
  const data = typeof input === "string" ? utf8.encode(input) : input;
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    utf8.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, utf8.encode(message));
  return toHex(new Uint8Array(sig));
}

/** Vergleich in konstanter Zeit (gegen Timing-Angriffe). */
export function timingSafeEqual(a: string, b: string): boolean {
  const ab = utf8.encode(a);
  const bb = utf8.encode(b);
  let diff = ab.length ^ bb.length;
  const len = Math.max(ab.length, bb.length);
  for (let i = 0; i < len; i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

const ID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZabcdefghijkmnopqrstuvwxyz"; // ohne I, L, O, U, l

/** Zufällige ID ohne Modulo-Bias, z. B. für Form-IDs (Standard: 16 Zeichen ≈ 93 Bit). */
export function randomId(length = 16, prefix = ""): string {
  const out: string[] = [];
  const max = Math.floor(256 / ID_ALPHABET.length) * ID_ALPHABET.length;
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < max && out.length < length) out.push(ID_ALPHABET[b % ID_ALPHABET.length]!);
    }
  }
  return prefix + out.join("");
}

/** Erzeugt einen neuen SECRETS_KEY (32 Byte, base64url). */
export function generateSecretsKey(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}
