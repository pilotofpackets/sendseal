/** Web-Schlüssel (HPKE, X25519) prüfen (in @sendseal/shared, hier nur die Fehler als ApiError). */
import { HPKE_ALG, algForMode, parseHpkePublicKey as parse, type HpkePublicKey } from "@sendseal/shared";
import { keyApiError } from "./pgp-key.js";

export { HPKE_ALG, algForMode, type HpkePublicKey };

export async function parseHpkePublicKey(input: string): Promise<HpkePublicKey> {
  return keyApiError(() => parse(input));
}
