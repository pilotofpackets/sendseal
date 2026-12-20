/**
 * Zustellung über Cloudflare Queues (optional, Binding DELIVERY_QUEUE).
 *
 * - Ein Job pro Kanal: Retries betreffen nur den Kanal, der fehlgeschlagen ist
 * - Die Einsendung liegt nur verschlüsselt in der Queue (AES-GCM mit SECRETS_KEY) und
 *   wird nach Zustellung bzw. Aufgabe verworfen (No-Storage)
 * - Backoff: 10 s, 30 s, 2 min, 10 min, 30 min; danach Ersatzkanal
 * - Endgültig fehlgeschlagen: in delivery_failures festhalten (failures.ts), ggf. Alarm
 * - Dead-Letter-Queue: nur für unerwartete Abbrüche; wird ebenfalls als Fehlschlag festgehalten
 */
import { applyTemplate, decryptJson, encryptJson, readTemplate, type FormConfig, type Submission } from "@sendseal/shared";
import type { Env } from "../env.js";
import { loadFormConfig } from "../config/forms.js";
import { track, type Waiter } from "../analytics.js";
import { buildChannelDeps } from "./deps.js";
import { deliverChannel, routesFor, secretsKey } from "./dispatch.js";
import { channelOk, noteChannelFailure, recordFailure } from "../failures.js";

export interface DeliveryJob {
  v: 1;
  formId: string;
  submissionId: string;
  routeId: string;
  /** verschlüsselte Submission (Kontext queue:<formId>:<submissionId>) */
  payload: string;
}

/** Muss zu max_retries in wrangler.toml passen. */
export const MAX_RETRIES = 5;
const BACKOFF_SECONDS = [10, 30, 120, 600, 1800];

const context = (formId: string, submissionId: string) => `queue:${formId}:${submissionId}`;

/** Legt die Zustell-Jobs in die Queue. Liefert false, wenn keine Queue eingerichtet ist. */
export async function enqueueDelivery(env: Env, form: FormConfig, submission: Submission, ctx?: Waiter): Promise<boolean> {
  if (!env.DELIVERY_QUEUE) return false;
  const routes = routesFor(form, submission);
  if (routes.length === 0) {
    // Keine Regel passt: bewusst nirgends zustellen (der Absender merkt davon nichts)
    track(env, "unrouted", form.id, "no_rule_matched", ctx);
    console.info("unrouted", JSON.stringify({ form: form.id, submission: submission.id }));
    return true;
  }
  const key = await secretsKey(env);
  const payload = await encryptJson(key, submission, context(form.id, submission.id));
  await env.DELIVERY_QUEUE.sendBatch(
    routes.map((r) => ({
      body: { v: 1, formId: form.id, submissionId: submission.id, routeId: r.id, payload } satisfies DeliveryJob,
      contentType: "json" as const,
    })),
  );
  return true;
}

export async function handleDeliveryBatch(batch: MessageBatch<DeliveryJob>, env: Env, ctx?: Waiter): Promise<void> {
  const key = await secretsKey(env);
  const deps = buildChannelDeps(env);

  for (const msg of batch.messages) {
    const job = msg.body;
    const meta = { form: job.formId, submission: job.submissionId, route: job.routeId, attempt: msg.attempts };
    try {
      const form = await loadFormConfig(env, job.formId);
      const route = form?.routes.find((r) => r.id === job.routeId);
      if (!form || !route || !route.channel.verified) {
        // Route wurde inzwischen entfernt oder deaktiviert
        console.info("delivery_skipped", JSON.stringify(meta));
        msg.ack();
        continue;
      }
      const raw = await decryptJson<Submission>(key, job.payload, context(job.formId, job.submissionId));
      // Vorlage erst bei der Zustellung anwenden: Änderungen gelten auch für Wiederholungen
      const submission = applyTemplate(readTemplate(route.template), raw);

      const result = await deliverChannel(route.channel, submission, key, deps, false);
      if (result.ok) {
        track(env, "delivered", form.id, route.channel.type, ctx);
        console.info("delivery_ok", JSON.stringify({ ...meta, type: route.channel.type }));
        await channelOk(env, route.channel.id);
        msg.ack();
        continue;
      }

      if (result.retryable && msg.attempts <= MAX_RETRIES) {
        const delaySeconds = BACKOFF_SECONDS[Math.min(msg.attempts - 1, BACKOFF_SECONDS.length - 1)];
        console.info("delivery_retry", JSON.stringify({ ...meta, error: result.error, delaySeconds }));
        msg.retry({ delaySeconds });
        continue;
      }

      // Endgültig fehlgeschlagen: Ersatzkanal versuchen
      const fb = route.fallback;
      if (fb && fb.verified && fb.id !== route.channel.id) {
        const fallback = await deliverChannel(fb, submission, key, deps, true);
        if (fallback.ok) {
          track(env, "delivered", form.id, `${fb.type}:fallback`, ctx);
          console.info("delivery_ok", JSON.stringify({ ...meta, type: fb.type, viaFallback: true }));
          await channelOk(env, fb.id);
          await noteChannelFailure(env, route.channel, result.error ?? "unknown", form.name);
          msg.ack();
          continue;
        }
      }

      track(env, "failed", form.id, `${route.channel.type}:${result.error ?? "unknown"}`, ctx);
      console.error("delivery_failed", JSON.stringify({ ...meta, type: route.channel.type, error: result.error }));
      // Festhalten (mit verschlüsselter Einsendung, wenn die Aufbewahrung an ist) statt Dead-Letter-Queue
      await recordFailure(env, { formId: form.id, routeId: route.id, channel: route.channel, submission: raw, error: result.error ?? "unknown", attempts: msg.attempts });
      msg.ack();
    } catch (err) {
      console.error("delivery_error", JSON.stringify(meta), err instanceof Error ? err.message : String(err));
      msg.retry({ delaySeconds: 30 });
    }
  }
}

/**
 * Dead-Letter-Queue (nur nach unerwarteten Abbrüchen): protokollieren und als Fehlschlag festhalten.
 * Die Einsendung wird nur aufbewahrt, wenn die Aufbewahrung eingeschaltet ist (sonst verworfen).
 */
export async function handleDeadLetters(batch: MessageBatch<DeliveryJob>, env: Env, ctx?: Waiter): Promise<void> {
  for (const msg of batch.messages) {
    const job = msg.body;
    track(env, "failed", job.formId, "dead_letter", ctx);
    console.error("delivery_dead_letter", JSON.stringify({ form: job.formId, submission: job.submissionId, route: job.routeId }));
    try {
      const form = await loadFormConfig(env, job.formId);
      const route = form?.routes.find((r) => r.id === job.routeId);
      if (form && route) {
        const raw = await decryptJson<Submission>(await secretsKey(env), job.payload, context(job.formId, job.submissionId));
        await recordFailure(env, { formId: form.id, routeId: route.id, channel: route.channel, submission: raw, error: "dead_letter", attempts: msg.attempts });
      }
    } catch (err) {
      console.error("dead_letter_record_failed", err instanceof Error ? err.message : String(err));
    }
    msg.ack();
  }
}
