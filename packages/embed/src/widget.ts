/**
 * Fertige Formulare – wird von embed.js nur nachgeladen, wenn die Seite eines davon nutzt, immer mit SRI-Hash.
 *
 * Drei Varianten mit derselben Gestaltung (Dashboard → Formular → Gestaltung, über /f/<id>/key geladen):
 *
 *   Eingebettet:        <div data-sendseal-form="FORM_ID"></div>
 *   Pop-up:             <button data-sendseal-open="FORM_ID">Kontakt</button>   (jedes Element, z. B. auch <a>)
 *   Schwebender Button: <script src="…/embed.js" data-widget="FORM_ID" …></script>
 *
 * Optionen überschreiben die Gestaltung aus dem Dashboard – am Element: data-title, data-intro, data-fields
 * ("name,email,phone,subject,message,file"), data-submit, data-color, data-success-message, data-privacy-url,
 * data-fingerprint (E2E), data-turnstile (Site-Key). Am Skript-Tag dieselben mit Präfix data-widget-…,
 * zusätzlich data-widget-button (Text am Button) und data-widget-position="left".
 *
 * Kein Shadow DOM: Cloudflare Turnstile rendert nicht zuverlässig darin. Alle Klassen haben das Präfix „ssw-“.
 */
import { DEFAULT_UI, TEXTS, pickLang, type Lang } from "@sendseal/shared";
import type { UiConfig, UiOptions } from "./globals.js";

const CSS = `
.ssw-scope{--ssw-accent:#9f2a2a;--ssw-bg:#fffdf8;--ssw-ink:#1f1c17;--ssw-muted:#6b645a;--ssw-line:#e4ddd0;font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ssw-ink)}
@media (prefers-color-scheme:dark){.ssw-scope{--ssw-bg:#1d1b18;--ssw-ink:#f1ece3;--ssw-muted:#a69f94;--ssw-line:#3a362f}}
.ssw-scope *{box-sizing:border-box}
.ssw-root{position:fixed;bottom:20px;z-index:2147483000}
.ssw-root.ssw-right{right:20px}.ssw-root.ssw-left{left:20px}
.ssw-btn{display:inline-flex;align-items:center;gap:.5em;border:0;border-radius:999px;padding:.8em 1.2em;background:var(--ssw-accent);color:#fff;font:inherit;font-weight:600;cursor:pointer;box-shadow:0 8px 24px #0000002e}
.ssw-scope :focus-visible{outline:3px solid color-mix(in srgb,var(--ssw-accent) 45%,transparent);outline-offset:2px}
.ssw-panel{position:absolute;bottom:64px;width:min(360px,calc(100vw - 40px));max-height:min(640px,calc(100vh - 110px));overflow:auto;background:var(--ssw-bg);border:1px solid var(--ssw-line);border-radius:14px;box-shadow:0 18px 50px #00000040;padding:18px}
.ssw-right .ssw-panel{right:0}.ssw-left .ssw-panel{left:0}
.ssw-panel[hidden]{display:none}
.ssw-inline{background:var(--ssw-bg);border:1px solid var(--ssw-line);border-radius:14px;padding:20px;max-width:34rem}
.ssw-inline.ssw-hosted{max-width:none}
.ssw-inline>h2{font-size:1.2em;margin:0 0 12px}
.ssw-dialog{border:1px solid var(--ssw-line);border-radius:14px;padding:20px;width:min(440px,calc(100vw - 32px));max-height:calc(100vh - 48px);background:var(--ssw-bg);color:var(--ssw-ink);box-shadow:0 18px 50px #00000059}
.ssw-dialog::backdrop{background:#0000008c}
.ssw-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:0 0 12px}
.ssw-head h2{font-size:1.1em;margin:0}
.ssw-intro{margin:0 0 14px;color:var(--ssw-muted);white-space:pre-line}
.ssw-x{border:0;background:none;color:var(--ssw-muted);font-size:1.4em;line-height:1;cursor:pointer;padding:4px}
.ssw-form label{display:block;margin:0 0 10px;font-size:.88em;font-weight:600}
.ssw-form input:not([type=checkbox]),.ssw-form textarea{display:block;width:100%;margin-top:4px;padding:.6em .7em;border:1px solid var(--ssw-line);border-radius:8px;background:transparent;color:inherit;font:inherit;font-weight:400}
.ssw-form input[type=file]{padding:.45em}
.ssw-form textarea{min-height:110px;resize:vertical}
.ssw-form .ssw-check{display:flex;gap:.55em;align-items:flex-start;font-weight:400}
.ssw-form .ssw-check input{margin-top:.25em;accent-color:var(--ssw-accent)}
.ssw-form .ssw-check a{color:var(--ssw-accent)}
.ssw-send{width:100%;justify-content:center;border-radius:8px;box-shadow:none;margin-top:4px}
.ssw-send:disabled{opacity:.6;cursor:progress}
.ssw-form [data-sendseal-status]{margin:10px 0 0;font-size:.9em;color:var(--ssw-muted)}
.ssw-form [data-sendseal-status][data-state=success]{color:#2f7a3e}
.ssw-form [data-sendseal-status][data-state=error]{color:var(--ssw-accent)}
.ssw-note{margin:10px 0 0;font-size:.78em;color:var(--ssw-muted)}
.ssw-ts{margin:8px 0}
@media (prefers-reduced-motion:no-preference){.ssw-panel,.ssw-dialog[open]{animation:ssw-in .16s ease-out}@keyframes ssw-in{from{opacity:0;transform:translateY(8px)}}}
`;

