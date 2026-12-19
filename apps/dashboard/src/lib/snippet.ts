/** HTML-Schnipsel zum Einbinden eines Formulars (wie `pnpm cli snippet`). */
import type { FormDetail } from "./api.js";
import type { EmbedPin } from "./embed-manifest.svelte.js";
import { groupFingerprint } from "./format.js";

export function embedSnippet(form: FormDetail, base: string, pin: EmbedPin | null = null): string {
  const b = base.replace(/\/+$/, "");
  const alg = form.e2eMode === "pgp" ? "pgp" : "hpke-x25519-aes256gcm";
  const key = form.keys.find((k) => k.active && k.alg === alg);
  const turnstile = form.turnstileRequired || form.e2eMode !== "off";
  const attrs = [`data-sendseal="${form.id}"`];
  if (form.e2eMode !== "off" && key) attrs.push(`data-fingerprint="${groupFingerprint(key.fingerprint)}"`);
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
    ...(turnstile ? [`  <div class="cf-turnstile" data-sitekey="DEIN_TURNSTILE_SITE_KEY"></div>`] : []),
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

/** Kontakt-Widget: schwebender Button mit fertigem Formular (eine Zeile im HTML). */
export function widgetSnippet(form: FormDetail, base: string, pin: EmbedPin | null = null): string {
  const b = base.replace(/\/+$/, "");
  const alg = form.e2eMode === "pgp" ? "pgp" : "hpke-x25519-aes256gcm";
  const key = form.keys.find((k) => k.active && k.alg === alg);
  const turnstile = form.turnstileRequired || form.e2eMode !== "off";
  const src = pin ? `${b}${pin.path}" integrity="${pin.integrity}" crossorigin="anonymous` : `${b}/embed.js`;
  return [
    `<script src="${src}" defer`,
    `        data-widget="${form.id}"`,
    `        data-widget-title="Schreib uns"`,
    `        data-widget-button="Kontakt"`,
    ...(form.e2eMode !== "off" && key ? [`        data-widget-fingerprint="${groupFingerprint(key.fingerprint)}"`] : []),
    ...(turnstile ? [`        data-widget-turnstile="DEIN_TURNSTILE_SITE_KEY"`] : []),
    `></script>`,
  ].join("\n");
}
