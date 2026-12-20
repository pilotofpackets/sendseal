/**
 * Öffentliche E2E-Schlüssel prüfen – ohne Abhängigkeiten, nutzbar im Worker und in der CLI.
 *
 * - OpenPGP (RFC 9580): minimaler Paket-Leser, liefert Fingerprint (wie openpgp getFingerprint(), Großbuchstaben)
 *   und die erste User-ID. Private Schlüssel werden erkannt und abgelehnt.
 * - Web-Schlüssel (HPKE, X25519): nur Form und Länge prüfen, Fingerprint selbst berechnen – so passt er garantiert
 *   zu dem, was embed.js vor dem Verschlüsseln nachrechnet.
 */
import { toHex, utf8 } from "./encoding.js";

export class KeyError extends Error {
  readonly code: "invalid_key" | "private_key";
  constructor(code: "invalid_key" | "private_key", message: string) {
    super(message);
    this.code = code;
  }
}

export interface PublicKeyInfo {
  armored: string;
  fingerprint: string;
  version: number;
  userId: string | null;
}

const TAG_SECRET_KEY = 5;
const TAG_PUBLIC_KEY = 6;
const TAG_SECRET_SUBKEY = 7;
const TAG_USER_ID = 13;
const MAX_ARMORED = 32 * 1024;

export async function parsePgpPublicKey(input: string): Promise<PublicKeyInfo> {
  const armored = input.trim().replace(/\r\n/g, "\n");
  if (armored.length > MAX_ARMORED) throw keyError("Schlüssel ist zu groß.");
  if (armored.includes("PRIVATE KEY BLOCK")) throw privateKey();
  const bytes = dearmor(armored);

  let primary: { version: number; body: Uint8Array } | null = null;
  let userId: string | null = null;
  for (const p of packets(bytes)) {
    if (p.tag === TAG_SECRET_KEY || p.tag === TAG_SECRET_SUBKEY) throw privateKey();
    if (p.tag === TAG_PUBLIC_KEY && !primary) primary = { version: p.body[0] ?? 0, body: p.body };
    if (p.tag === TAG_USER_ID && userId === null) userId = utf8.decode(p.body).slice(0, 200);
  }
  if (!primary) throw keyError("Kein öffentlicher Schlüssel gefunden.");

  return { armored, fingerprint: await fingerprint(primary.version, primary.body), version: primary.version, userId };
}

function dearmor(armored: string): Uint8Array {
  const lines = armored.split("\n").map((l) => l.trim());
  const begin = lines.indexOf("-----BEGIN PGP PUBLIC KEY BLOCK-----");
  const end = lines.indexOf("-----END PGP PUBLIC KEY BLOCK-----");
  if (begin < 0 || end < begin) throw keyError("Erwartet wird ein ASCII-armored Block (-----BEGIN PGP PUBLIC KEY BLOCK-----).");
  let b64 = "";
  for (const line of lines.slice(begin + 1, end)) {
    if (line === "" || /^[A-Za-z][A-Za-z-]*: /.test(line)) continue; // Armor-Header
    if (line.startsWith("=")) break; // CRC24-Prüfsumme
    b64 += line;
  }
  try {
    const bin = atob(b64);
    return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  } catch {
    throw keyError("Schlüssel ist beschädigt (base64).");
  }
}

function* packets(data: Uint8Array): Generator<{ tag: number; body: Uint8Array }> {
  let i = 0;
  while (i < data.length) {
    const b = data[i++]!;
    if ((b & 0x80) === 0) throw keyError("Ungültiges Paketformat.");
    let tag: number;
    let len: number;
    if (b & 0x40) {
      tag = b & 0x3f;
      const o1 = need(data, i++);
      if (o1 < 192) len = o1;
      else if (o1 < 224) len = ((o1 - 192) << 8) + need(data, i++) + 192;
      else if (o1 === 255) {
        len = readU32(data, i);
        i += 4;
      } else throw keyError("Teil-Längen werden in Schlüsseln nicht unterstützt.");
    } else {
      tag = (b >> 2) & 0x0f;
      const type = b & 0x03;
      if (type === 0) len = need(data, i++);
      else if (type === 1) {
        len = (need(data, i) << 8) | need(data, i + 1);
        i += 2;
      } else if (type === 2) {
        len = readU32(data, i);
        i += 4;
      } else throw keyError("Unbestimmte Paketlänge wird nicht unterstützt.");
    }
    if (i + len > data.length) throw keyError("Schlüssel ist abgeschnitten.");
    yield { tag, body: data.subarray(i, i + len) };
    i += len;
  }
}

async function fingerprint(version: number, body: Uint8Array): Promise<string> {
  let prefix: Uint8Array;
  let hash: "SHA-1" | "SHA-256";
  if (version === 4) {
    prefix = new Uint8Array([0x99, (body.length >> 8) & 0xff, body.length & 0xff]);
    hash = "SHA-1";
  } else if (version === 5 || version === 6) {
    const l = body.length;
    prefix = new Uint8Array([version === 6 ? 0x9b : 0x9a, (l >>> 24) & 0xff, (l >>> 16) & 0xff, (l >>> 8) & 0xff, l & 0xff]);
    hash = "SHA-256";
  } else throw keyError(`Schlüsselversion ${version} wird nicht unterstützt.`);
  const buf = new Uint8Array(prefix.length + body.length);
  buf.set(prefix);
  buf.set(body, prefix.length);
  return toHex(new Uint8Array(await crypto.subtle.digest(hash, buf))).toUpperCase();
}

function need(data: Uint8Array, i: number): number {
  const v = data[i];
  if (v === undefined) throw keyError("Schlüssel ist abgeschnitten.");
  return v;
}

function readU32(data: Uint8Array, i: number): number {
  return ((need(data, i) << 24) | (need(data, i + 1) << 16) | (need(data, i + 2) << 8) | need(data, i + 3)) >>> 0;
}

function keyError(message: string): KeyError {
  return new KeyError("invalid_key", message);
}

function privateKey(): KeyError {
  return new KeyError("private_key", "Das ist ein PRIVATER Schlüssel! Nur den öffentlichen Schlüssel hochladen.");
}

// ---------- Web-Schlüssel (HPKE) ----------

export const HPKE_ALG = "hpke-x25519-aes256gcm";

export interface HpkePublicKey {
  /** 32 Byte X25519, base64url ohne Padding */
  publicKey: string;
  /** SHA-256 des Schlüssels, Hex in Großbuchstaben */
  fingerprint: string;
}

export async function parseHpkePublicKey(input: string): Promise<HpkePublicKey> {
  const s = input.trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(s)) {
    throw new KeyError("invalid_key", "Kein gültiger Web-Schlüssel (32 Byte X25519, base64url).");
  }
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=");
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  if (bytes.every((b) => b === 0)) throw new KeyError("invalid_key", "Ungültiger Schlüssel.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return {
    publicKey: s,
    fingerprint: Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase(),
  };
}

/** Schlüssel-Algorithmus zum E2E-Modus */
export function algForMode(mode: "pgp" | "hpke"): string {
  return mode === "pgp" ? "pgp" : HPKE_ALG;
}
