/**
 * Prüft den E2E-Umschlag (docs/konzept.md, Abschnitt 6.3).
 * Der Server kann den Inhalt nicht lesen – er prüft nur Form und Herkunft des Umschlags.
 */
import type { Envelope, FormConfig } from "@sendseal/shared";
import { IngestError } from "./errors.js";
import { cleanHeader } from "./fields.js";
import { LIMITS } from "./limits.js";

const PGP_HEADER = "-----BEGIN PGP MESSAGE-----";
const PGP_FOOTER = "-----END PGP MESSAGE-----";

export function parseEnvelope(form: FormConfig, raw: string | null): Envelope {
  if (!raw) throw new IngestError("e2e_required", 400);
  if (form.e2eMode === "hpke") throw new IngestError("e2e_required", 501, "HPKE folgt in Meilenstein 2");

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new IngestError("invalid_envelope", 400);
  }
  if (!data || typeof data !== "object") throw new IngestError("invalid_envelope", 400);
  const env = data as Record<string, unknown>;

  if (env.v !== 1 || env.alg !== "pgp") throw new IngestError("invalid_envelope", 400);
  const kid = typeof env.kid === "string" ? env.kid : "";
  if (!form.keys.some((k) => k.id === kid && k.alg === "pgp")) throw new IngestError("invalid_envelope", 400);

  const ct = typeof env.ct === "string" ? env.ct.trim() : "";
  if (!ct.startsWith(PGP_HEADER) || !ct.endsWith(PGP_FOOTER) || ct.length > LIMITS.maxEnvelopeBytes) {
    throw new IngestError("invalid_envelope", 400);
  }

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

  return { v: 1, alg: "pgp", kid, ct, ...(Object.keys(plain).length > 0 ? { plain } : {}) };
}
