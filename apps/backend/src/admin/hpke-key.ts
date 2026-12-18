/**
 * Öffentliche Schlüssel für den E2E-Web-Modus (HPKE, X25519).
 * Der Server prüft nur Form und Länge und berechnet den Fingerprint selbst –
 * so passt er garantiert zu dem, was embed.js vor dem Verschlüsseln nachrechnet.
 */
import { ApiError } from "./http.js";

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
    throw new ApiError(400, "invalid_key", "Kein gültiger Web-Schlüssel (32 Byte X25519, base64url).");
  }
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=");
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  if (bytes.every((b) => b === 0)) throw new ApiError(400, "invalid_key", "Ungültiger Schlüssel.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return {
    publicKey: s,
    fingerprint: Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase(),
  };
}

export function algForMode(mode: "pgp" | "hpke"): string {
  return mode === "pgp" ? "pgp" : HPKE_ALG;
}
