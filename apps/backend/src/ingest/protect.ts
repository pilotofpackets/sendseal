/**
 * Schutzmaßnahmen (docs/konzept.md, Abschnitt 5.1).
 *
 * Echte Fehler (Origin, Rate Limit, Turnstile) bekommen eine Fehlermeldung, damit Menschen
 * es noch einmal versuchen können. Bot-Merkmale (Honeypot, zu schnell) werden still verworfen:
 * Der Bot bekommt „ok", die Nachricht wird aber nicht zugestellt.
 */
import { sha256Hex, type FormConfig } from "@sendseal/shared";
import type { Env } from "../env.js";
import { isLocalDev } from "../dev.js";
import { IngestError } from "./errors.js";
import { isOriginAllowed, toOrigin } from "./respond.js";

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** Offizieller Cloudflare-Testschlüssel „besteht immer". */
const TURNSTILE_TEST_PASS = "1x0000000000000000000000000000000AA";
/** Mindestzeit zwischen Laden des Formulars (embed.js setzt _ts) und Absenden. */
const MIN_FILL_MS = 2_000;

/** Origin-Header, ersatzweise der Referer. */
export function requestOrigin(req: Request): string | null {
  return toOrigin(req.headers.get("origin")) ?? toOrigin(req.headers.get("referer"));
}

/** Eigene Adressen, auf denen die gehostete Formularseite (/f/<id>) läuft – leer, wenn sie ausgeschaltet ist */
function hostedOrigins(form: FormConfig, req: Request, publicBase?: string): string[] {
  if (!form.ui.hostedPage) return [];
  return [new URL(req.url).origin, toOrigin(publicBase ?? null)].filter((o): o is string => Boolean(o));
}

export function checkOrigin(form: FormConfig, req: Request, publicBase?: string): void {
  const origin = requestOrigin(req);
  if (origin && hostedOrigins(form, req, publicBase).includes(origin)) return;
  if (!isOriginAllowed(form, origin)) {
    throw new IngestError("origin_not_allowed", 403);
  }
}

/** IPv6-Anschlüsse bekommen meist ein ganzes /64 – sonst hätte jede Adresse daraus ihr eigenes Limit */
export function rateLimitIp(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail = ""] = ip.toLowerCase().split("::");
  const a = head.split(":").filter(Boolean);
  const b = tail.split(":").filter(Boolean);
  if (ip.includes("::")) while (a.length + b.length < 8) a.push("0");
  return `${[...a, ...b].slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * Rate Limit über die Workers-Rate-Limiting-Bindings (optional, siehe wrangler.toml):
 *   RL_IP   – pro IP und Formular
 *   RL_FORM – pro Formular insgesamt
 * Erst die IP, dann das Formular: Sonst könnte ein einzelner Absender das Kontingent des ganzen Formulars verbrauchen.
 * Die IP wird nur gehasht als Schlüssel verwendet und nirgends gespeichert.
 */
export async function checkRateLimit(env: Env, form: FormConfig, req: Request): Promise<void> {
  if (env.RL_IP) {
    const ip = rateLimitIp(req.headers.get("cf-connecting-ip") ?? "unknown");
    const ipKey = (await sha256Hex(`${form.id}:${ip}`)).slice(0, 32);
    const { success } = await env.RL_IP.limit({ key: `ip:${ipKey}` });
    if (!success) throw new IngestError("rate_limited", 429);
  }
  if (env.RL_FORM) {
    const { success } = await env.RL_FORM.limit({ key: `form:${form.id}` });
    if (!success) throw new IngestError("rate_limited", 429);
  }
}

export type SpamReason = "honeypot" | "too_fast";

export function detectBot(honeypot: string | null, timestamp: string | null, now = Date.now()): SpamReason | null {
  if (honeypot && honeypot.trim() !== "") return "honeypot";
  if (timestamp) {
    const ts = Number(timestamp);
    // nur plausible Werte auswerten; manipulierte Werte werden ignoriert
    if (Number.isFinite(ts) && ts > now - 86_400_000 && ts <= now && now - ts < MIN_FILL_MS) {
      return "too_fast";
    }
  }
  return null;
}

export function turnstileRequired(form: FormConfig): boolean {
  // Bei E2E kann der Server den Inhalt nicht prüfen, daher ist Turnstile dort Pflicht.
  return form.turnstileRequired || form.e2eMode !== "off";
}

interface SiteverifyResponse {
  success: boolean;
  "error-codes"?: string[];
  hostname?: string;
}

export async function verifyTurnstile(env: Env, form: FormConfig, token: string | null, req: Request): Promise<void> {
  if (!turnstileRequired(form)) return;
  if (!env.TURNSTILE_SECRET) {
    console.error("turnstile_secret_missing", form.id);
    throw new IngestError("turnstile_failed", 503);
  }
  if (!token || token.length > 2048) throw new IngestError("turnstile_failed", 403);
  // Lokale Entwicklung: mit dem Testschlüssel (besteht ohnehin immer) ohne Netzwerkaufruf
  if (env.TURNSTILE_SECRET === TURNSTILE_TEST_PASS && isLocalDev(env, req.url)) return;

  const body = new FormData();
  body.append("secret", env.TURNSTILE_SECRET);
  body.append("response", token);
  const ip = req.headers.get("cf-connecting-ip");
  if (ip) body.append("remoteip", ip);

  let result: SiteverifyResponse;
  try {
    const res = await fetch(TURNSTILE_VERIFY_URL, { method: "POST", body });
    result = (await res.json()) as SiteverifyResponse;
  } catch (err) {
    console.error("turnstile_unreachable", err instanceof Error ? err.message : String(err));
    throw new IngestError("turnstile_failed", 503);
  }
  if (!result.success) throw new IngestError("turnstile_failed", 403);

  // Token muss von einer erlaubten Seite stammen (falls eine Allowlist gesetzt ist) – oder von der gehosteten Seite
  if (form.allowedOrigins.length > 0 && result.hostname) {
    const hosts = [...form.allowedOrigins.map((o) => toOrigin(o)), ...hostedOrigins(form, req, env.PUBLIC_BASE_URL)].filter(Boolean).map((o) => new URL(o!).hostname);
    if (!hosts.includes(result.hostname)) throw new IngestError("turnstile_failed", 403);
  }
}
