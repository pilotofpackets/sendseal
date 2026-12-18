import type { DeliveryResult } from "@sendseal/shared";
import type { ChannelDeps } from "./types.js";

/** Wandelt eine HTTP-Antwort in ein Zustellergebnis um (ohne Antworttext zu loggen). */
export function resultFromResponse(res: Response): DeliveryResult {
  if (res.ok) return { ok: true };
  return {
    ok: false,
    retryable: res.status === 408 || res.status === 429 || res.status >= 500,
    error: `http_${res.status}`,
  };
}

export function resultFromError(err: unknown): DeliveryResult {
  const name = err instanceof Error ? err.name : "";
  return {
    ok: false,
    retryable: true,
    error: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network_error",
  };
}

export async function postJson(deps: ChannelDeps, url: string, body: unknown, headers: Record<string, string> = {}): Promise<DeliveryResult> {
  try {
    const res = await deps.fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(deps.timeoutMs),
    });
    return resultFromResponse(res);
  } catch (err) {
    return resultFromError(err);
  }
}
