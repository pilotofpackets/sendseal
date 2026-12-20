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

/*
 * Automatische Updates (ab v0.49) für Installationen ohne Rechner (Deploy-Button + Workers Builds):
 * Ist als Secret UPDATE_DEPLOY_HOOK ein Deploy Hook von Workers Builds hinterlegt, startet der tägliche Cron
 * bei einer neueren Version einen Build. Der Build holt die neueste Version (deploy/sendseal.mjs) und deployt
 * sie samt Datenbank-Migrationen. Abschalten mit AUTO_UPDATE = "off" (dann nur per Knopf im Dashboard).
 */
const INSTALL_KEY = "update:install:v1";
const HOOK_PREFIX = "https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/";
/** ein Versuch je Version höchstens so oft */
const RETRY_INSTALL_MS = 20 * 60 * 60 * 1000;

export interface InstallAttempt {
  version: string;
  at: string;
  by: "cron" | "admin";
  buildUuid: string | null;
  error: string | null;
}

export interface AutoUpdateInfo {
  /** Deploy Hook hinterlegt (und gültig) */
  configured: boolean;
  /** UPDATE_DEPLOY_HOOK gesetzt, aber keine Deploy-Hook-Adresse von Cloudflare */
  invalid: boolean;
  /** automatisch per Cron (sonst nur per Knopf) */
  enabled: boolean;
  last: InstallAttempt | null;
}

/** Deploy-Hook-Adresse aus dem Secret, nur wenn es wirklich ein Hook von Workers Builds ist */
export function deployHook(env: Env): { url: string | null; invalid: boolean } {
  const raw = env.UPDATE_DEPLOY_HOOK?.trim();
  if (!raw) return { url: null, invalid: false };
  const ok = raw.startsWith(HOOK_PREFIX) && /^[\w-]+$/.test(raw.slice(HOOK_PREFIX.length));
  return ok ? { url: raw, invalid: false } : { url: null, invalid: true };
}

export async function autoUpdateInfo(env: Env): Promise<AutoUpdateInfo> {
  const hook = deployHook(env);
  const last = await env.FORMS_CACHE.get<InstallAttempt>(INSTALL_KEY, "json").catch(() => null);
  return { configured: hook.url !== null, invalid: hook.invalid, enabled: hook.url !== null && env.AUTO_UPDATE?.trim() !== "off", last };
}

/** Startet den Build über den Deploy Hook und merkt sich den Versuch. Wirft nie. */
export async function triggerUpdate(
  env: Env,
  version: string,
  by: InstallAttempt["by"],
  fetchFn: typeof fetch = fetch,
): Promise<InstallAttempt> {
  const attempt: InstallAttempt = { version, at: new Date().toISOString(), by, buildUuid: null, error: null };
  const { url } = deployHook(env);
  if (!url) {
    attempt.error = "no_hook";
    return attempt;
  }
  try {
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "user-agent": `SendSeal/${VERSION} (auto update)` },
      signal: AbortSignal.timeout(10000),
    });
    const data = (await res.json().catch(() => ({}))) as { success?: boolean; result?: { build_uuid?: unknown } };
    if (!res.ok || data.success === false) attempt.error = `http_${res.status}`;
    else attempt.buildUuid = typeof data.result?.build_uuid === "string" ? data.result.build_uuid : null;
  } catch (err) {
    attempt.error = err instanceof Error && err.name === "TimeoutError" ? "timeout" : "network_error";
  }
  await env.FORMS_CACHE.put(INSTALL_KEY, JSON.stringify(attempt), { expirationTtl: 30 * 24 * 60 * 60 }).catch(() => {});
  console.info("update_triggered", JSON.stringify(attempt));
  return attempt;
}

/** Cron: neuere Version + Deploy Hook + nicht abgeschaltet → Build starten (je Version höchstens alle 20 h) */
export async function autoUpdate(env: Env, status: UpdateStatus | null, fetchFn: typeof fetch = fetch): Promise<InstallAttempt | null> {
  if (!status?.newer || !status.latest) return null;
  const info = await autoUpdateInfo(env);
  if (!info.enabled) return null;
  const last = info.last;
  if (last && last.version === status.latest && Date.now() - Date.parse(last.at) < RETRY_INSTALL_MS) return null;
  return triggerUpdate(env, status.latest, "cron", fetchFn);
}
