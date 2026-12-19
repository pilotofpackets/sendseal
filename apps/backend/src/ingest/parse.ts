/**
 * Liest den Request-Body ein: urlencoded, multipart oder JSON.
 * Größe wird beim Lesen begrenzt, nicht nur über Content-Length.
 */
import type { FieldValue } from "@sendseal/shared";
import { IngestError } from "./errors.js";
import { LIMITS } from "./limits.js";

export type RawFields = Map<string, string[]>;

/** Hochgeladene Datei: Name des Formularfelds und die Datei selbst. */
export interface RawFile {
  field: string;
  file: File;
}

export interface ParseOptions {
  /** höchstens so viele Bytes Body (mit Dateien) */
  maxBody: number;
  /** Dateien annehmen statt ignorieren (Formular hat Datei-Uploads) */
  acceptFiles: boolean;
}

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

export async function parseFields(
  req: Request,
  opts: ParseOptions = { maxBody: LIMITS.maxBodyBytes, acceptFiles: false },
): Promise<{ fields: RawFields; files: RawFile[]; isJson: boolean }> {
  const rawType = req.headers.get("content-type") ?? "";
  const type = rawType.toLowerCase();
  const isMultipart = type.startsWith("multipart/form-data");
  // Nur multipart kann Dateien tragen – alles andere bleibt bei der kleinen Grenze
  const body = await readBodyLimited(req, isMultipart && opts.acceptFiles ? opts.maxBody : LIMITS.maxBodyBytes);
  const fields: RawFields = new Map();
  const files: RawFile[] = [];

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
    return { fields, files, isJson: true };
  }

  if (type.startsWith("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(new TextDecoder().decode(body));
    for (const [k, v] of params) add(fields, k, [v]);
    return { fields, files, isJson: false };
  }

  if (isMultipart) {
    let form: FormData;
    try {
      // Original-Header verwenden: die Boundary ist case-sensitiv
      form = await new Response(body, { headers: { "content-type": rawType } }).formData();
    } catch {
      throw new IngestError("invalid_body", 400);
    }
    for (const [k, v] of form) {
      if (typeof v === "string") {
        add(fields, k, [v]);
        continue;
      }
      // Leeres Datei-Feld (nichts ausgewählt) schicken Browser trotzdem mit
      if (v.size === 0 && v.name === "") continue;
      if (opts.acceptFiles) {
        if (files.length >= LIMITS.maxFileParts) throw new IngestError("too_many_files", 422);
        files.push({ field: k.trim().replace(/\[\]$/, ""), file: v });
      } else {
        add(fields, k, [`[Datei „${v.name}“ ignoriert – dieses Formular nimmt keine Dateien an]`]);
      }
    }
    return { fields, files, isJson: false };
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
