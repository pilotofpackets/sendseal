/** Einheitliche Antworten und Fehler der Admin-API: { ok: false, error, message? } */
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

export function apiError(c: Context, status: ContentfulStatusCode, code: string, message?: string): Response {
  return c.json({ ok: false, error: code, ...(message ? { message } : {}) }, status);
}

const MAX_BODY_BYTES = 64 * 1024;

/** Liest einen JSON-Body (standardmäßig höchstens 64 KB) als Objekt. */
export async function readJson(c: Context, maxBytes = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (text.length > maxBytes) throw new ApiError(413, "too_large");
  if (text.trim() === "") return {};
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new ApiError(400, "invalid_json");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ApiError(400, "invalid_json", "Objekt erwartet.");
  return v as Record<string, unknown>;
}
