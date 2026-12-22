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
 *   data-fingerprint="…"       E2E: erwarteter Fingerprint des öffentlichen Schlüssels (dringend empfohlen).
 *                              Damit sendet das Formular nur verschlüsselt, egal was der Server sagt.
 *
 * E2E: Ist das Formular serverseitig als E2E-Formular eingerichtet, verschlüsselt embed.js alle Felder
 * im Browser mit dem öffentlichen Schlüssel (PGP oder Web-Modus/HPKE). Die Krypto-Bibliothek wird nur dann
 * nachgeladen – mit festgeschriebenem SRI-Hash. Ist der Schlüssel nicht abrufbar, wird nichts gesendet.
 * Am E2E-Formular method="dialog" setzen: Lädt embed.js nicht, schickt der Browser das Formular dann nirgendwohin.
 *
 * Fertige Formulare (Gestaltung aus dem Dashboard, Optionen siehe widget.ts) – das Skript dafür wird nur dann
 * nachgeladen, mit SRI-Hash:
 *   <div data-sendseal-form="FORM_ID"></div>                 eingebettetes Formular
 *   <button data-sendseal-open="FORM_ID">Kontakt</button>    Pop-up an einem eigenen Button oder Link
 *   data-widget="FORM_ID" am Skript-Tag                       schwebender Button
 *
 * Datei-Uploads: <input type="file" name="anhang" multiple> im Formular genügt, wenn das Formular serverseitig
 * Uploads erlaubt. Anzahl, Größe und Typ werden vorab geprüft; bei E2E werden die Dateien im Browser verschlüsselt.
 *
 * Ereignisse am <form>: "sendseal:success" (detail: { id }) und "sendseal:error" (detail: { error })
 */