const ICON =
  '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H8l-4 4z"/></svg>';

const FIELDS = ["name", "email", "phone", "subject", "message", "file"] as const;
const COLOR = /^#[0-9a-f]{3,8}$|^[a-z]+$|^rgba?\([\d\s.,%]+\)$/i;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

function injectCss(): void {
  if (document.getElementById("ssw-css")) return;
  document.head.appendChild(el("style", { id: "ssw-css" }, CSS));
}

let turnstileLoading: Promise<void> | null = null;
function loadTurnstile(): Promise<void> {
  if (window.turnstile?.render) return Promise.resolve();
  turnstileLoading ??= new Promise((resolve, reject) => {
    const s = el("script", { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async: "" });
    s.onload = () => resolve();
    s.onerror = () => {
      turnstileLoading = null;
      reject(new Error("turnstile"));
    };
    document.head.appendChild(s);
  });
  return turnstileLoading;
}

interface ServerInfo {
  ui?: Partial<UiConfig>;
  files?: { maxFiles: number; types: string[] } | null;
  turnstile?: string | null;
}

const infoCache = new Map<string, Promise<ServerInfo>>();
function serverInfo(endpoint: string, formId: string): Promise<ServerInfo> {
  const key = `${endpoint}|${formId}`;
  let p = infoCache.get(key);
  if (!p) {
    p = fetch(`${endpoint}/f/${encodeURIComponent(formId)}/key`, { headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? (r.json() as Promise<ServerInfo>) : {}))
      .catch(() => ({}));
    infoCache.set(key, p);
  }
  return p;
}

/** Gestaltung aus dem Dashboard + Überschreibungen von der Webseite */
async function resolve(opts: UiOptions): Promise<{ cfg: UiConfig; info: ServerInfo }> {
  const info = await serverInfo(opts.endpoint, opts.formId);
  const ui = (info.ui ?? {}) as Partial<UiConfig> & { lang?: string };
  // Sprache: data-lang, dann Dashboard-Einstellung; „auto“ = Sprache der Webseite bzw. des Browsers
  const setting = opts.lang ?? ui.lang ?? "auto";
  const lang: Lang = setting === "auto" ? pickLang(document.documentElement.lang || navigator.language) : pickLang(setting);
  const t = TEXTS[lang];
  const pick = (k: "title" | "intro" | "submit" | "color" | "success" | "privacyUrl", fallback: string): string =>
    opts[k] ?? ui[k] ?? fallback;
  // Unveränderte deutsche Standardtexte aus dem Dashboard in der gewählten Sprache zeigen
  const localized = (k: "title" | "submit"): string => {
    const v = pick(k, t[k]);
    return !opts[k] && v === DEFAULT_UI[k] ? t[k] : v;
  };
  const fields = (opts.fields ?? ui.fields ?? ["name", "email", "message"]).filter((f): f is UiConfig["fields"][number] =>
    (FIELDS as readonly string[]).includes(f),
  );
  return {
    info,
    cfg: {
      title: localized("title"),
      intro: pick("intro", ""),
      fields: fields.length ? fields : ["name", "email", "message"],
      submit: localized("submit"),
      color: pick("color", "#9f2a2a"),
      success: pick("success", ""),
      privacyUrl: pick("privacyUrl", ""),
      lang,
    },
  };
}

