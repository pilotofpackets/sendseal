/**
 * E2E im Browser: Schlüssel holen, Fingerprint prüfen, Felder verschlüsseln, Umschlag bauen.
 */
import type { SendSealHpke, SendSealPgp } from "./globals.js";

export interface KeyInfo {
  e2e: "off" | "pgp" | "hpke";
  key?: { kid: string; alg: string; publicKey: string; fingerprint: string };
  plainFields?: string[];
}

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
  if (!res.ok) throw new E2eError("not_found");
  return (await res.json()) as KeyInfo;
}

/** Ist ein Feld ein Steuerfeld, das unverschlüsselt mitgehen darf? */
export const isControlField = (name: string) => name.startsWith("_") || name === "cf-turnstile-response";

/** Baut aus den Formularfeldern einen lesbaren Text (wird verschlüsselt). */
export function plaintextFromForm(data: FormData): string {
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
  return lines.join("\n");
}

/** Felder für den Web-Modus: strukturiert, damit /open/ sie als Tabelle zeigen kann. */
export function messageFromForm(data: FormData): string {
  const fields: [string, string][] = [];
  data.forEach((value, name) => {
    if (isControlField(name) || typeof value !== "string" || value.trim() === "") return;
    fields.push([name, value]);
  });
  return JSON.stringify({ v: 1, page: location.href, time: new Date().toISOString(), fields });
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
    ct = await pgp.encrypt(key.publicKey, plaintextFromForm(data));
  } else {
    const hpke = await crypto.hpke();
    check(await hpke.fingerprint(key.publicKey));
    ct = await hpke.seal(key.publicKey, messageFromForm(data), `sendseal/v1/${formIdOf(endpoint)}/${key.kid}`);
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
  return body;
}