import { ERROR_TEXTS, TEXTS, VERSION, pickLang, type Lang } from "@sendseal/shared";
import {
  E2eError,
  assertKeyInfo,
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
import type { UiOptions } from "./globals.js";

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

/**
 * Sprache für Statusmeldungen: data-lang am Formular, dann am Skript-Tag, dann lang des nächsten Elements
 * (meist <html lang>), sonst die Browsersprache. Alles außer Englisch → Deutsch.
 */
function langFor(form: HTMLFormElement): Lang {
  const explicit = form.dataset.lang || script?.dataset.lang;
  if (explicit && explicit !== "auto") return pickLang(explicit);
  return pickLang(form.closest<HTMLElement>("[lang]")?.lang || navigator.language);
}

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
      // über CSSOM statt style-Attribut: wird auch von einer strengen CSP (ohne 'unsafe-inline') nicht blockiert
      input.style.cssText = style;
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
  // Pfad der Seite für Regeln („von /jobs/* nach …“) – nur der Pfad, ohne Query und #; ein eigenes _page-Feld gewinnt
  ensureHidden(form, "_page", location.pathname);

  const status = statusElement(form);

  // E2E-Status einmal pro Formular abfragen (öffentlicher Endpunkt, gecacht).
  // Ohne diese Antwort ist unklar, ob verschlüsselt werden muss – dann wird nichts gesendet.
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
    const lang = langFor(form);
    const t = TEXTS[lang];
    status.textContent = t.sending;
    status.dataset.state = "sending";

    try {
      // Schlägt die Abfrage fehl, ein zweiter Versuch; danach Fehlermeldung statt Klartext
      const info = await getKeyInfo().catch(getKeyInfo);
      assertKeyInfo(info, form.dataset.fingerprint);
      let body = new FormData(form);
      // Dateien vorab prüfen (nur wenn die Angaben vom Server da sind; sonst entscheidet der Server)
      const files = pickedFiles(body);
      if (files.length) checkFiles(files, info.files);
      if (files.length) status.textContent = t.uploading;
      if (info.e2e !== "off") {
        status.textContent = t.encrypting;
        body = await buildEncryptedBody(form, endpoint, info, crypto);
      }
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { Accept: "application/json" },
        body,
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; id?: string; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error ?? "internal_error");

      status.textContent = form.dataset.successMessage ?? t.success;
      status.dataset.state = "success";
      form.dispatchEvent(new CustomEvent("sendseal:success", { detail: { id: data.id } }));
      if (!("keepValues" in form.dataset)) form.reset();
      ts.value = String(Date.now());
      const redirect = form.dataset.redirect;
      if (redirect) location.assign(redirect);
    } catch (err) {
      const texts = ERROR_TEXTS[lang];
      if (!(err instanceof E2eError) && !(err instanceof Error && err.message in texts)) {
        console.error("SendSeal:", err);
      }
      const code = err instanceof Error && err.message in texts ? err.message : "internal_error";
      // E2E wurde inzwischen eingeschaltet oder der Schlüssel gewechselt: beim nächsten Versuch neu abfragen
      if (code === "e2e_required" || code === "invalid_envelope") keyInfo = null;
      status.textContent = texts[code] ?? texts.internal_error ?? t.error;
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

const FORM_ID = /^[0-9A-Za-z_-]{8,64}$/;

/** Optionen fertiger Formulare aus data-*-Attributen; prefix "" (Element) oder "widget" (Skript-Tag) */
function uiOptions(d: DOMStringMap, formId: string, prefix = ""): UiOptions {
  const get = (name: string): string | undefined => {
    const key = prefix ? prefix + name.charAt(0).toUpperCase() + name.slice(1) : name;
    const v = d[key];
    return v === undefined || v === "" ? undefined : v;
  };
  const fields = get("fields");
  const opts: UiOptions = { formId, endpoint: endpointBase };
  const set = <K extends keyof UiOptions>(k: K, v: UiOptions[K] | undefined) => {
    if (v !== undefined) opts[k] = v;
  };
  set("title", get("title"));
  set("intro", get("intro"));
  set("submit", get("submit"));
  set("color", get("color"));
  set("success", get("successMessage"));
  set("privacyUrl", get("privacyUrl"));
  set("fingerprint", get("fingerprint"));
  set("turnstile", get("turnstile"));
  set("fields", fields?.split(/[\s,]+/).filter(Boolean));
  const css = script?.dataset.css;
  if (css === "inline" || css === "link" || css === "none") opts.css = css;
  opts.assetBase = bundleBase;
  const lang = get("lang") ?? script?.dataset.lang;
  if (lang === "auto" || lang === "de" || lang === "en") opts.lang = lang;
  return opts;
}

/** Fertige Formulare: eingebettet, Pop-up, schwebender Button – Bundle nur laden, wenn gebraucht */
function initUi(): void {
  const d = script?.dataset;
  const widgetId = d?.widget && FORM_ID.test(d.widget) ? d.widget : null;
  if (d?.widget && !widgetId) console.warn("SendSeal: ungültige Form-ID in data-widget");
  const inlines = Array.from(document.querySelectorAll<HTMLElement>("[data-sendseal-form]")).filter((e) => FORM_ID.test(e.dataset.sendsealForm ?? ""));
  const triggers = Array.from(document.querySelectorAll<HTMLElement>("[data-sendseal-open]")).filter((e) => FORM_ID.test(e.dataset.sendsealOpen ?? ""));
  if (!widgetId && inlines.length === 0 && triggers.length === 0) return;
  loadBundle("__SendSealWidget", new URL(__WIDGET_PATH__, bundleBase).toString(), __WIDGET_INTEGRITY__)
    .then((ui) => {
      for (const e of inlines) void ui.inline(e, { ...uiOptions(e.dataset, e.dataset.sendsealForm!), hosted: e.dataset.hosted === "1" });
      for (const e of triggers) ui.popup(e, uiOptions(e.dataset, e.dataset.sendsealOpen!));
      if (widgetId && d) {
        void ui.mount({
          ...uiOptions(d, widgetId, "widget"),
          ...(d.widgetButton ? { button: d.widgetButton } : {}),
          position: d.widgetPosition === "left" ? "left" : "right",
        });
      }
    })
    .catch(() => console.warn("SendSeal: Formular konnte nicht geladen werden"));
}

/** Gehostete Seite im iframe: Höhe an die einbettende Seite melden (nur die Zahl, keine Inhalte) */
function reportHeight(): void {
  if (document.documentElement.dataset.sendsealHosted !== "embed" || window.parent === window) return;
  let last = 0;
  const send = () => {
    const h = Math.ceil(document.documentElement.scrollHeight);
    if (h !== last) {
      last = h;
      window.parent.postMessage({ sendseal: "resize", height: h }, "*");
    }
  };
  new ResizeObserver(send).observe(document.body);
  send();
}

window.SendSeal = { version: VERSION, bind };
const start = () => {
  init();
  initUi();
  reportHeight();
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
