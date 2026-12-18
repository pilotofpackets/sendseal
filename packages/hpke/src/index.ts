/**
 * E2E Web-Modus: HPKE (RFC 9180) mit DHKEM(X25519, HKDF-SHA256), HKDF-SHA256 und AES-256-GCM.
 *
 * - Der Browser des Besuchers verschlüsselt (embed.js), entschlüsselt wird nur auf der Seite /open/
 *   mit dem privaten Schlüssel, der das Gerät des Empfängers nie verlässt.
 * - Krypto aus @hpke/core (WebCrypto) und @hpke/dhkem-x25519 (X25519 auch in Browsern ohne native Unterstützung),
 *   kein Eigenbau. Dieses Modul legt nur Formate fest.
 *
 * Formate
 *   Öffentlicher Schlüssel   32 Byte X25519, base64url
 *   Fingerprint              SHA-256 des öffentlichen Schlüssels, Hex in Großbuchstaben (64 Zeichen)
 *   Chiffretext (ct)         base64url(enc) + "." + base64url(ciphertext)
 *   info                     "sendseal/v1/<formId>/<kid>" – bindet den Chiffretext an Formular und Schlüssel
 */
import { Aes256Gcm, CipherSuite, HkdfSha256 } from "@hpke/core";
import { DhkemX25519HkdfSha256 } from "@hpke/dhkem-x25519";

export const HPKE_ALG = "hpke-x25519-aes256gcm" as const;

