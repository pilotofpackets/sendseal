/**
 * Impressum der Installation: GET /impressum (Deutsch, maßgeblich) und GET /imprint (Englisch, Übersetzung).
 *
 * Die Angaben (IMPRINT_*) gehören jeder Installation selbst: pnpm cli setup bzw. pnpm cli imprint legt sie als
 * Worker-Secrets an, sie stehen nicht im Repository. Ohne IMPRINT_NAME oder mit IMPRINT = "off" gibt es keine
 * Seite (404); gehostete Seiten verlinken dann auch keins.
 */
import { Hono } from "hono";
import type { AppEnv, Env } from "./env.js";
import { escapeHtml } from "./ingest/respond.js";

export type LegalLang = "de" | "en";

const COUNTRIES: Record<string, { de: string; en: string }> = {
  DE: { de: "Deutschland", en: "Germany" },
  AT: { de: "Österreich", en: "Austria" },
  CH: { de: "Schweiz", en: "Switzerland" },
  LU: { de: "Luxemburg", en: "Luxembourg" },
  NL: { de: "Niederlande", en: "Netherlands" },
};

const T = {
  de: {
    title: "Impressum",
    responsible: "Angaben gemäß § 5 DDG",
    contact: "Kontakt",
    email: "E-Mail",
    phone: "Telefon",
    fax: "Fax",
    disclaimer: "Haftungsausschluss",
    contentTitle: "Haftung für Inhalte",
    contentText:
      "Die Inhalte dieser Seiten wurden mit größter Sorgfalt erstellt. Für die Richtigkeit, Vollständigkeit und Aktualität der Inhalte kann ich jedoch keine Gewähr übernehmen. Als Diensteanbieter bin ich gemäß § 7 Abs. 1 DDG für eigene Inhalte auf diesen Seiten nach den allgemeinen Gesetzen verantwortlich. Nach §§ 8 bis 10 DDG bin ich als Diensteanbieter jedoch nicht verpflichtet, übermittelte oder gespeicherte fremde Informationen zu überwachen. Bei Bekanntwerden von entsprechenden Rechtsverletzungen werde ich diese Inhalte umgehend entfernen.",
    linksTitle: "Haftung für Links",
    linksText:
      "Dieses Angebot enthält Links zu externen Webseiten Dritter, auf deren Inhalte ich keinen Einfluss habe. Deshalb kann ich für diese fremden Inhalte auch keine Gewähr übernehmen. Für die Inhalte der verlinkten Seiten ist stets der jeweilige Anbieter oder Betreiber der Seiten verantwortlich. Die verlinkten Seiten wurden zum Zeitpunkt der Verlinkung auf mögliche Rechtsverstöße überprüft. Rechtswidrige Inhalte waren zum Zeitpunkt der Verlinkung nicht erkennbar. Eine permanente inhaltliche Kontrolle der verlinkten Seiten ist jedoch ohne konkrete Anhaltspunkte einer Rechtsverletzung nicht zumutbar. Bei Bekanntwerden von Rechtsverletzungen werde ich derartige Links umgehend entfernen.",
    copyrightTitle: "Urheberrecht",
    copyrightText:
      "Die durch den Seitenbetreiber erstellten Inhalte und Werke auf diesen Seiten unterliegen dem deutschen Urheberrecht. Die Vervielfältigung, Bearbeitung, Verbreitung und jede Art der Verwertung außerhalb der Grenzen des Urheberrechtes bedürfen der schriftlichen Zustimmung des jeweiligen Autors bzw. Erstellers.",
    copyrightThird:
      "Soweit die Inhalte auf dieser Seite nicht vom Betreiber erstellt wurden, werden die Urheberrechte Dritter beachtet. Insbesondere werden Inhalte Dritter als solche gekennzeichnet. Sollten Sie trotzdem auf eine Urheberrechtsverletzung aufmerksam werden, bitte ich um einen entsprechenden Hinweis. Bei Bekanntwerden von Rechtsverletzungen werde ich derartige Inhalte umgehend entfernen.",
    aiTitle: "KI-Nutzung / Mining",
    aiText:
      "Die Nutzung von Inhalten dieser Seiten zum Training künstlicher Intelligenzen (KI), Machine-Learning-Modellen oder ähnlichen Technologien ist ohne ausdrückliche schriftliche Genehmigung untersagt (Nutzungsvorbehalt nach § 44b UrhG).",
    noteTitle: "Hinweis",
    noteText:
      "Über diesen Dienst abgeschickte Formulare werden direkt an den jeweiligen Empfänger weitergeleitet. Inhalte werden dabei nicht gespeichert.",
    privacy: "Datenschutzerklärung",
    other: "English version",
  },
  en: {
    title: "Imprint",
    responsible: "Information pursuant to § 5 DDG (German Digital Services Act)",
    contact: "Contact",
    email: "Email",
    phone: "Phone",
    fax: "Fax",
    disclaimer: "Liability Disclaimer",
    contentTitle: "Liability for Content",
    contentText:
      "The contents of these pages were created with the utmost care. However, I cannot guarantee the accuracy, completeness and timeliness of the content. As a service provider, I am responsible for my own content on these pages in accordance with general legislation. However, I am not obligated to monitor transmitted or stored third-party information or to investigate circumstances that indicate illegal activity. If I become aware of any legal violations, I will remove such content immediately.",
    linksTitle: "Liability for Links",
    linksText:
      "This service contains links to external websites over which I have no control. Therefore, I cannot accept any liability for this external content. The respective provider or operator of the pages is always responsible for the content of the linked pages. The linked pages were checked for possible legal violations at the time of linking. Illegal content was not recognizable at the time of linking. However, permanent monitoring of the content of the linked pages is not reasonable without concrete evidence of a legal violation. If I become aware of any legal violations, I will remove such links immediately.",
    copyrightTitle: "Copyright",
    copyrightText:
      "The content and works created by the site operator on these pages are subject to German copyright law. Duplication, processing, distribution, or any form of commercialization of such material beyond the scope of the copyright law shall require the prior written consent of its respective author or creator.",
    copyrightThird:
      "Insofar as the content on this site was not created by the operator, the copyrights of third parties are respected. In particular, third-party content is identified as such. Should you nevertheless become aware of a copyright infringement, please inform me accordingly. If I become aware of any infringements, I will remove such content immediately.",
    aiTitle: "AI Usage / Mining",
    aiText:
      "The use of content from these pages for training artificial intelligence (AI) systems, machine learning models, or similar technologies is prohibited without explicit written permission (reservation of rights pursuant to § 44b UrhG).",
    noteTitle: "Note",
    noteText: "Forms submitted through this service are forwarded directly to their recipient. Their contents are not stored.",
    privacy: "Privacy policy",
    other: "Deutsche Fassung",
    translation: "This is a translation provided for your convenience. In case of doubt, the German version applies.",
  },
} as const;

