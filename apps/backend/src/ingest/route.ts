/**
 * POST /f/:formId – nimmt eine Einsendung entgegen.
 *
 * Reihenfolge (günstigste Prüfung zuerst, docs/konzept.md 5.1):
 *   Form existiert/aktiv → Origin → Rate Limit → Größe/Format → Honeypot/Zeit → Turnstile
 *   → Felder → Einsendung bauen → Antwort
 */
import { Hono } from "hono";
import { matchFilter, randomId, spamScore, spamVerdict, type Envelope, type FormConfig, type Submission } from "@sendseal/shared";
import type { AppEnv } from "../env.js";
import { loadFormConfig } from "../config/forms.js";
import { dispatch } from "../dispatch/dispatch.js";
import { enqueueDelivery } from "../dispatch/queue.js";
import { track } from "../analytics.js";
import { IngestError } from "./errors.js";
import { openUrlFor, parseEnvelope } from "./envelope.js";
import { storeFiles } from "../files/store.js";
import { checkFiles, maxBodyFor } from "./files.js";
import { hostedPage } from "../hosted-page.js";
import { legalLinks } from "../legal.js";
import { extractControl, isValidEmail, userFields } from "./fields.js";
import { parseFields } from "./parse.js";
import { checkOrigin, checkRateLimit, detectBot, requestOrigin, verifyTurnstile } from "./protect.js";
import {
  corsHeaders,
  errorResponse,
  htmlPage,
  prefersJson,
  resolveRedirect,
  responseLang,
  safeBackLink,
  successResponse,
  toOrigin,
} from "./respond.js";

export const ingest = new Hono<AppEnv>();

ingest.options("/f/:formId", async (c) => {
  const origin = toOrigin(c.req.header("origin"));
  const form = await loadFormConfig(c.env, c.req.param("formId")).catch(() => null);
  return new Response(null, { status: 204, headers: corsHeaders(form, origin) });
});

// Gehostete Formularseite (wenn eingeschaltet), sonst Hinweis
ingest.get("/f/:formId", async (c) => {
  const form = await loadFormConfig(c.env, c.req.param("formId")).catch(() => null);
  if (form?.isActive && form.ui.hostedPage) {
    const lang = responseLang(form, c.req.raw);
    return hostedPage(form, {
      embed: c.req.query("embed") === "1",
      turnstileSiteKey: c.env.TURNSTILE_SITE_KEY ?? null,
      legal: legalLinks(c.env, lang),
      lang,
    });
  }
  return htmlPage(405, "Nur für Formulare", "Diese Adresse nimmt Formulare per POST entgegen.", null, { Allow: "POST" });
});

