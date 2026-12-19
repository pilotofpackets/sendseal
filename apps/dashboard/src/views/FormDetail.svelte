<script lang="ts">
  import { api, type FormDetail } from "../lib/api.js";
  import { WARNING_TEXT, formatDate, splitList } from "../lib/format.js";
  import { href, navigate } from "../lib/router.svelte.js";
  import { isAdmin, me } from "../lib/session.svelte.js";
  import { embedSnippet, plainSnippet, widgetSnippet } from "../lib/snippet.js";
  import { embed, loadEmbedManifest } from "../lib/embed-manifest.svelte.js";
  import { toast, toastError } from "../lib/toast.svelte.js";
  import Confirm from "../components/Confirm.svelte";
  import CopyButton from "../components/CopyButton.svelte";
  import Routes from "../components/Routes.svelte";
  import E2e from "../components/E2e.svelte";
  import FileUploads from "../components/FileUploads.svelte";

  let { id }: { id: string } = $props();

  let form = $state<FormDetail | null>(null);
  let loadError = $state<string | null>(null);
  let saving = $state(false);
  let confirmDelete = $state(false);
  let snippetMode = $state<"embed" | "widget" | "plain">("embed");

  // Bearbeitungsstand
  let name = $state("");
  let origins = $state("");
  let redirect = $state("");
  let turnstile = $state(false);

  function reset(f: FormDetail) {
    form = f;
    name = f.name;
    origins = f.allowedOrigins.join("\n");
    redirect = f.redirectUrl ?? "";
    turnstile = f.turnstileRequired;
  }

  /** Änderungen aus Kanälen/Schlüsseln übernehmen, ohne ungespeicherte Einstellungen zu verwerfen. */
  function update(f: FormDetail) {
    if (dirty) form = f;
    else reset(f);
  }

  async function load() {
    try {
      reset(await api.forms.get(id));
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
    }
  }
  load();
  loadEmbedManifest();

  const dirty = $derived(
    form !== null &&
      (name !== form.name ||
        splitList(origins).join("\n") !== form.allowedOrigins.join("\n") ||
        (redirect.trim() || null) !== form.redirectUrl ||
        turnstile !== form.turnstileRequired),
  );

  const base = $derived(me().publicBaseUrl);
  // E2E geht nur mit embed.js
  const mode = $derived(form && form.e2eMode !== "off" && snippetMode === "plain" ? "embed" : snippetMode);
  const snippet = $derived(
    form
      ? mode === "embed"
        ? embedSnippet(form, base, embed.pin)
        : mode === "widget"
          ? widgetSnippet(form, base, embed.pin)
          : plainSnippet(form, base)
      : "",
  );

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (!form) return;
    saving = true;
    try {
      reset(
        await api.forms.update(form.id, {
          name,
          allowedOrigins: splitList(origins),
          redirectUrl: redirect.trim() || null,
          turnstileRequired: turnstile,
        }),
      );
      toast("Gespeichert");
    } catch (err) {
      toastError(err);
    } finally {
      saving = false;
    }
  }

  async function toggleActive() {
    if (!form) return;
    try {
      reset(await api.forms.update(form.id, { isActive: !form.isActive }));
      toast(form.isActive ? "Formular ist wieder aktiv" : "Formular pausiert – Einsendungen werden abgelehnt");
    } catch (err) {
      toastError(err);
    }
  }

  async function remove() {
    if (!form) return;
    try {
      await api.forms.remove(form.id);
      toast(`„${form.name}“ gelöscht`);
      navigate("/forms");
    } catch (err) {
      toastError(err);
    }
  }
</script>

<a class="back faint small" href={href("/forms")}>← Alle Formulare</a>

