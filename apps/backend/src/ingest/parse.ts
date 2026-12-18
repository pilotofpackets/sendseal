/**
 * Liest den Request-Body ein: urlencoded, multipart oder JSON.
 * Größe wird beim Lesen begrenzt, nicht nur über Content-Length.
 */
import type { FieldValue } from "@sendseal/shared";
import { IngestError } from "./errors.js";
import { LIMITS } from "./limits.js";

export type RawFields = Map<string, string[]>;

export async function readBodyLimited(req: Request, max: number): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > max) throw new IngestError("payload_too_large", 413);
  if (!req.body) return new Uint8Array(0);

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new IngestError("payload_too_large", 413);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export async function parseFields(req: Request): Promise<{ fields: RawFields; isJson: boolean }> {
  const rawType = req.headers.get("content-type") ?? "";
  const type = rawType.toLowerCase();
  const body = await readBodyLimited(req, LIMITS.maxBodyBytes);
  const fields: RawFields = new Map();

  if (type.startsWith("application/json")) {
    let data: unknown;
    try {
      data = JSON.parse(new TextDecoder().decode(body));
    } catch {
      throw new IngestError("invalid_body", 400);
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new IngestError("invalid_body", 400);
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      const values = (Array.isArray(v) ? v : [v])
        .filter((x) => x !== null && x !== undefined)
        .map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x)));
      add(fields, k, values);
    }
    return { fields, isJson: true };
  }

  if (type.startsWith("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(new TextDecoder().decode(body));
    for (const [k, v] of params) add(fields, k, [v]);
    return { fields, isJson: false };
  }

  if (type.startsWith("multipart/form-data")) {
    let form: FormData;
    try {
      // Original-Header verwenden: die Boundary ist case-sensitiv
      form = await new Response(body, { headers: { "content-type": rawType } }).formData();
    } catch {
      throw new IngestError("invalid_body", 400);
    }
    for (const [k, v] of form) {
      // Datei-Uploads kommen erst mit R2 (Meilenstein 3)
      add(fields, k, [typeof v === "string" ? v : `[Datei „${v.name}" ignoriert]`]);
    }
    return { fields, isJson: false };
  }

  throw new IngestError("unsupported_media_type", 415);
}

function add(fields: RawFields, rawName: string, values: string[]): void {
  const name = rawName.trim().replace(/\[\]$/, "");
  if (!name) return;
  if (name.length > LIMITS.maxFieldNameLength) throw new IngestError("field_too_long", 422);
  const list = fields.get(name) ?? [];
  if (!fields.has(name)) {
    if (fields.size >= LIMITS.maxFields) throw new IngestError("too_many_fields", 422);
    fields.set(name, list);
  }
  for (const v of values) {
    if (list.length >= LIMITS.maxValuesPerField) throw new IngestError("too_many_fields", 422);
    const limit = name === "_envelope" ? LIMITS.maxEnvelopeBytes : LIMITS.maxFieldValueLength;
    if (v.length > limit) throw new IngestError("field_too_long", 422);
    list.push(v);
  }
}

export function first(fields: RawFields, name: string): string | null {
  return fields.get(name)?.[0] ?? null;
}

export function toFieldValue(values: string[]): FieldValue {
  return values.length === 1 ? values[0]! : values;
}
