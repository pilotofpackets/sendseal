/**
 * SendSeal embed.js – AJAX-Versand für Formulare.
 *
 *   <script src="https://f.sendseal.de/embed.js" data-form="FORM_ID" defer></script>
 *   <form data-sendseal> ... </form>
 *
 * Oder pro Formular:  <form data-sendseal="FORM_ID"> bzw. <form action="https://f.sendseal.de/f/FORM_ID">
 *
 * Optionen am <form>:
 *   data-success-message="…"   eigener Erfolgstext
 *   data-redirect="https://…"  nach Erfolg weiterleiten
 *   data-keep-values           Formular nach Erfolg nicht leeren
 *   data-fingerprint="…"       E2E: erwarteter Fingerprint des öffentlichen Schlüssels (dringend empfohlen)
 *
 * E2E: Ist das Formular serverseitig als E2E-Formular eingerichtet, verschlüsselt embed.js alle Felder
 * im Browser mit dem öffentlichen Schlüssel (PGP oder Web-Modus/HPKE). Die Krypto-Bibliothek wird nur dann
 * nachgeladen – mit festgeschriebenem SRI-Hash.
 *
 * Kontakt-Widget (schwebender Button mit fertigem Formular): data-widget="FORM_ID" am Skript-Tag,
 * Optionen siehe widget.ts. Das Widget-Skript wird nur dann nachgeladen, mit SRI-Hash.
 *
 * Datei-Uploads: <input type="file" name="anhang" multiple> im Formular genügt, wenn das Formular serverseitig
 * Uploads erlaubt. Anzahl, Größe und Typ werden vorab geprüft; bei E2E werden die Dateien im Browser verschlüsselt.
 *
 * Ereignisse am <form>: "sendseal:success" (detail: { id }) und "sendseal:error" (detail: { error })
 */
import { ERROR_TEXT, SUCCESS_TEXT, VERSION } from "@sendseal/shared";
import {
  E2eError,
  buildEncryptedBody,
  checkFiles,
  fetchKey,
  loadBundle,
  loadHpke,
  loadPgp,
  pickedFiles,
  type CryptoLoaders,
  type KeyInfo,
} from "./e2e.js";

const script = document.currentScript as HTMLScriptElement | null;
const scriptOrigin = script?.src ? new URL(script.src).origin : location.origin;
const defaultFormId = script?.dataset.form ?? null;
const endpointBase = (script?.dataset.endpoint ?? scriptOrigin).replace(/\/+$/, "");
const selector = script?.dataset.selector ?? "form[data-sendseal]";
// Pfade und SRI-Hashes der Krypto-Bundles werden beim Bauen eingesetzt (build.mjs)
const bundleBase = script?.src || endpointBase;
const crypto: CryptoLoaders = {
  pgp: () => loadPgp(new URL(__PGP_PATH__, bundleBase).toString(), __PGP_INTEGRITY__),
  hpke: () => loadHpke(new URL(__HPKE_PATH__, bundleBase).toString(), __HPKE_INTEGRITY__),
};

function endpointFor(form: HTMLFormElement): string | null {
  const own = form.dataset.sendseal;
  if (own) return `${endpointBase}/f/${encodeURIComponent(own)}`;
  const action = form.getAttribute("action");
  if (action && /\/f\/[0-9A-Za-z_-]{8,64}\/?$/.test(action)) return new URL(action, location.href).toString();
  if (defaultFormId) return `${endpointBase}/f/${encodeURIComponent(defaultFormId)}`;
  return null;
}

function statusElement(form: HTMLFormElement): HTMLElement {
  let el = form.querySelector<HTMLElement>("[data-sendseal-status]");
  if (!el) {
    el = document.createElement("p");
    el.setAttribute("data-sendseal-status", "");
    form.appendChild(el);
  }
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  return el;
}

function ensureHidden(form: HTMLFormElement, name: string, value: string, style = ""): HTMLInputElement {
  let input = form.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (!input) {
    input = document.createElement("input");
    input.name = name;
    input.type = style ? "text" : "hidden";
    if (style) {
      input.setAttribute("style", style);
      input.tabIndex = -1;
      input.autocomplete = "off";
      input.setAttribute("aria-hidden", "true");
    }
    form.appendChild(input);
  }
  if (value) input.value = value;
  return input;
}