{#if loadError}
  <div class="notice error">{loadError}</div>
{:else if !form}
  <div class="empty">Lade …</div>
{:else}
  <header class="spread">
    <div class="stack tight">
      <div class="row">
        <h1>{form.name}</h1>
        {#if form.isActive}<span class="badge ok">aktiv</span>{:else}<span class="badge">pausiert</span>{/if}
        {#if form.e2eMode !== "off"}<span class="badge seal">E2E · {form.e2eMode === "pgp" ? "PGP" : "Web"}</span>{/if}
      </div>
      <div class="row faint small">
        <span>ID <code>{form.id}</code></span>
        <CopyButton text={form.id} label="ID kopieren" />
        {#if isAdmin() && form.ownerEmail}<span>· gehört {form.ownerEmail}</span>{/if}
        <span>· angelegt {formatDate(form.createdAt)}</span>
      </div>
    </div>
    <button class="btn" onclick={toggleActive}>{form.isActive ? "Pausieren" : "Aktivieren"}</button>
  </header>

  {#if form.warnings.length > 0}
    <div class="stack tight">
      {#each form.warnings as w (w)}
        <div class="notice"><span aria-hidden="true">⚠</span><span>{WARNING_TEXT[w]}</span></div>
      {/each}
    </div>
  {/if}

  <Routes {form} onchange={update} />

  <section class="card">
    <div class="card-head"><h2>Einstellungen</h2></div>
    <form class="card-body stack" onsubmit={save}>
      <label class="field">
        <span class="field-label">Name</span>
        <input type="text" bind:value={name} required maxlength="100" />
      </label>
      <div class="grid-2">
        <label class="field">
          <span class="field-label">Erlaubte Webseiten (Origins)</span>
          <textarea bind:value={origins} rows="3" placeholder="https://example.com"></textarea>
          <span class="field-hint">Eine pro Zeile, nur Schema und Domain. Leer = alle erlaubt.</span>
        </label>
        <label class="field">
          <span class="field-label">Weiterleitung nach dem Absenden</span>
          <input type="url" bind:value={redirect} placeholder="https://example.com/danke" />
          <span class="field-hint">Für Formulare ohne JavaScript. Leer = SendSeal-Bestätigungsseite.</span>
        </label>
      </div>
      <label class="check">
        <input
          type="checkbox"
          checked={form.e2eMode !== "off" || turnstile}
          disabled={form.e2eMode !== "off"}
          onchange={(e) => (turnstile = e.currentTarget.checked)}
        />
        <span>
          <span class="field-label">Cloudflare Turnstile verlangen</span>
          <span class="field-hint">
            {form.e2eMode !== "off" ? "Bei E2E-Formularen immer an." : "Unsichtbarer Bot-Schutz, braucht TURNSTILE_SECRET."}
          </span>
        </span>
      </label>
      <div class="row">
        <button type="submit" class="btn primary" disabled={!dirty || saving}>Speichern</button>
        {#if dirty}<button type="button" class="btn ghost" onclick={() => form && reset(form)}>Verwerfen</button>{/if}
      </div>
    </form>
  </section>

  <E2e {form} onchange={update} />

  <FileUploads {form} onchange={update} />

  <section class="card">
    <div class="card-head">
      <h2>Einbinden</h2>
      <div class="row" role="tablist" aria-label="Variante">
        <button class="btn sm" class:primary={mode === "embed"} role="tab" aria-selected={mode === "embed"} onclick={() => (snippetMode = "embed")}>Mit embed.js</button>
        <button class="btn sm" class:primary={mode === "widget"} role="tab" aria-selected={mode === "widget"} onclick={() => (snippetMode = "widget")}>Kontakt-Widget</button>
        <button class="btn sm" class:primary={mode === "plain"} role="tab" aria-selected={mode === "plain"} onclick={() => (snippetMode = "plain")} disabled={form.e2eMode !== "off"}>Ohne JavaScript</button>
      </div>
    </div>
    <div class="card-body stack">
      <pre class="code">{snippet}</pre>
      <div class="spread">
        <p class="faint small">
          {#if mode === "widget"}
            Schwebender Button unten rechts mit fertigem Formular (Name, E-Mail, Nachricht) – eine Zeile vor <code>&lt;/body&gt;</code>.
            Optional: <code>data-widget-color="#9f2a2a"</code>, <code>data-widget-position="left"</code>.
            {#if form.turnstileRequired || form.e2eMode !== "off"}Turnstile-Site-Key eintragen, das Widget lädt Turnstile selbst.{/if}
          {:else if mode === "embed"}
            AJAX-Versand, Honeypot und Zeitprüfung automatisch.
            {#if embed.pin}embed.js v{embed.pin.version} ist per SRI-Hash festgeschrieben – bei Updates den Code neu kopieren, um neue Funktionen zu bekommen.{/if}
          {:else}
            Klassischer POST mit Weiterleitung.
          {/if}
          Feldnamen sind frei wählbar.
          {#if form.files}Das Datei-Feld darf beliebig heißen; Anzahl, Größe und Typ prüft embed.js schon vor dem Upload.{/if}
        </p>
        <CopyButton text={snippet} label="Code kopieren" />
      </div>
    </div>
  </section>

  <section class="card danger-zone">
    <div class="card-body spread">
      <div>
        <h3>Formular löschen</h3>
        <p class="muted small">Entfernt das Formular mit Routen und Schlüsseln. Kanäle bleiben erhalten.</p>
      </div>
      <button class="btn danger" onclick={() => (confirmDelete = true)}>Löschen …</button>
    </div>
  </section>

  <Confirm
    bind:open={confirmDelete}
    title="Formular löschen?"
    message={`„${form.name}“ wird endgültig gelöscht. Webseiten, die es noch einbinden, bekommen danach einen Fehler.`}
    onconfirm={remove}
  />
{/if}

<style>
  .back {
    text-decoration: none;
    margin-bottom: -0.75rem;
  }
  .back:hover {
    color: var(--ink);
  }
  .tight {
    gap: 0.4rem;
  }
  .danger-zone {
    border-color: color-mix(in srgb, var(--seal) 25%, var(--line));
  }
</style>
