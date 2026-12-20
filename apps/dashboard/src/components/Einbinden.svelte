<script lang="ts">
  import qrcode from "qrcode-generator";
  import type { FormDetail } from "../lib/api.js";
  import { me } from "../lib/session.svelte.js";
  import { embedSnippet, iframeSnippet, inlineSnippet, pageUrl, plainSnippet, popupSnippet, widgetSnippet } from "../lib/snippet.js";
  import { embed, loadEmbedManifest } from "../lib/embed-manifest.svelte.js";
  import CopyButton from "./CopyButton.svelte";

  let { form }: { form: FormDetail } = $props();

  type Variant = "own" | "inline" | "popup" | "widget" | "page" | "iframe" | "plain";
  const VARIANTS: { id: Variant; label: string }[] = [
    { id: "own", label: "Eigenes Formular" },
    { id: "inline", label: "Eingebettet" },
    { id: "popup", label: "Pop-up" },
    { id: "widget", label: "Schwebender Button" },
    { id: "page", label: "Formularseite" },
    { id: "iframe", label: "iframe" },
    { id: "plain", label: "Ohne JavaScript" },
  ];

  let chosen = $state<Variant>("own");
  let strictCsp = $state(false);
  loadEmbedManifest();

  const base = $derived(me().publicBaseUrl);
  const siteKey = $derived(me().features.turnstileSiteKey);
  const e2e = $derived(form.e2eMode !== "off");
  const needsTurnstile = $derived(form.turnstileRequired || e2e);

  function unavailable(v: Variant): string | null {
    if (v === "plain" && e2e) return "E2E braucht JavaScript";
    if ((v === "page" || v === "iframe") && !form.ui.hostedPage) return "Formularseite unter „Gestaltung“ einschalten";
    return null;
  }

  // Nicht verfügbare Variante → auf „Eigenes Formular“ zurückfallen
  const variant = $derived(unavailable(chosen) ? "own" : chosen);

  const code = $derived.by(() => {
    switch (variant) {
      case "own":
        return embedSnippet(form, base, embed.pin, siteKey);
      case "inline":
        return inlineSnippet(form, base, embed.pin, siteKey, strictCsp);
      case "popup":
        return popupSnippet(form, base, embed.pin, siteKey, strictCsp);
      case "widget":
        return widgetSnippet(form, base, embed.pin, siteKey, strictCsp);
      case "page":
        return pageUrl(form, base);
      case "iframe":
        return iframeSnippet(form, base);
      case "plain":
        return plainSnippet(form, base);
    }
  });

  /** QR-Code der Formularseite als SVG (druckfähig) – rein im Browser erzeugt */
  const qr = $derived.by(() => {
    if (variant !== "page") return null;
    const q = qrcode(0, "M");
    q.addData(pageUrl(form, base));
    q.make();
    const svg = q.createSvgTag({ cellSize: 6, margin: 4, scalable: true });
    return `data:image/svg+xml;base64,${btoa(svg)}`;
  });
</script>

