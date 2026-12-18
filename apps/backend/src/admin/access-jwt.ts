/**
 * Prüft das Cloudflare-Access-JWT (Header Cf-Access-Jwt-Assertion) ohne Abhängigkeiten.
 *
 * - Signatur RS256 gegen die öffentlichen Schlüssel des Teams (https://<team>/cdn-cgi/access/certs)
 * - iss = https://<team>, aud enthält das AUD-Tag der Access-Anwendung
 * - exp / nbf mit 60 s Toleranz
 *
 * Doku: https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
 */
import { fromBase64Url, utf8 } from "@sendseal/shared";

export interface AccessClaims {
  email: string;
  sub: string;
  exp: number;
}

export interface VerifyOptions {
  /** z. B. "meinteam.cloudflareaccess.com" */
  teamDomain: string;
  /** Application Audience (AUD) Tag der Access-Anwendung */
  audience: string;
  fetch?: (input: string) => Promise<Response>;
  now?: number;
}

export class AccessError extends Error {
  override name = "AccessError";
}

const CLOCK_SKEW_S = 60;
const JWKS_TTL_MS = 10 * 60_000;
const JWKS_RETRY_MS = 30_000;

interface Jwk {
  kid?: string;
  kty?: string;
  alg?: string;
  n?: string;
  e?: string;
}

type KeySet = { keys: Map<string, CryptoKey>; fetchedAt: number };
const keySets = new Map<string, KeySet>();

export function normalizeTeamDomain(team: string): string {
  return team
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
}

export async function verifyAccessJwt(token: string, opts: VerifyOptions): Promise<AccessClaims> {
  const team = normalizeTeamDomain(opts.teamDomain);
  const parts = token.split(".");
  if (parts.length !== 3) throw new AccessError("malformed");
  const [h, p, s] = parts as [string, string, string];

  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(utf8.decode(fromBase64Url(h))) as typeof header;
    payload = JSON.parse(utf8.decode(fromBase64Url(p))) as Record<string, unknown>;
  } catch {
    throw new AccessError("malformed");
  }
  if (header.alg !== "RS256" || !header.kid) throw new AccessError("unsupported_alg");

  const key = await findKey(team, header.kid, opts.fetch ?? ((u) => fetch(u)), opts.now ?? Date.now());
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    fromBase64Url(s),
    utf8.encode(`${h}.${p}`),
  );
  if (!valid) throw new AccessError("bad_signature");

  const nowS = Math.floor((opts.now ?? Date.now()) / 1000);
  if (payload.iss !== `https://${team}`) throw new AccessError("bad_issuer");
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(opts.audience)) throw new AccessError("bad_audience");
  if (typeof payload.exp !== "number" || payload.exp + CLOCK_SKEW_S < nowS) throw new AccessError("expired");
  if (typeof payload.nbf === "number" && payload.nbf - CLOCK_SKEW_S > nowS) throw new AccessError("not_yet_valid");
  // Service-Tokens haben keine E-Mail – für das Dashboard nicht zugelassen
  if (typeof payload.email !== "string" || !payload.email.includes("@")) throw new AccessError("no_email");

  return {
    email: payload.email.toLowerCase(),
    sub: typeof payload.sub === "string" ? payload.sub : "",
    exp: payload.exp,
  };
}

async function findKey(
  team: string,
  kid: string,
  fetcher: (input: string) => Promise<Response>,
  now: number,
): Promise<CryptoKey> {
  let set = keySets.get(team);
  const stale = !set || now - set.fetchedAt > JWKS_TTL_MS;
  // unbekannte kid: Schlüssel wurden evtl. rotiert → neu laden (höchstens alle 30 s)
  const unknownKid = set && !set.keys.has(kid) && now - set.fetchedAt > JWKS_RETRY_MS;
  if (stale || unknownKid) {
    set = await loadKeySet(team, fetcher, now);
    keySets.set(team, set);
  }
  const key = set?.keys.get(kid);
  if (!key) throw new AccessError("unknown_kid");
  return key;
}

async function loadKeySet(
  team: string,
  fetcher: (input: string) => Promise<Response>,
  now: number,
): Promise<KeySet> {
  let body: { keys?: Jwk[] };
  try {
    const res = await fetcher(`https://${team}/cdn-cgi/access/certs`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    body = (await res.json()) as { keys?: Jwk[] };
  } catch (err) {
    console.error("access_certs_unreachable", err instanceof Error ? err.message : String(err));
    throw new AccessError("certs_unreachable");
  }
  const keys = new Map<string, CryptoKey>();
  for (const jwk of body.keys ?? []) {
    if (jwk.kty !== "RSA" || !jwk.kid || !jwk.n || !jwk.e) continue;
    keys.set(
      jwk.kid,
      await crypto.subtle.importKey(
        "jwk",
        { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      ),
    );
  }
  return { keys, fetchedAt: now };
}

/** Nur für Tests: Schlüssel-Cache leeren. */
export function clearAccessKeyCache(): void {
  keySets.clear();
}
