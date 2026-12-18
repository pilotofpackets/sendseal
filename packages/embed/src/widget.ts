/**
 * Kontakt-Widget: schwebender Button mit fertigem Formular.
 * Wird von embed.js nur nachgeladen, wenn das Skript-Tag data-widget trägt – immer mit SRI-Hash.
 *
 *   <script src="…/embed.js" integrity="…" crossorigin="anonymous" defer
 *           data-widget="FORM_ID"
 *           data-widget-title="Schreib uns"          (Überschrift)
 *           data-widget-button="Kontakt"             (Text am Button)
 *           data-widget-color="#9f2a2a"              (Akzentfarbe)
 *           data-widget-position="right|left"
 *           data-widget-fingerprint="…"              (E2E: erwarteter Fingerprint)
 *           data-widget-turnstile="SITE_KEY"></script>
 *
 * Kein Shadow DOM: Cloudflare Turnstile rendert nicht zuverlässig darin. Alle Klassen haben das Präfix „ssw-“.
 */
import type { WidgetConfig } from "./globals.js";

const CSS = `
.ssw-root{--ssw-accent:#9f2a2a;--ssw-bg:#fffdf8;--ssw-ink:#1f1c17;--ssw-muted:#6b645a;--ssw-line:#e4ddd0;position:fixed;bottom:20px;z-index:2147483000;font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ssw-ink)}
@media (prefers-color-scheme:dark){.ssw-root{--ssw-bg:#1d1b18;--ssw-ink:#f1ece3;--ssw-muted:#a69f94;--ssw-line:#3a362f}}
.ssw-root.ssw-right{right:20px}.ssw-root.ssw-left{left:20px}
.ssw-root *{box-sizing:border-box}
.ssw-btn{display:inline-flex;align-items:center;gap:.5em;border:0;border-radius:999px;padding:.8em 1.2em;background:var(--ssw-accent);color:#fff;font:inherit;font-weight:600;cursor:pointer;box-shadow:0 8px 24px #0000002e}
.ssw-btn:focus-visible,.ssw-panel :focus-visible{outline:3px solid color-mix(in srgb,var(--ssw-accent) 45%,transparent);outline-offset:2px}
.ssw-panel{position:absolute;bottom:64px;width:min(360px,calc(100vw - 40px));max-height:min(620px,calc(100vh - 110px));overflow:auto;background:var(--ssw-bg);border:1px solid var(--ssw-line);border-radius:14px;box-shadow:0 18px 50px #00000040;padding:18px}
.ssw-right .ssw-panel{right:0}.ssw-left .ssw-panel{left:0}
.ssw-panel[hidden]{display:none}
.ssw-head{display:flex;justify-content:space-between;align-items:center;margin:0 0 12px}
.ssw-head h2{font-size:1.05em;margin:0}
.ssw-x{border:0;background:none;color:var(--ssw-muted);font-size:1.3em;line-height:1;cursor:pointer;padding:4px}
.ssw-panel label{display:block;margin:0 0 10px;font-size:.88em;font-weight:600}
.ssw-panel input,.ssw-panel textarea{display:block;width:100%;margin-top:4px;padding:.6em .7em;border:1px solid var(--ssw-line);border-radius:8px;background:transparent;color:inherit;font:inherit;font-weight:400}
.ssw-panel textarea{min-height:110px;resize:vertical}
.ssw-send{width:100%;justify-content:center;border-radius:8px;box-shadow:none;margin-top:4px}
.ssw-send:disabled{opacity:.6;cursor:progress}
.ssw-panel [data-sendseal-status]{margin:10px 0 0;font-size:.9em;color:var(--ssw-muted)}
.ssw-panel [data-sendseal-status][data-state=success]{color:#2f7a3e}
.ssw-panel [data-sendseal-status][data-state=error]{color:var(--ssw-accent)}
.ssw-note{margin:10px 0 0;font-size:.78em;color:var(--ssw-muted)}
.ssw-ts{margin:8px 0}
@media (prefers-reduced-motion:no-preference){.ssw-panel{animation:ssw-in .16s ease-out}@keyframes ssw-in{from{opacity:0;transform:translateY(8px)}}}
`;

const ICON =
  '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H8l-4 4z"/></svg>';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

function field(label: string, input: HTMLInputElement | HTMLTextAreaElement): HTMLLabelElement {
  const l = el("label", {}, label);
  l.appendChild(input);
  return l;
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

function mount(cfg: WidgetConfig): void {
  if (document.querySelector(".ssw-root")) return;
  const style = el("style", {}, CSS);
  document.head.appendChild(style);

  const root = el("div", { class: `ssw-root ssw-${cfg.position}` });
  if (cfg.color && /^#[0-9a-f]{3,8}$|^[a-z]+$|^rgb/i.test(cfg.color)) root.style.setProperty("--ssw-accent", cfg.color);

  const panelId = `ssw-panel-${Math.random().toString(36).slice(2, 8)}`;
  const button = el("button", { type: "button", class: "ssw-btn", "aria-expanded": "false", "aria-controls": panelId });
  button.innerHTML = ICON;
  button.appendChild(el("span", {}, cfg.button));

  const panel = el("div", { class: "ssw-panel", id: panelId, role: "dialog", "aria-label": cfg.title, hidden: "" });
  const head = el("div", { class: "ssw-head" });
  head.appendChild(el("h2", {}, cfg.title));
  const close = el("button", { type: "button", class: "ssw-x", "aria-label": "Schließen" }, "×");
  head.appendChild(close);

  const form = el("form", { "data-sendseal": cfg.formId });
  if (cfg.fingerprint) form.dataset.fingerprint = cfg.fingerprint;
  form.appendChild(field("Name", el("input", { type: "text", name: "name", autocomplete: "name", required: "" })));
  form.appendChild(field("E-Mail", el("input", { type: "email", name: "email", autocomplete: "email", required: "" })));
  form.appendChild(field("Nachricht", el("textarea", { name: "nachricht", required: "" })));
  const ts = cfg.turnstile ? el("div", { class: "ssw-ts" }) : null;
  if (ts) form.appendChild(ts);
  const send = el("button", { type: "submit", class: "ssw-btn ssw-send" }, "Senden");
  form.appendChild(send);
  form.appendChild(el("p", { "data-sendseal-status": "" }));

  panel.append(head, form, el("p", { class: "ssw-note" }, "Sicher übermittelt mit SendSeal"));
  root.append(panel, button);
  document.body.appendChild(root);
  window.SendSeal?.bind(form);

  let tsRendered = false;
  const setOpen = (open: boolean) => {
    panel.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (open) {
      form.querySelector<HTMLInputElement>("input")?.focus();
      if (ts && cfg.turnstile && !tsRendered) {
        tsRendered = true;
        loadTurnstile()
          .then(() => {
            // Turnstile-Element wie bei impliziter Einbindung kennzeichnen, damit embed.js es nach dem Senden zurücksetzt
            ts.classList.add("cf-turnstile");
            window.turnstile?.render?.(ts, { sitekey: cfg.turnstile! });
          })
          .catch(() => (tsRendered = false));
      }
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

window.__SendSealWidget = { mount };
