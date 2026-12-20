/**
 * Update-Hinweis (ab v0.45): Gibt es eine neuere SendSeal-Version als die laufende?
 *
 * Der tägliche Cron fragt die Quelle (Standard: manifest.json im Hauptzweig des Repositorys, siehe
 * updateSource) und legt das Ergebnis in KV ab. Das Dashboard liest nur KV; fehlt der Eintrag, wird
 * einmal direkt gefragt (höchstens 5 Sekunden). Fehler (privates Repository, keine Verbindung) bleiben
 * still: dann gibt es eben keinen Hinweis. Abschalten mit der Variable UPDATE_CHECK = "off".
 */
import { compareVersions, parseVersion, updateSource, VERSION } from "@sendseal/shared";
import type { Env } from "./env.js";

const KV_KEY = "update:latest:v1";
/** so lange gilt ein Ergebnis als frisch */
const FRESH_MS = 12 * 60 * 60 * 1000;
/** nach Fehlern erst so spät wieder fragen */
const RETRY_MS = 3 * 60 * 60 * 1000;

export interface UpdateCheck {
  /** abgefragte Adresse – ändert sich UPDATE_CHECK, gilt das alte Ergebnis nicht mehr */
  source?: string;
  latest: string | null;
  checkedAt: string;
  error: string | null;
}

export interface UpdateStatus {
  current: string;
  latest: string | null;
  newer: boolean;
  changelogUrl: string | null;
  checkedAt: string | null;
  error: string | null;
}

/** Fragt die Quelle direkt. Wirft nie. */
export async function fetchLatest(url: string, fetchFn: typeof fetch = fetch): Promise<UpdateCheck> {
  const checkedAt = new Date().toISOString();
  try {
    const res = await fetchFn(url, {
      headers: { accept: "application/json", "user-agent": `SendSeal/${VERSION} (update check)` },
      signal: AbortSignal.timeout(5000),
    });
    // 404: privates Repository oder falscher Pfad
    if (!res.ok) return { latest: null, checkedAt, error: `http_${res.status}` };
    const data = (await res.json().catch(() => ({}))) as { latest?: unknown };
    const latest = typeof data.latest === "string" && parseVersion(data.latest) ? data.latest.replace(/^v/, "") : null;
    return { latest, checkedAt, error: latest ? null : "invalid_manifest" };
  } catch (err) {
    return { latest: null, checkedAt, error: err instanceof Error && err.name === "TimeoutError" ? "timeout" : "network_error" };
  }
}

/** Liest das letzte Ergebnis aus KV; ist es zu alt (oder force), wird neu gefragt und gespeichert. */
export async function checkForUpdate(env: Env, opts: { force?: boolean; fetchFn?: typeof fetch } = {}): Promise<UpdateStatus | null> {
  const source = updateSource(env.UPDATE_CHECK);
  if (!source) return null;
  let check = await env.FORMS_CACHE.get<UpdateCheck>(KV_KEY, "json").catch(() => null);
  const age = check ? Date.now() - Date.parse(check.checkedAt) : Infinity;
  const maxAge = check?.error ? RETRY_MS : FRESH_MS;
  if (opts.force || !check || check.source !== source.manifestUrl || !(age < maxAge)) {
    check = { ...(await fetchLatest(source.manifestUrl, opts.fetchFn)), source: source.manifestUrl };
    await env.FORMS_CACHE.put(KV_KEY, JSON.stringify(check), { expirationTtl: 3 * 24 * 60 * 60 }).catch(() => {});
    if (check.error) console.info("update_check_failed", check.error);
  }
  return {
    current: VERSION,
    latest: check.latest,
    newer: check.latest !== null && compareVersions(check.latest, VERSION) > 0,
    changelogUrl: source.changelogUrl,
    checkedAt: check.checkedAt,
    error: check.error,
  };
}
