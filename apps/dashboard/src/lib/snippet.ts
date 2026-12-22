/** HTML-Schnipsel zum Einbinden eines Formulars (wie `pnpm cli snippet`). */
import type { FormDetail } from "./api.js";
import type { EmbedPin } from "./embed-manifest.svelte.js";
import { groupFingerprint } from "./format.js";

export function embedSnippet(form: FormDetail, base: string, pin: EmbedPin | null = null, siteKey: string | null = null): string {
  const b = base.replace(/\/+$/, "");
  const alg = form.e2eMode === "pgp" ? "pgp" : "hpke-x25519-aes256gcm";
  const key = form.keys.find((k) => k.active && k.alg === alg);
  const turnstile = form.turnstileRequired || form.e2eMode !== "off";
  const attrs = [`data-sendseal="${form.id}"`];
  if (form.e2eMode !== "off") {
    if (key) attrs.push(`data-fingerprint="${groupFingerprint(key.fingerprint)}"`);
    // Lädt embed.js nicht, darf der Browser das Formular nicht selbst (im Klartext) abschicken
    attrs.push(`method="dialog"`);
  } else attrs.push(`action="${b}/f/${form.id}" method="POST"${form.files ? ` enctype="multipart/form-data"` : ""}`);
  return [
    ...(turnstile ? [`<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`] : []),
    // Versioniert mit Subresource Integrity: der Browser führt nur exakt diese Datei aus
    pin
      ? `<script src="${b}${pin.path}" integrity="${pin.integrity}" crossorigin="anonymous" defer></script>`
      : `<script src="${b}/embed.js" defer></script>`,
    ``,
    `<form ${attrs.join(" ")}>`,
    `  <input type="text" name="name" placeholder="Name" required>`,
    `  <input type="email" name="email" placeholder="E-Mail" required>`,
    `  <textarea name="message" placeholder="Nachricht" required></textarea>`,
    ...fileInput(form),
    ...(turnstile ? [`  <div class="cf-turnstile" data-sitekey="${siteKey ?? "DEIN_TURNSTILE_SITE_KEY"}"></div>`] : []),
    `  <button type="submit">Senden</button>`,
    `</form>`,
  ].join("\n");
}

/** Datei-Feld, wenn das Formular Uploads erlaubt */
function fileInput(form: FormDetail): string[] {
  if (!form.files) return [];
  const accept = form.files.types.map((t) => `.${t}`).join(",");
  return [`  <input type="file" name="anhang"${form.files.maxFiles > 1 ? " multiple" : ""} accept="${accept}">`];
}

export function plainSnippet(form: FormDetail, base: string): string {
  const b = base.replace(/\/+$/, "");
  return [
    `<form action="${b}/f/${form.id}" method="POST"${form.files ? ` enctype="multipart/form-data"` : ""}>`,
    `  <input type="text" name="name" required>`,
    `  <input type="email" name="email" required>`,
    `  <textarea name="message" required></textarea>`,
    ...fileInput(form),
    `  <input type="text" name="_gotcha" style="display:none" tabindex="-1" autocomplete="off">`,
    `  <button type="submit">Senden</button>`,
    `</form>`,
  ].join("\n");
}

/** <script>-Tag für embed.js, mit SRI-Hash, wenn eine veröffentlichte Version bekannt ist */
function scriptTag(b: string, pin: EmbedPin | null, extra: string[] = []): string {
  const src = pin ? `${b}${pin.path}" integrity="${pin.integrity}" crossorigin="anonymous` : `${b}/embed.js`;
  if (extra.length === 0) return `<script src="${src}" defer></script>`;
  return [`<script src="${src}" defer`, ...extra.map((a) => `        ${a}`), `></script>`].join("\n");
}

/** Strenge CSP: CSS als Datei mit SRI statt <style> (kein style-src 'unsafe-inline' nötig) */
function cssAttr(strictCsp: boolean): string[] {
  return strictCsp ? [`data-css="link"`] : [];
}

/** Attribute, die fertige Formulare je nach Formular brauchen (Fingerprint, Turnstile ohne Server-Site-Key) */
function uiAttrs(form: FormDetail, siteKey: string | null, prefix = ""): string[] {
  const alg = form.e2eMode === "pgp" ? "pgp" : "hpke-x25519-aes256gcm";
  const key = form.keys.find((k) => k.active && k.alg === alg);
  const attrs: string[] = [];
  if (form.e2eMode !== "off" && key) attrs.push(`data-${prefix}fingerprint="${groupFingerprint(key.fingerprint)}"`);
  if ((form.turnstileRequired || form.e2eMode !== "off") && !siteKey) attrs.push(`data-${prefix}turnstile="DEIN_TURNSTILE_SITE_KEY"`);
  return attrs;
}

/** Eingebettetes Formular: fertiges Formular an Ort und Stelle, gestaltet im Dashboard */
export function inlineSnippet(form: FormDetail, base: string, pin: EmbedPin | null, siteKey: string | null, strictCsp = false): string {
  const b = base.replace(/\/+$/, "");
  return [scriptTag(b, pin, cssAttr(strictCsp)), ``, `<div data-sendseal-form="${form.id}"${attrs(uiAttrs(form, siteKey))}></div>`].join("\n");
}

/** Pop-up: beliebiger Button/Link öffnet das Formular als Dialog */
export function popupSnippet(form: FormDetail, base: string, pin: EmbedPin | null, siteKey: string | null, strictCsp = false): string {
  const b = base.replace(/\/+$/, "");
  return [
    scriptTag(b, pin, cssAttr(strictCsp)),
    ``,
    `<button type="button" data-sendseal-open="${form.id}"${attrs(uiAttrs(form, siteKey))}>Kontakt</button>`,
  ].join("\n");
}

/** Kontakt-Widget: schwebender Button mit fertigem Formular (eine Zeile im HTML). */
export function widgetSnippet(form: FormDetail, base: string, pin: EmbedPin | null = null, siteKey: string | null = null, strictCsp = false): string {
  const b = base.replace(/\/+$/, "");
  return scriptTag(b, pin, [`data-widget="${form.id}"`, `data-widget-button="Kontakt"`, ...uiAttrs(form, siteKey, "widget-"), ...cssAttr(strictCsp)]);
}

/** Gehostete Formularseite */
export function pageUrl(form: FormDetail, base: string): string {
  return `${base.replace(/\/+$/, "")}/f/${form.id}`;
}

/** iframe mit automatischer Höhe (die Seite meldet nur ihre Höhe per postMessage) */
export function iframeSnippet(form: FormDetail, base: string): string {
  const b = base.replace(/\/+$/, "");
  const origin = new URL(b).origin;
  return [
    `<iframe id="sendseal-${form.id}" src="${b}/f/${form.id}?embed=1" title="${escapeAttr(form.ui.title)}"`,
    `        style="width:100%;height:520px;border:0" loading="lazy"></iframe>`,
    `<script>`,
    `  addEventListener("message", (e) => {`,
    `    const f = document.getElementById("sendseal-${form.id}");`,
    `    if (e.origin !== "${origin}" || e.source !== f?.contentWindow || e.data?.sendseal !== "resize") return;`,
    `    f.style.height = e.data.height + "px";`,
    `  });`,
    `</script>`,
  ].join("\n");
}

function attrs(list: string[]): string {
  return list.length ? " " + list.join(" ") : "";
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
