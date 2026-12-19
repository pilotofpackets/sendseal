/**
 * Anhänge im E2E-Web-Modus: jede Datei einzeln mit einem zufälligen AES-256-GCM-Schlüssel verschlüsseln.
 * Schlüssel und IV stehen im HPKE-verschlüsselten Text (MessageContent.files) – der Server sieht nur Chiffretext.
 * Nur WebCrypto, keine Abhängigkeiten (läuft in embed.js und auf /open/).
 */
import { fromB64u, toB64u } from "./format.ts";

export interface SealedFile {
  data: Uint8Array<ArrayBuffer>;
  key: string;
  iv: string;
}

export async function sealFile(plain: Uint8Array<ArrayBuffer>): Promise<SealedFile> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt"]);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  return { data, key: toB64u(raw), iv: toB64u(iv) };
}

export async function openFile(data: Uint8Array<ArrayBuffer>, key: string, iv: string): Promise<Uint8Array<ArrayBuffer>> {
  const raw = fromB64u(key);
  if (raw.length !== 32) throw new Error("invalid_file_key");
  const k = await crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["decrypt"]);
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64u(iv) }, k, data));
  } catch {
    throw new Error("file_tampered");
  }
}
