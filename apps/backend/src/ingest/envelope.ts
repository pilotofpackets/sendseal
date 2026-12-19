/**
 * Prüft den E2E-Umschlag (docs/konzept.md, Abschnitt 6.3).
 * Der Server kann den Inhalt nicht lesen – er prüft nur Form und Herkunft des Umschlags.
 */
import { CIPHERTEXT_PATTERN, encodeOpenPayload, HPKE_ALG } from "@sendseal/hpke/format";
import type { Envelope, FormConfig, SubmissionFile } from "@sendseal/shared";
import { IngestError } from "./errors.js";
import { cleanHeader } from "./fields.js";
import { LIMITS } from "./limits.js";

const PGP_HEADER = "-----BEGIN PGP MESSAGE-----";
const PGP_FOOTER = "-----END PGP MESSAGE-----";

export function parseEnvelope(form: FormConfig, raw: string | null): Envelope {
  if (!raw) throw new IngestError("e2e_required", 400);
  const alg = form.e2eMode === "pgp" ? "pgp" : HPKE_ALG;

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new IngestError("invalid_envelope", 400);
  }
  if (!data || typeof data !== "object") throw new IngestError("invalid_envelope", 400);
  const env = data as Record<string, unknown>;

  // Nur die Art, die das Formular gerade verlangt, und nur für einen aktiven Schlüssel dieser Art
  if (env.v !== 1 || env.alg !== alg) throw new IngestError("invalid_envelope", 400);
  const kid = typeof env.kid === "string" ? env.kid : "";
  if (!form.keys.some((k) => k.id === kid && k.alg === alg)) throw new IngestError("invalid_envelope", 400);

  const ct = typeof env.ct === "string" ? env.ct.trim() : "";
  const shapeOk = alg === "pgp" ? ct.startsWith(PGP_HEADER) && ct.endsWith(PGP_FOOTER) : CIPHERTEXT_PATTERN.test(ct);
  if (!shapeOk || ct.length > LIMITS.maxEnvelopeBytes) throw new IngestError("invalid_envelope", 400);

  // Nur ausdrücklich freigegebene Klartext-Felder
  const plain: Record<string, string> = {};
  if (env.plain !== undefined) {
    if (!env.plain || typeof env.plain !== "object" || Array.isArray(env.plain)) {
      throw new IngestError("invalid_envelope", 400);
    }
    for (const [name, value] of Object.entries(env.plain as Record<string, unknown>)) {
      if (!form.e2ePlainFields.includes(name) || typeof value !== "string") {
        throw new IngestError("invalid_envelope", 400);
      }
      const cleaned = cleanHeader(value, LIMITS.maxFieldValueLength);
      if (cleaned) plain[name] = cleaned;
    }
  }

  return { v: 1, alg, kid, ct, ...(Object.keys(plain).length > 0 ? { plain } : {}) };
}

/**
 * E2E-Web-Modus: Link „Nachricht öffnen“. Der Chiffretext steht im #-Teil – Browser schicken ihn nie an einen Server,
 * auch nicht an SendSeal. Entschlüsselt wird auf /open/ mit dem privaten Schlüssel des Empfängers.
 */
export function openUrlFor(
  base: string,
  form: FormConfig,
  envelope: Envelope,
  receivedAt: string,
  files: SubmissionFile[] = [],
): string | null {
  if (envelope.alg !== HPKE_ALG) return null;
  const key = form.keys.find((k) => k.id === envelope.kid);
  const payload = encodeOpenPayload({
    v: 1,
    f: form.id,
    n: form.name,
    k: envelope.kid,
    ...(key ? { fp: key.fingerprint } : {}),
    ct: envelope.ct,
    t: receivedAt,
    ...(envelope.plain ? { p: envelope.plain } : {}),
    // Anhänge: nur Pfad (gleiche Origin wie /open/), Größe und letzter Tag
    ...(files.length ? { a: files.map((f) => [new URL(f.url).pathname + new URL(f.url).search, f.size, f.expiresOn] as [string, number, string]) } : {}),
  });
  return `${base.replace(/\/+$/, "")}/open/#${payload}`;
}
