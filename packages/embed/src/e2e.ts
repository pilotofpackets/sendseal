/**
 * E2E im Browser: Schlüssel holen, Fingerprint prüfen, Felder verschlüsseln, Umschlag bauen.
 */
import { sealFile } from "@sendseal/hpke/file";
import type { MessageFile } from "@sendseal/hpke/format";
import type { SendSealHpke, SendSealPgp } from "./globals.js";

export interface FileRules {
  maxFiles: number;
  maxFileMb: number;
  types: string[];
}

export interface KeyInfo {
  e2e: "off" | "pgp" | "hpke";
  key?: { kid: string; alg: string; publicKey: string; fingerprint: string };
  plainFields?: string[];
  /** Datei-Uploads erlaubt (null = nein) */
  files?: FileRules | null;
}

export interface PickedFile {
  field: string;
  file: File;
}

/** Ausgewählte Dateien aus dem Formular (leere Datei-Felder zählen nicht) */
export function pickedFiles(data: FormData): PickedFile[] {
  const out: PickedFile[] = [];
  data.forEach((value, name) => {
    if (typeof value !== "string" && !(value.size === 0 && value.name === "")) out.push({ field: name.replace(/\[\]$/, ""), file: value });
  });
  return out;
}

/** Prüft Dateien vor dem Upload wie der Server – spart unnötige Uploads und liefert verständliche Fehler. */
export function checkFiles(files: PickedFile[], rules: FileRules | null | undefined): void {
  if (files.length === 0) return;
  if (!rules) throw new E2eError("files_not_allowed");
  if (files.length > rules.maxFiles) throw new E2eError("too_many_files");
  for (const { file } of files) {
    if (file.size > rules.maxFileMb * 1024 * 1024) throw new E2eError("file_too_large");
    const ext = /\.([A-Za-z0-9]{1,10})$/.exec(file.name)?.[1]?.toLowerCase() ?? "";
    if (!rules.types.includes(ext)) throw new E2eError("file_type_not_allowed");
  }
}

const formatSize = (n: number) => (n < 1024 * 1024 ? `${Math.ceil(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`);

export class E2eError extends Error {}

const normalizeFp = (fp: string) => fp.replace(/\s+/g, "").toUpperCase();

const loading = new Map<string, Promise<unknown>>();

/**
 * Lädt ein Krypto-Bundle nach – mit Subresource Integrity: Der Browser führt das Skript nur aus,
 * wenn es exakt dem beim Bauen von embed.js festgeschriebenen Hash entspricht.
 */
export function loadBundle<K extends "__SendSealPGP" | "__SendSealHPKE" | "__SendSealWidget">(
  global: K,
  scriptUrl: string,
  integrity: string,
): Promise<NonNullable<Window[K]>> {
  const ready = window[global];
  if (ready) return Promise.resolve(ready as NonNullable<Window[K]>);
  let p = loading.get(global) as Promise<NonNullable<Window[K]>> | undefined;
  if (!p) {
    p = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = scriptUrl;
      s.integrity = integrity;
      s.crossOrigin = "anonymous";
      s.async = true;
      s.onload = () => {
        const api = window[global];
        if (api) resolve(api as NonNullable<Window[K]>);
        else reject(new E2eError("internal_error"));
      };
      s.onerror = () => {
        loading.delete(global);
        reject(new E2eError("internal_error"));
      };
      document.head.appendChild(s);
    });
    loading.set(global, p);
  }
  return p;
}

export const loadPgp = (scriptUrl: string, integrity: string): Promise<SendSealPgp> => loadBundle("__SendSealPGP", scriptUrl, integrity);
export const loadHpke = (scriptUrl: string, integrity: string): Promise<SendSealHpke> => loadBundle("__SendSealHPKE", scriptUrl, integrity);

export async function fetchKey(endpoint: string): Promise<KeyInfo> {
  const res = await fetch(`${endpoint.replace(/\/+$/, "")}/key`, { headers: { Accept: "application/json" } });
  if (!res.ok) {
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    throw new E2eError(error ?? "internal_error");
  }
  return (await res.json()) as KeyInfo;
}

/**
 * Darf mit dieser Antwort gesendet werden? Unverschlüsselt nur, wenn der Server das ausdrücklich sagt
 * und die Webseite keinen Fingerprint festgelegt hat (sonst könnte der Server E2E unbemerkt abschalten).
 */
export function assertKeyInfo(info: KeyInfo, pinned: string | undefined): void {
  if (info?.e2e !== "off" && info?.e2e !== "pgp" && info?.e2e !== "hpke") throw new E2eError("internal_error");
  if (info.e2e === "off" && pinned?.trim()) throw new E2eError("key_mismatch");
}

/** Ist ein Feld ein Steuerfeld, das unverschlüsselt mitgehen darf? */
export const isControlField = (name: string) => name.startsWith("_") || name === "cf-turnstile-response";

