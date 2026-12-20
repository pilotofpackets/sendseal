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

export const BACKEND_DIR = resolve(ROOT, "apps/backend");

export interface ExecOptions {
  /** Ausgabe direkt anzeigen statt zurückgeben */
  inherit?: boolean;
  /** zusätzliche Umgebungsvariablen */
  env?: Record<string, string>;
}

/** Führt Wrangler im Backend-Ordner aus (SENDSEAL_WRANGLER: anderes Programm, nur für Tests). */
export function wranglerExec(args: string[], opts: ExecOptions = {}): { ok: boolean; stdout: string; out: string } {
  const fake = process.env.SENDSEAL_WRANGLER;
  const [cmd, argv, cwd] = fake
    ? [fake, args, BACKEND_DIR]
    : ["pnpm", ["--silent", "--filter", "@sendseal/backend", "exec", "wrangler", ...args], ROOT];
  const res = spawnSync(cmd, argv, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", ...opts.env },
    stdio: opts.inherit ? "inherit" : ["ignore", "pipe", "pipe"],
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  return { ok: res.status === 0, stdout: res.stdout ?? "", out: `${res.stdout ?? ""}${res.stderr ?? ""}` };
}

function wrangler(args: string[]): string {
  const res = wranglerExec(args);
  if (!res.ok) throw new Error(`wrangler ${args.slice(0, 3).join(" ")} fehlgeschlagen:\n${res.out}`);
  return res.stdout;
}

/** Führt SQL aus und liefert die Zeilen der letzten Anweisung. */
export function d1<T = Record<string, unknown>>(target: Target, sql: string): T[] {
  const out = wrangler(["d1", "execute", DB_NAME, target.remote ? "--remote" : "--local", "--json", "--command", sql]);
  const start = out.indexOf("[");
  const parsed = JSON.parse(out.slice(start)) as { results?: T[] }[];
  return parsed.at(-1)?.results ?? [];
}

/** Führt eine SQL-Datei aus (mehrere Anweisungen, z. B. aus config:apply). */
export function d1File(target: Target, path: string): void {
  wrangler(["d1", "execute", DB_NAME, target.remote ? "--remote" : "--local", "--yes", "--file", path]);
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