/** Pfad des Impressums in der gewünschten Sprache, null ohne Angaben. */
export function imprintPath(env: Env, lang: LegalLang = "de"): string | null {
  if (!env.IMPRINT_NAME?.trim() || env.IMPRINT?.trim() === "off") return null;
  return lang === "en" ? "/imprint" : "/impressum";
}

export function privacyUrl(env: Env, lang: LegalLang = "de"): string | null {
  const url = (lang === "en" ? env.PRIVACY_URL_EN || env.PRIVACY_URL : env.PRIVACY_URL)?.trim();
  return url && /^https:\/\//.test(url) ? url : null;
}

/** Fußzeilen-Links für gehostete Seiten: „Impressum · Datenschutz“ (leer, wenn nichts eingerichtet ist). */
export function legalLinks(env: Env, lang: LegalLang = "de"): string {
  const links: string[] = [];
  const imprint = imprintPath(env, lang);
  if (imprint) links.push(`<a href="${imprint}">${T[lang].title}</a>`);
  const privacy = privacyUrl(env, lang);
  if (privacy) links.push(`<a href="${escapeHtml(privacy)}" rel="noopener">${T[lang].privacy}</a>`);
  return links.join(" · ");
}

function line(label: string, value: string, href?: string): string {
  const v = href ? `<a href="${escapeHtml(href)}">${escapeHtml(value)}</a>` : escapeHtml(value);
  return `<p class="kv"><strong>${label}:</strong> ${v}</p>`;
}