/** Baut aus den Formularfeldern einen lesbaren Text (wird verschlüsselt). */
export function plaintextFromForm(data: FormData, files: PickedFile[] = []): string {
  const lines = [
    "Neue Nachricht (Ende-zu-Ende-verschlüsselt mit SendSeal)",
    `Seite: ${location.href}`,
    `Zeit: ${new Date().toISOString()}`,
    "",
  ];
  const grouped = new Map<string, string[]>();
  data.forEach((value, name) => {
    if (isControlField(name) || typeof value !== "string" || value.trim() === "") return;
    const list = grouped.get(name) ?? [];
    list.push(value);
    grouped.set(name, list);
  });
  grouped.forEach((values, name) => {
    const v = values.join(", ");
    lines.push(v.includes("\n") ? `${name}:\n${v}\n` : `${name}: ${v}`);
  });
  if (files.length) {
    lines.push("", "Anhänge (einzeln PGP-verschlüsselt, Links in der Benachrichtigung):");
    files.forEach(({ file }, i) => lines.push(`  anhang-${i + 1}.pgp = ${file.name} (${formatSize(file.size)})`));
  }
  return lines.join("\n");
}

/** Felder für den Web-Modus: strukturiert, damit /open/ sie als Tabelle zeigen kann. */
export function messageFromForm(data: FormData, files: MessageFile[] = []): string {
  const fields: [string, string][] = [];
  data.forEach((value, name) => {
    if (isControlField(name) || typeof value !== "string" || value.trim() === "") return;
    fields.push([name, value]);
  });
  return JSON.stringify({ v: 1, page: location.href, time: new Date().toISOString(), fields, ...(files.length ? { files } : {}) });
}

export interface CryptoLoaders {
  pgp: () => Promise<SendSealPgp>;
  hpke: () => Promise<SendSealHpke>;
}

/** Form-ID aus dem Endpunkt …/f/<id> – Teil der HPKE-Bindung (info). */
function formIdOf(endpoint: string): string {
  const id = new URL(endpoint, location.href).pathname.split("/").filter(Boolean).pop();
  if (!id) throw new E2eError("internal_error");
  return decodeURIComponent(id);
}

export async function buildEncryptedBody(
  form: HTMLFormElement,
  endpoint: string,
  info: KeyInfo,
  crypto: CryptoLoaders,
): Promise<FormData> {
  const key = info.key;
  const mode = info.e2e;
  if (!key || mode === "off" || key.alg !== (mode === "pgp" ? "pgp" : "hpke-x25519-aes256gcm")) {
    throw new E2eError("e2e_required");
  }

  const data = new FormData(form);
  const files = pickedFiles(data);
  checkFiles(files, info.files);
  /** verschlüsselte Dateien in Upload-Reihenfolge */
  const sealed: Blob[] = [];
  let ct: string;
  // Fingerprint selbst berechnen – der Angabe des Servers wird nicht blind vertraut
  const check = (actual: string) => {
    const pinned = form.dataset.fingerprint;
    if (pinned && normalizeFp(pinned) !== actual) throw new E2eError("key_mismatch");
    if (normalizeFp(key.fingerprint) !== actual) throw new E2eError("key_mismatch");
    if (!pinned) console.warn("SendSeal: data-fingerprint fehlt – empfohlen:", actual);
  };
  if (mode === "pgp") {
    const pgp = await crypto.pgp();
    check(await pgp.fingerprint(key.publicKey));
    ct = await pgp.encrypt(key.publicKey, plaintextFromForm(data, files));
    for (const { file } of files) {
      sealed.push(new Blob([await pgp.encryptFile(key.publicKey, new Uint8Array(await file.arrayBuffer()), file.name)]));
    }
  } else {
    const hpke = await crypto.hpke();
    check(await hpke.fingerprint(key.publicKey));
    // Jede Datei mit eigenem Zufallsschlüssel; Schlüssel und Name reisen im HPKE-Chiffretext
    const meta: MessageFile[] = [];
    for (const { field, file } of files) {
      const s = await sealFile(new Uint8Array(await file.arrayBuffer()));
      sealed.push(new Blob([s.data]));
      meta.push({ field, name: file.name, type: file.type, size: file.size, key: s.key, iv: s.iv });
    }
    ct = await hpke.seal(key.publicKey, messageFromForm(data, meta), `sendseal/v1/${formIdOf(endpoint)}/${key.kid}`);
  }

  const plain: Record<string, string> = {};
  for (const name of info.plainFields ?? []) {
    const v = data.get(name);
    if (typeof v === "string" && v.trim() !== "") plain[name] = v;
  }

  const body = new FormData();
  data.forEach((value, name) => {
    if (isControlField(name) && typeof value === "string") body.append(name, value);
  });
  body.set("_envelope", JSON.stringify({ v: 1, alg: key.alg, kid: key.kid, ct, ...(Object.keys(plain).length ? { plain } : {}) }));
  sealed.forEach((blob, i) => body.append("_file", blob, `anhang-${i + 1}.${mode === "pgp" ? "pgp" : "bin"}`));
  return body;
}
