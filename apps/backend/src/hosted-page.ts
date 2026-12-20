/**
 * Gehostete Formularseite: GET /f/<formId> (Link, QR-Code) und GET /f/<formId>?embed=1 (iframe).
 *
 * Nur wenn im Formular eingeschaltet (ui.hostedPage). Inhalte kommen ausschließlich aus der gespeicherten Gestaltung,
 * nie aus Query-Parametern – sonst ließen sich fremde Texte auf dieser Domain anzeigen.
 * Das Formular selbst (mit Überschrift und Einleitung) baut embed.js (gleiche Origin) im Modus „eingebettet“;
 * E2E, Turnstile und Uploads laufen wie überall.
 */
import { TEXTS, type FormConfig, type Lang } from "@sendseal/shared";
import { escapeHtml } from "./ingest/respond.js";

export function hostedPage(form: FormConfig, opts: { embed: boolean; turnstileSiteKey: string | null; legal?: string; lang?: Lang }): Response {
  const ui = form.ui;
  const turnstile = form.turnstileRequired || form.e2eMode !== "off";
  const lang = opts.lang ?? "de";
  const t = TEXTS[lang];
  const attrs = [`data-sendseal-form="${escapeHtml(form.id)}"`, `data-hosted="1"`, `data-lang="${lang}"`];
  if (turnstile && opts.turnstileSiteKey) attrs.push(`data-turnstile="${escapeHtml(opts.turnstileSiteKey)}"`);
  const html = `<!DOCTYPE html>
<html lang="${lang}"${opts.embed ? ' data-sendseal-hosted="embed"' : ' data-sendseal-hosted="page"'}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(ui.title)}</title>
<style>
  :root { color-scheme: light dark; --accent: ${ui.color}; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  body { margin: 0; background: ${opts.embed ? "transparent" : "#f5f2ec"}; color: #1f1c17; }
  @media (prefers-color-scheme: dark) { body { background: ${opts.embed ? "transparent" : "#151412"}; color: #f1ece3; } }
  main { max-width: 34rem; margin: 0 auto; padding: ${opts.embed ? "0" : "2.5rem 1rem"}; }
  .foot { margin: 1.2rem 0 0; font-size: .8rem; opacity: .65; text-align: center; }
  .foot a { color: inherit; }
  noscript p { padding: .8rem 1rem; border-radius: 8px; background: #f8eed9; color: #8a5a0b; }
</style>
</head>
<body>
<main>
<div ${attrs.join(" ")}></div>
<noscript><p>${escapeHtml(t.noscript)}</p></noscript>
${opts.embed ? "" : `<p class="foot">${escapeHtml(t.note)}${opts.legal ? ` · ${opts.legal}` : ""}</p>`}
</main>
<script src="/embed.js" defer></script>
</body>
</html>`;

  const frameAncestors = opts.embed
    ? form.allowedOrigins.length > 0
      ? form.allowedOrigins.join(" ")
      : "*"
    : "'none'";
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": [
        "default-src 'none'",
        "script-src 'self' https://challenges.cloudflare.com",
        "frame-src https://challenges.cloudflare.com",
        "connect-src 'self'",
        // fertige Formulare bringen ihr CSS als <style> mit
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "form-action 'self'",
        "base-uri 'none'",
        `frame-ancestors ${frameAncestors}`,
      ].join("; "),
      "Cache-Control": "public, max-age=60",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    },
  });
}