function bind(form: HTMLFormElement): void {
  if (form.dataset.sendsealBound) return;
  const endpoint = endpointFor(form);
  if (!endpoint) {
    console.warn("SendSeal: keine Form-ID gefunden", form);
    return;
  }
  form.dataset.sendsealBound = "1";
  if (!form.getAttribute("action")) form.setAttribute("action", endpoint);
  if (!form.getAttribute("method")) form.setAttribute("method", "POST");

  // Honeypot und Zeitstempel (Bots füllen sofort alles aus)
  ensureHidden(form, "_gotcha", "", "position:absolute;left:-9999px;width:1px;height:1px;opacity:0");
  const ts = ensureHidden(form, "_ts", String(Date.now()));

  const status = statusElement(form);

  // E2E-Status einmal pro Formular abfragen (öffentlicher Endpunkt, gecacht)
  let keyInfo: Promise<KeyInfo> | null = null;
  const getKeyInfo = () => (keyInfo ??= fetchKey(endpoint).catch((err) => {
    keyInfo = null;
    throw err;
  }));
  void getKeyInfo().then((info) => {
    if (info.e2e !== "off") void crypto[info.e2e]().catch(() => undefined);
  }, () => undefined);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (form.getAttribute("aria-busy") === "true") return;

    const buttons = Array.from(form.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input[type=submit]"));
    form.setAttribute("aria-busy", "true");
    buttons.forEach((b) => (b.disabled = true));
    status.textContent = "Wird gesendet …";
    status.dataset.state = "sending";

    try {
      const info = await getKeyInfo().catch(() => ({ e2e: "off" }) as KeyInfo);
      let body = new FormData(form);
      // Dateien vorab prüfen (nur wenn die Angaben vom Server da sind; sonst entscheidet der Server)
      const files = pickedFiles(body);
      if (files.length && "files" in info) checkFiles(files, info.files);
      if (files.length) status.textContent = "Wird hochgeladen …";
      if (info.e2e !== "off") {
        status.textContent = "Wird verschlüsselt …";
        body = await buildEncryptedBody(form, endpoint, info, crypto);
      }
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { Accept: "application/json" },
        body,
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; id?: string; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error ?? "internal_error");

      status.textContent = form.dataset.successMessage ?? SUCCESS_TEXT;
      status.dataset.state = "success";
      form.dispatchEvent(new CustomEvent("sendseal:success", { detail: { id: data.id } }));
      if (!("keepValues" in form.dataset)) form.reset();
      ts.value = String(Date.now());
      const redirect = form.dataset.redirect;
      if (redirect) location.assign(redirect);
    } catch (err) {
      if (!(err instanceof E2eError) && !(err instanceof Error && err.message in ERROR_TEXT)) {
        console.error("SendSeal:", err);
      }
      const code = err instanceof Error && err.message in ERROR_TEXT ? err.message : "internal_error";
      status.textContent = ERROR_TEXT[code] ?? ERROR_TEXT.internal_error ?? "Fehler";
      status.dataset.state = "error";
      form.dispatchEvent(new CustomEvent("sendseal:error", { detail: { error: code } }));
    } finally {
      form.removeAttribute("aria-busy");
      buttons.forEach((b) => (b.disabled = false));
      // Turnstile-Token ist nur einmal gültig
      const widget = form.querySelector(".cf-turnstile");
      if (widget && window.turnstile) window.turnstile.reset(widget);
    }
  });
}

function init(): void {
  document.querySelectorAll<HTMLFormElement>(selector).forEach(bind);
}

function initWidget(): void {
  const d = script?.dataset;
  const formId = d?.widget;
  if (!d || !formId) return;
  if (!/^[0-9A-Za-z_-]{8,64}$/.test(formId)) {
    console.warn("SendSeal: ungültige Form-ID in data-widget");
    return;
  }
  loadBundle("__SendSealWidget", new URL(__WIDGET_PATH__, bundleBase).toString(), __WIDGET_INTEGRITY__)
    .then((w) =>
      w.mount({
        formId,
        title: d.widgetTitle || "Schreib uns",
        button: d.widgetButton || "Kontakt",
        color: d.widgetColor || null,
        position: d.widgetPosition === "left" ? "left" : "right",
        fingerprint: d.widgetFingerprint || null,
        turnstile: d.widgetTurnstile || null,
      }),
    )
    .catch(() => console.warn("SendSeal: Widget konnte nicht geladen werden"));
}

window.SendSeal = { version: VERSION, bind };
const start = () => {
  init();
  initWidget();
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