export function imprintPage(env: Env, lang: LegalLang): Response | null {
  const name = env.IMPRINT_NAME?.trim();
  if (!name || !imprintPath(env)) return null;
  const t = T[lang];
  const address = (env.IMPRINT_ADDRESS ?? "")
    .split(/\n|\\n|\|/)
    .map((l) => l.trim())
    .filter(Boolean);
  const country = COUNTRIES[(env.IMPRINT_COUNTRY ?? "DE").trim().toUpperCase()]?.[lang] ?? env.IMPRINT_COUNTRY ?? "";
  const email = (lang === "en" ? env.IMPRINT_EMAIL_EN || env.IMPRINT_EMAIL : env.IMPRINT_EMAIL)?.trim();
  const phone = env.IMPRINT_PHONE?.trim();
  const fax = env.IMPRINT_FAX?.trim();
  const privacy = privacyUrl(env, lang);
  const contact = [
    email ? line(t.email, email, `mailto:${email}`) : "",
    phone ? line(t.phone, phone, `tel:${phone.replace(/[^\d+]/g, "")}`) : "",
    fax ? line(t.fax, fax) : "",
  ].join("");
  const other = lang === "de" ? "/imprint" : "/impressum";

  const html = `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noai, noimageai">
<title>${t.title} – ${escapeHtml(name)}</title>
<link rel="alternate" hreflang="${lang === "de" ? "en" : "de"}" href="${other}">
<style>
  :root { color-scheme: light dark; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  body { margin: 0; background: #f5f2ec; color: #1f1c17; line-height: 1.6; }
  @media (prefers-color-scheme: dark) { body { background: #151412; color: #f1ece3; } a { color: #f08a8a; } }
  main { max-width: 46rem; margin: 0 auto; padding: 3rem 1.25rem 4rem; }
  h1 { font-size: 2.2rem; margin: 0 0 2rem; }
  h2 { font-size: 1.25rem; margin: 2.5rem 0 1rem; }
  h3 { font-size: 1rem; margin: 1.5rem 0 .4rem; }
  .addr p { margin: 0; }
  .kv { margin: .3rem 0; }
  .muted { opacity: .8; hyphens: auto; }
  .box { margin-top: 2.5rem; padding: 1rem 1.2rem; border-radius: 10px; background: rgba(127,127,127,.12); font-size: .92rem; }
  nav { margin-bottom: 2rem; font-size: .9rem; }
  a { color: #9b2c2c; }
</style>
</head>
<body>
<main>
<nav><a href="${other}" hreflang="${lang === "de" ? "en" : "de"}" lang="${lang === "de" ? "en" : "de"}">${t.other}</a></nav>
<h1>${t.title}</h1>
<h2>${t.responsible}</h2>
<div class="addr">
<p><strong>${escapeHtml(name)}</strong></p>
${address.map((l) => `<p>${escapeHtml(l)}</p>`).join("\n")}
${country ? `<p>${escapeHtml(country)}</p>` : ""}
</div>
${contact ? `<h3>${t.contact}</h3>\n${contact}` : ""}
<h2>${t.disclaimer}</h2>
<h3>${t.contentTitle}</h3>
<p class="muted">${t.contentText}</p>
<h3>${t.linksTitle}</h3>
<p class="muted">${t.linksText}</p>
<h3>${t.copyrightTitle}</h3>
<p class="muted">${t.copyrightText}</p>
<p class="muted">${t.copyrightThird}</p>
<h3>${t.aiTitle}</h3>
<p class="muted">${t.aiText}</p>
<div class="box"><strong>${t.noteTitle}:</strong> ${t.noteText}${privacy ? ` <a href="${escapeHtml(privacy)}" rel="noopener">${t.privacy}</a>` : ""}</div>
${lang === "en" ? `<p class="muted"><small>${T.en.translation} <a href="/impressum" hreflang="de" lang="de">${T.en.other} →</a></small></p>` : ""}
</main>
</body>
</html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noai, noimageai",
      "Content-Language": lang,
    },
  });
}

export const legalRoutes = new Hono<AppEnv>();
for (const [path, lang] of [
  ["/impressum", "de"],
  ["/imprint", "en"],
] as const) {
  legalRoutes.get(path, (c) => imprintPage(c.env, lang) ?? c.json({ ok: false, error: "not_found" }, 404));
}
