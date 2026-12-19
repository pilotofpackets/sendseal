/**
 * Lädt die Konfiguration eines Formulars.
 *
 * Drei Ebenen, um D1-Lesezugriffe gegen Null zu drücken (docs/anforderungen.md, Free-Tier):
 *   1. Arbeitsspeicher des Isolates (kurz, kostenlos)
 *   2. KV (FORMS_CACHE, TTL konfigurierbar)
 *   3. D1 (nur bei Cache-Miss)
 *
 * Kanal-Konfigurationen bleiben auch im Cache verschlüsselt.
 * Nicht gefundene Formulare werden nur im Arbeitsspeicher gemerkt,
 * damit zufällige IDs keine KV-Schreibzugriffe verbrauchen (Free-Tier: 1.000/Tag).
 */
import { readFileSettings, readFilters, readUiSettings, type ChannelRef, type ChannelType, type E2eMode, type FormConfig, type FormKey, type KeyAlg, type RouteConfig } from "@sendseal/shared";
import type { Env } from "../env.js";

const FORM_ID_PATTERN = /^[0-9A-Za-z_-]{8,64}$/;
// Version hochzählen, sobald sich FormConfig ändert: alte Cache-Einträge (ohne neue Felder) werden dann
// nach einem Update nicht mehr gelesen und laufen über ihre TTL aus. v2: files (v0.29), ui (v0.30); v3: filters (v0.31).
const KV_PREFIX = "form:v3:";
const MEMORY_TTL_MS = 30_000;
const MEMORY_MAX_ENTRIES = 500;
const DEFAULT_KV_TTL_S = 3600;

type MemoryEntry = { value: FormConfig | null; expires: number };
const memory = new Map<string, MemoryEntry>();

export function isValidFormId(id: string): boolean {
  return FORM_ID_PATTERN.test(id);
}

export function formCacheKey(id: string): string {
  return KV_PREFIX + id;
}

export async function loadFormConfig(env: Env, id: string): Promise<FormConfig | null> {
  if (!isValidFormId(id)) return null;

  const now = Date.now();
  const hit = memory.get(id);
  if (hit && hit.expires > now) return hit.value;

  const cached = await env.FORMS_CACHE.get<FormConfig>(formCacheKey(id), { type: "json", cacheTtl: 60 });
  if (cached) {
    remember(id, cached, now);
    return cached;
  }

  const fresh = await loadFromD1(env.DB, id);
  remember(id, fresh, now);
  if (fresh) {
    const ttl = Number(env.FORM_CACHE_TTL) || DEFAULT_KV_TTL_S;
    await env.FORMS_CACHE.put(formCacheKey(id), JSON.stringify(fresh), { expirationTtl: Math.max(60, ttl) });
  }
  return fresh;
}

/** Nach Änderungen an Form, Routen, Kanälen oder Schlüsseln aufrufen. */
export async function invalidateFormConfig(env: Env, id: string): Promise<void> {
  memory.delete(id);
  await env.FORMS_CACHE.delete(formCacheKey(id));
}

function remember(id: string, value: FormConfig | null, now: number): void {
  if (memory.size >= MEMORY_MAX_ENTRIES) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) memory.delete(oldest);
  }
  memory.set(id, { value, expires: now + MEMORY_TTL_MS });
}

interface FormRow {
  id: string;
  user_id: string;
  name: string;
  is_active: number;
  redirect_url: string | null;
  allowed_origins: string;
  turnstile_required: number;
  e2e_mode: E2eMode;
  e2e_plain_fields: string;
  file_settings: string | null;
  ui_settings: string | null;
  filters: string | null;
}

interface RouteRow {
  route_id: string;
  position: number;
  template: string | null;
  condition: string | null;
  c_id: string;
  c_type: ChannelType;
  c_label: string;
  c_config: string;
  c_verified_at: string | null;
  f_id: string | null;
  f_type: ChannelType | null;
  f_label: string | null;
  f_config: string | null;
  f_verified_at: string | null;
}

interface KeyRow {
  id: string;
  alg: KeyAlg;
  public_key: string;
  fingerprint: string;
}

async function loadFromD1(db: D1Database, id: string): Promise<FormConfig | null> {
  const [formRes, routeRes, keyRes] = await db.batch([
    db
      .prepare(
        `SELECT id, user_id, name, is_active, redirect_url, allowed_origins,
                turnstile_required, e2e_mode, e2e_plain_fields, file_settings, ui_settings, filters
           FROM forms WHERE id = ?1`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT r.id AS route_id, r.position, r.template, r.condition,
                c.id AS c_id, c.type AS c_type, c.label AS c_label,
                c.config_encrypted AS c_config, c.verified_at AS c_verified_at,
                f.id AS f_id, f.type AS f_type, f.label AS f_label,
                f.config_encrypted AS f_config, f.verified_at AS f_verified_at
           FROM form_routes r
           JOIN channels c ON c.id = r.channel_id
           LEFT JOIN channels f ON f.id = r.fallback_channel_id
          WHERE r.form_id = ?1
          ORDER BY r.position, r.id`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT id, alg, public_key, fingerprint
           FROM form_keys WHERE form_id = ?1 AND active = 1
          ORDER BY created_at DESC`,
      )
      .bind(id),
  ]);

  const form = (formRes?.results as FormRow[] | undefined)?.[0];
  if (!form) return null;

  const routes: RouteConfig[] = ((routeRes?.results ?? []) as RouteRow[]).map((r) => ({
    id: r.route_id,
    position: r.position,
    template: r.template,
    condition: r.condition,
    channel: channelRef(r.c_id, r.c_type, r.c_label, r.c_config, r.c_verified_at),
    fallback:
      r.f_id && r.f_type && r.f_label !== null && r.f_config
        ? channelRef(r.f_id, r.f_type, r.f_label, r.f_config, r.f_verified_at)
        : null,
  }));

  const keys: FormKey[] = ((keyRes?.results ?? []) as KeyRow[]).map((k) => ({
    id: k.id,
    alg: k.alg,
    publicKey: k.public_key,
    fingerprint: k.fingerprint,
  }));

  return {
    id: form.id,
    userId: form.user_id,
    name: form.name,
    isActive: form.is_active === 1,
    redirectUrl: form.redirect_url,
    allowedOrigins: parseStringArray(form.allowed_origins),
    turnstileRequired: form.turnstile_required === 1,
    e2eMode: form.e2e_mode,
    e2ePlainFields: parseStringArray(form.e2e_plain_fields),
    files: readFileSettings(form.file_settings),
    ui: readUiSettings(form.ui_settings),
    filters: readFilters(form.filters),
    routes,
    keys,
  };
}

function channelRef(
  id: string,
  type: ChannelType,
  label: string,
  configEncrypted: string,
  verifiedAt: string | null,
): ChannelRef {
  return { id, type, label, configEncrypted, verified: verifiedAt !== null };
}

function parseStringArray(json: string): string[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