ingest.post("/f/:formId", async (c) => {
  const req = c.req.raw;
  const origin = requestOrigin(req);
  const backLink = safeBackLink(req.headers.get("referer"));
  let json = prefersJson(req);
  let form: FormConfig | null = null;

  try {
    form = await loadFormConfig(c.env, c.req.param("formId"));
    if (!form) throw new IngestError("not_found", 404);
    if (!form.isActive) throw new IngestError("form_disabled", 403);

    checkOrigin(form, req, c.env.PUBLIC_BASE_URL);
    await checkRateLimit(c.env, form, req);

    // Dateien nur, wenn das Formular sie erlaubt und ein R2-Bucket da ist
    const fileSettings = form.files && c.env.FILES ? form.files : null;
    const parsed = await parseFields(
      req,
      fileSettings ? { maxBody: maxBodyFor(fileSettings), acceptFiles: true } : undefined,
    );
    json ||= parsed.isJson;
    const control = extractControl(parsed.fields);

    const spam = detectBot(control.honeypot, control.timestamp);
    if (spam) {
      // Still verwerfen: Bots sollen nicht lernen, woran sie erkannt wurden
      console.info("spam_dropped", form.id, spam);
      track(c.env, "spam", form.id, spam, c.executionCtx);
      return successResponse({
        json,
        lang: responseLang(form, req),
        submissionId: randomId(16, "sub_"),
        redirect: resolveRedirect(form, control.next, origin),
        backLink,
        headers: corsHeaders(form, origin),
      });
    }
    await verifyTurnstile(c.env, form, control.turnstileToken, req);

    const fields = userFields(parsed.fields);
    let envelope: Envelope | null = null;
    let replyTo = control.replyTo;
    if (form.e2eMode !== "off") {
      // Bei E2E darf kein Klartext mitkommen (außer Steuerfeldern)
      if (Object.keys(fields).length > 0) throw new IngestError("e2e_required", 400);
      envelope = parseEnvelope(form, control.envelope);
      const plainMail = envelope.plain?.email ?? envelope.plain?._replyto;
      replyTo = plainMail && isValidEmail(plainMail) ? plainMail : null;
    } else if (Object.keys(fields).length === 0 && parsed.files.length === 0) {
      throw new IngestError("empty_submission", 422);
    }
    const toStore = fileSettings && parsed.files.length ? await checkFiles(form, fileSettings, parsed.files) : [];

    if (!form.routes.some((r) => r.channel.verified)) throw new IngestError("no_channels", 503);

    const receivedAt = new Date().toISOString();
    const submissionId = randomId(16, "sub_");
    const base = (c.env.PUBLIC_BASE_URL ?? new URL(req.url).origin).replace(/\/+$/, "");
    const submission: Submission = {
      id: submissionId,
      formId: form.id,
      formName: form.name,
      fields,
      subject: control.subject,
      replyTo,
      envelope,
      meta: {
        receivedAt,
        origin,
        page: control.page,
        country: (req.cf?.country as string | undefined) ?? null,
      },
    };

    // Filter vor allem anderen: Verworfenes wird weder gespeichert noch zugestellt
    const filtered = matchFilter(form.filters, submission);
    if (filtered?.action === "drop") {
      track(c.env, "filtered", form.id, `drop:${filtered.index + 1}`, c.executionCtx);
      return successResponse({
        json,
        lang: responseLang(form, req),
        submissionId,
        redirect: resolveRedirect(form, control.next, origin),
        backLink,
        headers: corsHeaders(form, origin),
      });
    }
    if (filtered?.action === "spam") {
      submission.meta.spam = true;
      track(c.env, "filtered", form.id, `spam:${filtered.index + 1}`, c.executionCtx);
    } else if (form.spam.mode !== "off") {
      // Spam-Score nur, wenn kein Filter entschieden hat
      const score = spamScore(submission);
      const verdict = spamVerdict(form.spam, score);
      if (verdict === "drop") {
        track(c.env, "spam", form.id, `score:${score.score}`, c.executionCtx);
        return successResponse({
          json,
          lang: responseLang(form, req),
          submissionId,
          redirect: resolveRedirect(form, control.next, origin),
          backLink,
          headers: corsHeaders(form, origin),
        });
      }
      if (verdict === "mark") {
        submission.meta.spam = true;
        submission.meta.spamScore = score.score;
        track(c.env, "spam", form.id, `mark:${score.score}`, c.executionCtx);
      }
    }

    // Erst speichern, wenn alle Prüfungen bestanden sind
    const files = toStore.length && fileSettings && c.env.FILES
      ? await storeFiles(c.env, c.env.FILES, base, form.id, submissionId, fileSettings.retentionDays, toStore)
      : [];
    if (files.length) submission.files = files;
    submission.openUrl = envelope ? openUrlFor(base, form, envelope, receivedAt, files) : null;

    track(c.env, "received", form.id, envelope ? "e2e" : "plain", c.executionCtx);
    // Zustellung: bevorzugt über die Queue (mit Retries), sonst direkt im Hintergrund
    let queued = false;
    try {
      queued = await enqueueDelivery(c.env, form, submission, c.executionCtx);
    } catch (err) {
      console.error("enqueue_failed", err instanceof Error ? err.message : String(err));
    }
    if (!queued) c.executionCtx.waitUntil(dispatch(c.env, form, submission, c.executionCtx));

    return successResponse({
      json,
      lang: responseLang(form, req),
      submissionId: submission.id,
      redirect: resolveRedirect(form, control.next, origin),
      backLink,
      headers: corsHeaders(form, origin),
    });
  } catch (err) {
    const error = err instanceof IngestError ? err : new IngestError("internal_error", 503);
    if (form) track(c.env, "rejected", form.id, error.code, c.executionCtx);
    if (!(err instanceof IngestError)) {
      // Keine Formular-Inhalte loggen, nur den Fehler selbst
      console.error("ingest_failed", err instanceof Error ? err.message : String(err));
    }
    return errorResponse({ json, error, lang: responseLang(form, req), backLink, headers: corsHeaders(form, origin) });
  }
});