function label(text: string, input: HTMLElement): HTMLLabelElement {
  const l = el("label", {}, text);
  l.appendChild(input);
  return l;
}

/** Baut das Formular (ohne Rahmen) und bindet es an embed.js. */
function buildForm(opts: UiOptions, cfg: UiConfig, info: ServerInfo): { form: HTMLFormElement; renderTurnstile: () => void } {
  const t = TEXTS[cfg.lang];
  const form = el("form", { class: "ssw-form", "data-sendseal": opts.formId, "data-lang": cfg.lang, lang: cfg.lang });
  if (opts.fingerprint) form.dataset.fingerprint = opts.fingerprint;
  if (cfg.success) form.dataset.successMessage = cfg.success;
  const uid = Math.random().toString(36).slice(2, 7);
  for (const f of cfg.fields) {
    if (f === "name") form.appendChild(label(t.name, el("input", { type: "text", name: "name", autocomplete: "name", required: "" })));
    if (f === "email") form.appendChild(label(t.email, el("input", { type: "email", name: "email", autocomplete: "email", required: "" })));
    if (f === "phone") form.appendChild(label(t.phone, el("input", { type: "tel", name: "telefon", autocomplete: "tel" })));
    if (f === "subject") form.appendChild(label(t.subject, el("input", { type: "text", name: "betreff" })));
    if (f === "message") form.appendChild(label(t.message, el("textarea", { name: "nachricht", required: "" })));
    // Datei-Feld nur, wenn das Formular Uploads erlaubt
    if (f === "file" && info.files) {
      const input = el("input", { type: "file", name: "anhang", accept: info.files.types.map((t) => `.${t}`).join(",") });
      if (info.files.maxFiles > 1) input.multiple = true;
      form.appendChild(label(info.files.maxFiles > 1 ? t.files : t.file, input));
    }
  }
  if (/^https:\/\/[^\s"'<>]+$/.test(cfg.privacyUrl)) {
    const box = el("input", { type: "checkbox", name: "datenschutz", value: "akzeptiert", required: "", id: `ssw-p-${uid}` });
    const l = el("label", { class: "ssw-check", for: `ssw-p-${uid}` });
    const a = el("a", { href: cfg.privacyUrl, target: "_blank", rel: "noopener noreferrer" }, t.privacyLink);
    l.append(box, document.createTextNode(t.privacyBefore), a, document.createTextNode(t.privacyAfter));
    form.appendChild(l);
  }
  const sitekey = opts.turnstile ?? info.turnstile ?? null;
  const ts = sitekey ? el("div", { class: "ssw-ts" }) : null;
  if (ts) form.appendChild(ts);
  form.appendChild(el("button", { type: "submit", class: "ssw-btn ssw-send" }, cfg.submit));
  form.appendChild(el("p", { "data-sendseal-status": "" }));
  window.SendSeal?.bind(form);

  let rendered = false;
  const renderTurnstile = () => {
    if (!ts || !sitekey || rendered) return;
    rendered = true;
    loadTurnstile()
      .then(() => {
        // wie bei impliziter Einbindung kennzeichnen, damit embed.js es nach dem Senden zurücksetzt
        ts.classList.add("cf-turnstile");
        window.turnstile?.render?.(ts, { sitekey });
      })
      .catch(() => (rendered = false));
  };
  return { form, renderTurnstile };
}

function scope(node: HTMLElement, cfg: UiConfig): void {
  node.classList.add("ssw-scope");
  if (COLOR.test(cfg.color)) node.style.setProperty("--ssw-accent", cfg.color);
}

/** Eingebettet: Formular direkt im Container */
async function inline(container: HTMLElement, opts: UiOptions): Promise<void> {
  if (container.dataset.sendsealMounted) return;
  container.dataset.sendsealMounted = "1";
  injectCss();
  const { cfg, info } = await resolve(opts);
  const card = el("div", { class: `ssw-inline${opts.hosted ? " ssw-hosted" : ""}` });
  scope(card, cfg);
  card.appendChild(el("h2", {}, cfg.title));
  if (cfg.intro) card.appendChild(el("p", { class: "ssw-intro" }, cfg.intro));
  const { form, renderTurnstile } = buildForm(opts, cfg, info);
  card.appendChild(form);
  container.replaceChildren(card);
  renderTurnstile();
}

/** Pop-up: Klick auf ein beliebiges Element öffnet das Formular als modalen Dialog */
function popup(trigger: HTMLElement, opts: UiOptions): void {
  if (trigger.dataset.sendsealMounted) return;
  trigger.dataset.sendsealMounted = "1";
  injectCss();
  let dialog: HTMLDialogElement | null = null;
  let renderTurnstile = () => {};
  const build = async () => {
    const { cfg, info } = await resolve(opts);
    const d = el("dialog", { class: "ssw-dialog", "aria-label": cfg.title });
    scope(d, cfg);
    const head = el("div", { class: "ssw-head" });
    head.appendChild(el("h2", {}, cfg.title));
    const close = el("button", { type: "button", class: "ssw-x", "aria-label": TEXTS[cfg.lang].close }, "×");
    close.addEventListener("click", () => d.close());
    head.appendChild(close);
    d.appendChild(head);
    if (cfg.intro) d.appendChild(el("p", { class: "ssw-intro" }, cfg.intro));
    const built = buildForm(opts, cfg, info);
    d.append(built.form, el("p", { class: "ssw-note" }, TEXTS[cfg.lang].note));
    renderTurnstile = built.renderTurnstile;
    // Klick auf den abgedunkelten Hintergrund schließt
    d.addEventListener("click", (e) => {
      if (e.target === d) d.close();
    });
    d.addEventListener("close", () => trigger.focus());
    document.body.appendChild(d);
    return d;
  };
  trigger.addEventListener("click", async (e) => {
    e.preventDefault();
    dialog ??= await build();
    if (dialog.open) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("input, textarea")?.focus();
    renderTurnstile();
  });
  if (trigger.tagName !== "BUTTON" && trigger.tagName !== "A") {
    trigger.setAttribute("role", "button");
    trigger.tabIndex = 0;
    trigger.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        trigger.click();
      }
    });
  }
  trigger.setAttribute("aria-haspopup", "dialog");
}