<section class="card">
  <div class="card-head">
    <h2>Einbinden</h2>
  </div>
  <div class="card-body stack">
    <div class="row tabs" role="tablist" aria-label="Variante">
      {#each VARIANTS as v (v.id)}
        <button
          class="btn sm"
          class:primary={variant === v.id}
          role="tab"
          aria-selected={variant === v.id}
          title={unavailable(v.id) ?? undefined}
          disabled={unavailable(v.id) !== null}
          onclick={() => (chosen = v.id)}>{v.label}</button
        >
      {/each}
    </div>

    {#if variant === "page"}
      <div class="page">
        <div class="stack">
          <div class="row">
            <a href={code} target="_blank" rel="noopener"><code>{code}</code></a>
            <CopyButton text={code} label="Link kopieren" />
          </div>
          <p class="faint small">
            Eigenständige Seite mit dem Formular aus „Gestaltung“ – zum Verlinken in Mails, Social-Media-Profilen, Signaturen oder auf Flyern.
            {#if e2e}Auch hier verschlüsselt der Browser vor dem Absenden.{/if}
            {#if needsTurnstile && !siteKey}<strong>Turnstile ist verlangt, aber <code>TURNSTILE_SITE_KEY</code> fehlt.</strong>{/if}
          </p>
          {#if qr}<a class="btn sm dl" href={qr} download={`sendseal-${form.id}.svg`}>QR-Code herunterladen (SVG)</a>{/if}
        </div>
        {#if qr}<img class="qr" src={qr} alt={`QR-Code für ${code}`} width="160" height="160" />{/if}
      </div>
    {:else}
      {#if variant === "inline" || variant === "popup" || variant === "widget"}
        <label class="check">
          <input type="checkbox" bind:checked={strictCsp} />
          <span>
            <span class="field-label">Seite mit strenger Content-Security-Policy</span>
            <span class="field-hint">
              CSS als Datei (<code>data-css="link"</code>) statt <code>&lt;style&gt;</code>: die Seite braucht dann kein <code>style-src 'unsafe-inline'</code>,
              nur <code>style-src {base.replace(/\/+$/, "")}</code> (dazu wie immer <code>script-src</code> und <code>connect-src</code>).
              Wer das CSS selbst hosten will: <code>data-css="none"</code> und <a href={`${base.replace(/\/+$/, "")}/widget.css`} target="_blank" rel="noopener">widget.css</a> herunterladen.
            </span>
          </span>
        </label>
      {/if}
      <pre class="code">{code}</pre>
      <div class="spread">
        <p class="faint small">
          {#if variant === "own"}
            Dein eigenes HTML-Formular, embed.js übernimmt Versand per AJAX, Honeypot und Zeitprüfung{#if e2e} und die Verschlüsselung{/if}. Feldnamen sind frei wählbar.
            {#if form.files}Das Datei-Feld darf beliebig heißen; Anzahl, Größe und Typ prüft embed.js schon vor dem Upload.{/if}
          {:else if variant === "inline"}
            Fertiges Formular an genau dieser Stelle der Seite. Aussehen und Felder kommen aus „Gestaltung“ – Änderungen gelten sofort, ohne den Code neu zu kopieren.
            Einzelne Werte lassen sich per Attribut überschreiben, z. B. <code>data-title</code>, <code>data-color</code>, <code>data-fields="name,email,message"</code>.
          {:else if variant === "popup"}
            Jedes Element mit <code>data-sendseal-open</code> öffnet das Formular als Dialog (Escape oder Klick daneben schließt). Der Button darf beliebig aussehen – auch ein Link im Menü geht.
          {:else if variant === "widget"}
            Schwebender Button unten rechts, öffnet das fertige Formular – eine Zeile vor <code>&lt;/body&gt;</code>. Optional <code>data-widget-position="left"</code>.
          {:else if variant === "iframe"}
            Für Baukästen und Tools, die keine Skripte erlauben, das Formular aber einrahmen können. Das kleine Skript passt die Höhe an (ohne Skript feste Höhe).
            {#if form.allowedOrigins.length > 0}Funktioniert nur auf den erlaubten Webseiten.{/if}
          {:else}
            Klassischer POST mit Weiterleitung, ohne JavaScript.
          {/if}
          {#if variant !== "own" && variant !== "plain" && variant !== "iframe"}
            {#if embed.pin}embed.js v{embed.pin.version} ist per SRI-Hash festgeschrieben.{/if}
            {#if needsTurnstile && !siteKey}Turnstile-Site-Key eintragen (oder <code>TURNSTILE_SITE_KEY</code> setzen, dann entfällt das Attribut).{/if}
          {/if}
          {#if variant === "own" && embed.pin}embed.js v{embed.pin.version} ist per SRI-Hash festgeschrieben – bei Updates den Code neu kopieren, um neue Funktionen zu bekommen.{/if}
        </p>
        <CopyButton text={code} label="Code kopieren" />
      </div>
    {/if}
  </div>
</section>

<style>
  .tabs {
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .page {
    display: flex;
    gap: 1.5rem;
    align-items: flex-start;
    justify-content: space-between;
    flex-wrap: wrap;
  }
  .page .stack {
    flex: 1 1 20rem;
  }
  .dl {
    align-self: flex-start;
  }
  .qr {
    background: #fff;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
</style>
