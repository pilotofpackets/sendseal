/**
 * Stand des Datenbankschemas für den Hinweis im Dashboard (GET /api/me → schema).
 *
 * Wrangler merkt sich angewendete Migrationen in der Tabelle d1_migrations. Der Code kennt die neueste
 * Migration, die er braucht. Liegt die Datenbank dahinter, wurde ein Update ohne Migrationen deployt
 * (pnpm run deploy macht beides, docs/setup.md Abschnitt 5).
 */

/** Neueste Migration, die dieser Code erwartet. tools/test prüft, dass sie zur letzten Datei passt. */
export const EXPECTED_MIGRATION = "0008_delivery_failures.sql";

export type SchemaState = "ok" | "behind" | "ahead" | "unknown";

export interface SchemaStatus {
  state: SchemaState;
  /** zuletzt angewendete Migration, null wenn unbekannt */
  current: string | null;
  expected: string;
}

const CACHE_MS = 60_000;
let cached: { at: number; value: SchemaStatus } | null = null;

/** Nur die Nummer vergleichen: 0006_form_filters.sql → 6 */
const number = (name: string): number => Number.parseInt(name, 10);

export function compareSchema(current: string | null, expected = EXPECTED_MIGRATION): SchemaStatus {
  if (!current || Number.isNaN(number(current))) return { state: "unknown", current, expected };
  const diff = number(current) - number(expected);
  return { state: diff === 0 ? "ok" : diff < 0 ? "behind" : "ahead", current, expected };
}

export async function schemaStatus(db: D1Database): Promise<SchemaStatus> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  let current: string | null = null;
  try {
    const row = await db.prepare("SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1").first<{ name: string }>();
    current = row?.name ?? null;
  } catch {
    // Tabelle fehlt: Schema wurde nicht mit wrangler d1 migrations angelegt
  }
  const value = compareSchema(current);
  // Nur einen guten Stand merken – nach dem Nachholen der Migrationen verschwindet der Hinweis sofort
  if (value.state === "ok") cached = { at: Date.now(), value };
  return value;
}
