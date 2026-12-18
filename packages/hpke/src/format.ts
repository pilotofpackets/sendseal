/**
 * Formate des E2E-Web-Modus ohne Krypto-Abhängigkeiten (für Seiten, die nur lesen oder speichern).
 */
export const HPKE_ALG = "hpke-x25519-aes256gcm" as const;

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

