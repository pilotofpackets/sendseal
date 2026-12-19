/** Dünne Hülle um die Wrangler-CLI (D1 und KV), lokal oder remote. */
import { spawnSync } from "node:child_process";
import { FORM_CACHE_PREFIX } from "@sendseal/shared";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DB_NAME = process.env.SENDSEAL_DB ?? "sendseal";

export interface Target {
  remote: boolean;
}

function wrangler(args: string[]): string {
  const res = spawnSync("pnpm", ["--silent", "--filter", "@sendseal/backend", "exec", "wrangler", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.status !== 0) {
    throw new Error(`wrangler ${args.slice(0, 3).join(" ")} fehlgeschlagen:\n${res.stderr || res.stdout}`);
  }
  return res.stdout;
}

/** Führt SQL aus und liefert die Zeilen der letzten Anweisung. */
export function d1<T = Record<string, unknown>>(target: Target, sql: string): T[] {
  const out = wrangler(["d1", "execute", DB_NAME, target.remote ? "--remote" : "--local", "--json", "--command", sql]);
  const start = out.indexOf("[");
  const parsed = JSON.parse(out.slice(start)) as { results?: T[] }[];
  return parsed.at(-1)?.results ?? [];
}

export function invalidateForm(target: Target, formId: string): void {
  try {
    wrangler(["kv", "key", "delete", `${FORM_CACHE_PREFIX}${formId}`, "--binding", "FORMS_CACHE", target.remote ? "--remote" : "--local"]);
  } catch {
    // Schlüssel existiert evtl. noch nicht – unkritisch, der Cache läuft ohnehin nach FORM_CACHE_TTL ab
  }
}

/** SQL-String-Literal (Werte kommen vom Betreiber, trotzdem sauber quoten). */
export const q = (v: string | null | undefined): string => (v === null || v === undefined ? "NULL" : `'${v.replace(/'/g, "''")}'`);
