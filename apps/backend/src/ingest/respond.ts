/**
 * Antworten an den Browser: JSON (AJAX) oder Redirect bzw. HTML-Seite (klassisches Formular).
 */
import type { FormConfig, Lang } from "@sendseal/shared";
import { PRODUCT_NAME, TEXTS, errorText, langFromAcceptLanguage } from "@sendseal/shared";
import type { IngestError } from "./errors.js";

export function prefersJson(req: Request): boolean {
  const accept = (req.headers.get("accept") ?? "").toLowerCase();
  if (req.headers.get("x-requested-with")?.toLowerCase() === "xmlhttprequest") return true;
  if (!accept.includes("application/json")) return false;
  const html = accept.indexOf("text/html");
  return html === -1 || accept.indexOf("application/json") < html;
}

/** Normalisiert einen Origin-Header bzw. eine URL auf "https://host[:port]". */
export function toOrigin(value: string | null | undefined): string | null {
  if (!value || value === "null") return null;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.origin;
  } catch {
    return null;
  }
}

export function isOriginAllowed(form: FormConfig, origin: string | null): boolean {
  if (form.allowedOrigins.length === 0) return true;
  if (!origin) return false;
  return form.allowedOrigins.some((o) => toOrigin(o) === origin);
}

/**
 * Ziel nach erfolgreicher Einsendung. `_next` wird nur akzeptiert, wenn es auf eine erlaubte
 * Seite zeigt (sonst Open Redirect): Allowlist, aufrufende Seite oder Standard-Redirect der Form.
 */
export function resolveRedirect(form: FormConfig, next: string | null, requestOrigin: string | null): string | null {
  if (next) {
    const nextOrigin = toOrigin(next);
    const allowed =
      nextOrigin !== null &&
      (form.allowedOrigins.some((o) => toOrigin(o) === nextOrigin) ||
        nextOrigin === requestOrigin ||
        nextOrigin === toOrigin(form.redirectUrl));
    if (allowed) return new URL(next).toString();
  }
  return form.redirectUrl && toOrigin(form.redirectUrl) ? form.redirectUrl : null;
}

export function corsHeaders(form: FormConfig | null, origin: string | null): Record<string, string> {
  if (!origin || !form || !isOriginAllowed(form, origin)) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept, X-Requested-With",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

/**
 * Sprache der Antwortseiten: fest eingestellte Formularsprache, sonst Accept-Language des Browsers.
 */
export function responseLang(form: FormConfig | null, req: Request): Lang {
  const setting = form?.ui.lang;
  if (setting === "de" || setting === "en") return setting;
  return langFromAcceptLanguage(req.headers.get("accept-language"));
}

export function successResponse(opts: {
  json: boolean;
  lang?: Lang;
  submissionId: string;
  redirect: string | null;
  backLink: string | null;
  headers: Record<string, string>;
}): Response {
  if (opts.json) {
    return Response.json({ ok: true, id: opts.submissionId }, { headers: opts.headers });
  }
  if (opts.redirect) {
    return new Response(null, { status: 303, headers: { ...opts.headers, Location: opts.redirect } });
  }
  const t = TEXTS[opts.lang ?? "de"];
  return htmlPage(200, t.successTitle, t.successPage, opts.backLink, opts.headers, opts.lang);
}

export function errorResponse(opts: {
  json: boolean;
  error: IngestError;
  lang?: Lang;
  backLink: string | null;
  headers: Record<string, string>;
}): Response {
  const { error } = opts;
  if (opts.json) {
    return Response.json({ ok: false, error: error.code }, { status: error.status, headers: opts.headers });
  }
  const lang = opts.lang ?? "de";
  return htmlPage(error.status, TEXTS[lang].errorTitle, errorText(error.code, lang), opts.backLink, opts.headers, lang);
}

export function htmlPage(
  status: number,
  title: string,
  message: string,
  backLink: string | null,
  headers: Record<string, string> = {},
  lang: Lang = "de",
): Response {
  const back = backLink ? `<p><a href="${escapeHtml(backLink)}">${escapeHtml(TEXTS[lang].back)}</a></p>` : "";
  const html = `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} – ${PRODUCT_NAME}</title>
<style>
  :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
  body { display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 1rem; box-sizing: border-box; }
  main { max-width: 32rem; text-align: center; }
  h1 { font-size: 1.6rem; margin-bottom: .5rem; }
  p { line-height: 1.5; }
  small { opacity: .6; }
</style>
</head>
<body>
<main>
  <h1>${escapeHtml(title)}</h1>
  <p>${escapeHtml(message)}</p>
  ${back}
  <p><small>🔏 ${PRODUCT_NAME}</small></p>
</main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      ...headers,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Zurück-Link nur auf http(s)-Seiten. */
export function safeBackLink(referer: string | null): string | null {
  return toOrigin(referer) ? referer : null;
}
