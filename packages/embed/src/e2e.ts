/**
 * E2E im Browser: Schlüssel holen, Fingerprint prüfen, Felder verschlüsseln, Umschlag bauen.
 */
import type { SendSealPgp } from "./globals.js";

export interface KeyInfo {
  e2e: "off" | "pgp" | "hpke";
  key?: { kid: string; alg: string; publicKey: string; fingerprint: string };
  plainFields?: string[];
}

export class E2eError extends Error {}

const normalizeFp = (fp: string) => fp.replace(/\s+/g, "").toUpperCase();

let pgpLoading: Promise<SendSealPgp> | null = null;

/**
 * Lädt openpgp nach – mit Subresource Integrity: Der Browser führt das Skript nur aus,
 * wenn es exakt dem beim Bauen von embed.js festgeschriebenen Hash entspricht.
 */
export function loadPgp(scriptUrl: string, integrity: string): Promise<SendSealPgp> {
  if (window.__SendSealPGP) return Promise.resolve(window.__SendSealPGP);
  pgpLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = scriptUrl;
    s.integrity = integrity;
    s.crossOrigin = "anonymous";
    s.async = true;
    s.onload = () => (window.__SendSealPGP ? resolve(window.__SendSealPGP) : reject(new E2eError("internal_error")));
    s.onerror = () => {
      pgpLoading = null;
      reject(new E2eError("internal_error"));
    };
    document.head.appendChild(s);
  });
  return pgpLoading;
}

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

export async function buildEncryptedBody(
  form: HTMLFormElement,
  info: KeyInfo,
  pgp: SendSealPgp,
): Promise<FormData> {
  if (info.e2e !== "pgp" || !info.key || info.key.alg !== "pgp") throw new E2eError("e2e_required");

  // Fingerprint selbst berechnen – der Angabe des Servers wird nicht blind vertraut
  const actual = await pgp.fingerprint(info.key.publicKey);
  const pinned = form.dataset.fingerprint;
  if (pinned && normalizeFp(pinned) !== actual) throw new E2eError("key_mismatch");
  if (!pinned) console.warn("SendSeal: data-fingerprint fehlt – empfohlen:", actual);

  const data = new FormData(form);
  const ct = await pgp.encrypt(info.key.publicKey, plaintextFromForm(data));

  const plain: Record<string, string> = {};
  for (const name of info.plainFields ?? []) {
    const v = data.get(name);
    if (typeof v === "string" && v.trim() !== "") plain[name] = v;
  }

  const body = new FormData();
  data.forEach((value, name) => {
    if (isControlField(name) && typeof value === "string") body.append(name, value);
  });
  body.set("_envelope", JSON.stringify({ v: 1, alg: "pgp", kid: info.key.kid, ct, ...(Object.keys(plain).length ? { plain } : {}) }));
  return body;
}
