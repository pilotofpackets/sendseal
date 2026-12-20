/**
 * Verteilt eine Einsendung an alle bestätigten Kanäle eines Formulars (Fan-out).
 *
 * - Kanal-Konfiguration wird erst hier entschlüsselt (Kontext "channel:<id>")
 * - Ein Kanal wird pro Einsendung höchstens einmal beliefert
 * - Bei Fehler: ein schneller Wiederholungsversuch (nur wenn sinnvoll), danach Ersatzkanal
 * - Protokolliert werden nur Metadaten, nie Inhalte
 *
 * Dieser Weg (waitUntil) wird genutzt, wenn keine Queue eingerichtet ist.
 * Mit Queue übernimmt queue.ts die Zustellung inkl. Retries und Dead-Letter-Queue.
 */
import {
  ConfigError,
  getAdapter,
  registerBuiltinAdapters,
  resultFromError,
  type ChannelDeps,
} from "@sendseal/channels";
import {
  decryptJson,
  importSecretsKey,
  selectRoutes,
  applyTemplate,
  readTemplate,
  type ChannelRef,
  type DeliveryResult,
  type FormConfig,
  type RouteConfig,
  type Submission,
} from "@sendseal/shared";
import type { Env } from "../env.js";
import { buildChannelDeps } from "./deps.js";
import { track, type Waiter } from "../analytics.js";
import { channelOk, noteChannelFailure, recordFailure } from "../failures.js";

registerBuiltinAdapters();

const RETRY_DELAY_MS = 1_000;

export interface DeliveryReport {
  channelId: string;
  type: string;
  ok: boolean;
  error?: string;
  viaFallback?: boolean;
}

let keyCache: { secret: string; key: Promise<CryptoKey> } | null = null;

export function secretsKey(env: Env): Promise<CryptoKey> {
  if (!keyCache || keyCache.secret !== env.SECRETS_KEY) {
    keyCache = { secret: env.SECRETS_KEY, key: importSecretsKey(env.SECRETS_KEY) };
  }
  return keyCache.key;
}

export async function dispatch(env: Env, form: FormConfig, submission: Submission, ctx?: Waiter): Promise<DeliveryReport[]> {
  const deps = buildChannelDeps(env);
  let key: CryptoKey;
  try {
    key = await secretsKey(env);
  } catch (err) {
    console.error("dispatch_no_key", err instanceof Error ? err.message : String(err));
    return [];
  }

  const routes = routesFor(form, submission);
  if (routes.length === 0) track(env, "unrouted", form.id, "no_rule_matched", ctx);
  const seen = new Set(routes.map((r) => r.channel.id));

  const reports = await Promise.all(
    routes.map(async (route): Promise<DeliveryReport> => {
      const sub = applyTemplate(readTemplate(route.template), submission);
      const primary = await deliverChannel(route.channel, sub, key, deps, true);
      if (primary.ok) {
        await channelOk(env, route.channel.id);
        return report(route.channel, primary);
      }

      const fb = route.fallback;
      if (fb && fb.verified && fb.id !== route.channel.id && !seen.has(fb.id)) {
        const fallback = await deliverChannel(fb, sub, key, deps, true);
        if (fallback.ok) {
          await channelOk(env, fb.id);
          await noteChannelFailure(env, route.channel, primary.error ?? "unknown", form.name);
          return { ...report(fb, fallback), viaFallback: true };
        }
      }
      // Ohne Queue: ein schneller Wiederholungsversuch, dann festhalten (ggf. zum erneuten Senden aufbewahrt)
      await recordFailure(env, { formId: form.id, routeId: route.id, channel: route.channel, submission, error: primary.error ?? "unknown", attempts: primary.retryable ? 2 : 1 });
      return report(route.channel, primary);
    }),
  );

  for (const r of reports) {
    track(env, r.ok ? "delivered" : "failed", form.id, r.ok ? r.type : `${r.type}:${r.error ?? "unknown"}`, ctx);
  }
  const ok = reports.filter((r) => r.ok).length;
  console.info(
    "dispatch",
    JSON.stringify({ form: form.id, submission: submission.id, ok, failed: reports.length - ok, reports }),
  );
  return reports;
}

/** Bestätigte Routen, deren Regel zur Einsendung passt; jeder Kanal höchstens einmal. */
export function routesFor(form: FormConfig, submission: Submission): RouteConfig[] {
  const seen = new Set<string>();
  const verified = form.routes.filter((r) => {
    if (!r.channel.verified || seen.has(r.channel.id)) return false;
    seen.add(r.channel.id);
    return true;
  });
  return selectRoutes(verified, submission);
}

/** Stellt an einen Kanal zu; optional mit einem schnellen Wiederholungsversuch. */
export async function deliverChannel(
  channel: ChannelRef,
  submission: Submission,
  key: CryptoKey,
  deps: ChannelDeps,
  quickRetry: boolean,
): Promise<DeliveryResult> {
  const first = await deliver(channel, submission, key, deps);
  if (first.ok || !first.retryable || !quickRetry) return first;
  await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
  return deliver(channel, submission, key, deps);
}

async function deliver(
  channel: ChannelRef,
  submission: Submission,
  key: CryptoKey,
  deps: ChannelDeps,
): Promise<DeliveryResult> {
  const adapter = getAdapter(channel.type);
  if (!adapter) return { ok: false, retryable: false, error: "no_adapter" };

  let config: unknown;
  try {
    const raw = await decryptJson(key, channel.configEncrypted, `channel:${channel.id}`);
    config = adapter.parseConfig(raw);
  } catch (err) {
    return {
      ok: false,
      retryable: false,
      error: err instanceof ConfigError ? "config_invalid" : "config_decrypt_failed",
    };
  }

  try {
    return await adapter.send(submission, config, deps);
  } catch (err) {
    // z. B. TELEGRAM_BOT_TOKEN oder MAILER fehlt: Wiederholen hilft nicht
    if (err instanceof ConfigError) return { ok: false, retryable: false, error: "not_configured" };
    return resultFromError(err);
  }
}

function report(channel: ChannelRef, result: DeliveryResult): DeliveryReport {
  return {
    channelId: channel.id,
    type: channel.type,
    ok: result.ok,
    ...(result.error ? { error: result.error } : {}),
  };
}
