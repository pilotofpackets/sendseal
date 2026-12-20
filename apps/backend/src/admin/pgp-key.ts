/** OpenPGP-Schlüssel prüfen (Leser in @sendseal/shared, hier nur die Fehler als ApiError). */
import { KeyError, parsePgpPublicKey, type PublicKeyInfo } from "@sendseal/shared";
import { ApiError } from "./http.js";

export type { PublicKeyInfo };

export async function parsePublicKey(input: string): Promise<PublicKeyInfo> {
  return keyApiError(() => parsePgpPublicKey(input));
}

/** KeyError → 400 mit dem Code des Schlüsselfehlers */
export async function keyApiError<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof KeyError) throw new ApiError(400, err.code, err.message);
    throw err;
  }
}