/** Schwebender Button unten rechts/links mit Formular im Panel */
async function mount(opts: UiOptions): Promise<void> {
  if (document.querySelector(".ssw-root")) return;
  injectCss();
  const { cfg, info } = await resolve(opts);
  const root = el("div", { class: `ssw-root ssw-${opts.position === "left" ? "left" : "right"}` });
  scope(root, cfg);

  const panelId = `ssw-panel-${Math.random().toString(36).slice(2, 8)}`;
  const button = el("button", { type: "button", class: "ssw-btn", "aria-expanded": "false", "aria-controls": panelId });
  button.innerHTML = ICON;
  button.appendChild(el("span", {}, opts.button || TEXTS[cfg.lang].button));

  const panel = el("div", { class: "ssw-panel", id: panelId, role: "dialog", "aria-label": cfg.title, hidden: "" });
  const head = el("div", { class: "ssw-head" });
  head.appendChild(el("h2", {}, cfg.title));
  const close = el("button", { type: "button", class: "ssw-x", "aria-label": TEXTS[cfg.lang].close }, "×");
  head.appendChild(close);
  panel.appendChild(head);
  if (cfg.intro) panel.appendChild(el("p", { class: "ssw-intro" }, cfg.intro));
  const { form, renderTurnstile } = buildForm(opts, cfg, info);
  panel.append(form, el("p", { class: "ssw-note" }, TEXTS[cfg.lang].note));
  root.append(panel, button);
  document.body.appendChild(root);

  const setOpen = (open: boolean) => {
    panel.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (open) {
      form.querySelector<HTMLElement>("input, textarea")?.focus();
      renderTurnstile();
    } else {
      button.focus();
    }
  };
  button.addEventListener("click", () => setOpen(Boolean(panel.hidden)));
  close.addEventListener("click", () => setOpen(false));
  // Auf dem ganzen Dokument: nach dem Senden kann der Fokus außerhalb des Panels liegen
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel.hidden) setOpen(false);
  });
}

window.__SendSealWidget = { mount, inline, popup };