let cached: CipherSuite | null = null;
function suite(): CipherSuite {
  cached ??= new CipherSuite({ kem: new DhkemX25519HkdfSha256(), kdf: new HkdfSha256(), aead: new Aes256Gcm() });
  return cached;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toB64u(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64u(s: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("invalid_base64url");
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export function infoFor(formId: string, kid: string): string {
  return `sendseal/v1/${formId}/${kid}`;
}

/** SHA-256 des öffentlichen Schlüssels, Hex in Großbuchstaben. */
export async function fingerprint(publicKey: Uint8Array<ArrayBuffer>): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", publicKey));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export interface KeyPair {
  publicKey: Uint8Array<ArrayBuffer>;
  privateKey: Uint8Array<ArrayBuffer>;
}

export async function generateKeyPair(): Promise<KeyPair> {
  const s = suite();
  const kp = await s.kem.generateKeyPair();
  return {
    publicKey: new Uint8Array(await s.kem.serializePublicKey(kp.publicKey)),
    privateKey: new Uint8Array(await s.kem.serializePrivateKey(kp.privateKey)),
  };
}

/** Verschlüsselt Text für einen öffentlichen Schlüssel. */
export async function seal(publicKey: Uint8Array<ArrayBuffer>, plaintext: string, info: string): Promise<string> {
  if (publicKey.length !== 32) throw new Error("invalid_public_key");
  const s = suite();
  const r = await s.seal(
    { recipientPublicKey: await s.kem.deserializePublicKey(publicKey), info: enc.encode(info) },
    enc.encode(plaintext),
  );
  return `${toB64u(new Uint8Array(r.enc))}.${toB64u(new Uint8Array(r.ct))}`;
}

/** Entschlüsselt; wirft bei falschem Schlüssel, falschem info oder verändertem Chiffretext. */
export async function open(privateKey: Uint8Array<ArrayBuffer>, ct: string, info: string): Promise<string> {
  const [e, c] = ct.split(".");
  if (!e || !c) throw new Error("invalid_ciphertext");
  const s = suite();
  const pt = await s.open(
    { recipientKey: await s.kem.deserializePrivateKey(privateKey), enc: fromB64u(e), info: enc.encode(info) },
    fromB64u(c),
  );
  return dec.decode(pt);
}

/** Erkennt einen gültig aufgebauten HPKE-Chiffretext (Server-Prüfung ohne Entschlüsseln). */
export const CIPHERTEXT_PATTERN = /^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{22,}$/;

// ---------- Klartext-Format (wird verschlüsselt) ----------

export interface MessageContent {
  v: 1;
  /** Seite, auf der das Formular abgeschickt wurde */
  page?: string;
  /** Zeitpunkt im Browser (ISO) */
  time?: string;
  /** Felder in Formular-Reihenfolge; Mehrfachwerte bleiben einzeln erhalten */
  fields: [string, string][];
}

export function encodeMessage(m: MessageContent): string {
  return JSON.stringify(m);
}

export function decodeMessage(text: string): MessageContent {
  const m = JSON.parse(text) as Partial<MessageContent>;
  if (m.v !== 1 || !Array.isArray(m.fields)) throw new Error("invalid_message");
  const fields = m.fields.filter(
    (f): f is [string, string] => Array.isArray(f) && f.length === 2 && typeof f[0] === "string" && typeof f[1] === "string",
  );
  return {
    v: 1,
    ...(typeof m.page === "string" ? { page: m.page } : {}),
    ...(typeof m.time === "string" ? { time: m.time } : {}),
    fields,
  };
}

// ---------- Link „Nachricht öffnen“ (Chiffretext im #-Teil, geht nie an einen Server) ----------

export interface OpenPayload {
  v: 1;
  /** Formular-ID */
  f: string;
  /** Formular-Name (nur Anzeige) */
  n?: string;
  /** Schlüssel-ID */
  k: string;
  /** Fingerprint des Schlüssels – damit /open/ das passende Backup findet */
  fp?: string;
  ct: string;
  /** Eingangszeit (ISO) */
  t?: string;
  /** unverschlüsselt erlaubte Felder */
  p?: Record<string, string>;
}

export function encodeOpenPayload(p: OpenPayload): string {
  return toB64u(enc.encode(JSON.stringify(p)));
}

export function decodeOpenPayload(s: string): OpenPayload {
  const v = JSON.parse(dec.decode(fromB64u(s))) as Partial<OpenPayload>;
  if (v.v !== 1 || typeof v.f !== "string" || typeof v.k !== "string" || typeof v.ct !== "string") {
    throw new Error("invalid_payload");
  }
  return v as OpenPayload;
}

// ---------- Passwortgeschütztes Backup des privaten Schlüssels ----------

export interface KeyBackup {
  sendseal: "key-backup";
  v: 1;
  alg: typeof HPKE_ALG;
  label: string | null;
  publicKey: string;
  fingerprint: string;
  kdf: { name: "PBKDF2"; hash: "SHA-256"; iterations: number; salt: string };
  iv: string;
  /** AES-256-GCM(privater Schlüssel), AAD = Fingerprint */
  ct: string;
  createdAt: string;
}

const PBKDF2_ITERATIONS = 600_000;

async function backupKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function createBackup(pair: KeyPair, password: string, label: string | null): Promise<KeyBackup> {
  if (password.length < 10) throw new Error("password_too_short");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const fp = await fingerprint(pair.publicKey);
  const key = await backupKey(password, salt, PBKDF2_ITERATIONS);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(fp) }, key, pair.privateKey));
  return {
    sendseal: "key-backup",
    v: 1,
    alg: HPKE_ALG,
    label,
    publicKey: toB64u(pair.publicKey),
    fingerprint: fp,
    kdf: { name: "PBKDF2", hash: "SHA-256", iterations: PBKDF2_ITERATIONS, salt: toB64u(salt) },
    iv: toB64u(iv),
    ct: toB64u(ct),
    createdAt: new Date().toISOString(),
  };
}

export function parseBackup(text: string): KeyBackup {
  let b: Partial<KeyBackup>;
  try {
    b = JSON.parse(text) as Partial<KeyBackup>;
  } catch {
    throw new Error("invalid_backup");
  }
  if (b.sendseal !== "key-backup" || b.v !== 1 || b.alg !== HPKE_ALG || !b.kdf || !b.iv || !b.ct || !b.publicKey || !b.fingerprint) {
    throw new Error("invalid_backup");
  }
  return b as KeyBackup;
}

/** Entsperrt ein Backup; wirft "wrong_password" bei falschem Passwort. */
export async function unlockBackup(backup: KeyBackup, password: string): Promise<KeyPair> {
  const key = await backupKey(password, fromB64u(backup.kdf.salt), backup.kdf.iterations);
  let sk: Uint8Array<ArrayBuffer>;
  try {
    sk = new Uint8Array(
      await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64u(backup.iv), additionalData: enc.encode(backup.fingerprint) }, key, fromB64u(backup.ct)),
    );
  } catch {
    throw new Error("wrong_password");
  }
  const publicKey = fromB64u(backup.publicKey);
  if ((await fingerprint(publicKey)) !== backup.fingerprint) throw new Error("invalid_backup");
  return { publicKey, privateKey: sk };
}
