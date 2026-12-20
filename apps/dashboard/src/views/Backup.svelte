<script lang="ts">
  import { api, type ConfigImportResult } from "../lib/api.js";
  import { isAdmin } from "../lib/session.svelte.js";
  import { toast, toastError } from "../lib/toast.svelte.js";
  import FilePicker from "../components/FilePicker.svelte";
  import ChannelConfigFields from "../components/ChannelConfigFields.svelte";
  import { buildConfig } from "../lib/channels.js";
  import { CHANNEL_LABEL } from "../lib/format.js";

  let secrets = $state<"encrypted" | "none">("encrypted");
  let exporting = $state(false);

  let fileName = $state<string | null>(null);
  let parsed = $state<unknown>(null);
  let preview = $state<ConfigImportResult | null>(null);
  let importError = $state<string | null>(null);
  let busy = $state(false);
  /** eingegebene Zugangsdaten pro Kanal-ID (für Kanäle ohne Zugangsdaten in der Datei) */
  let creds = $state<Record<string, Record<string, string>>>({});

  async function download() {
    exporting = true;
    try {
      const text = await api.config.export(secrets);
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `sendseal-config-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast("Konfiguration exportiert");
    } catch (err) {
      toastError(err);
    } finally {
      exporting = false;
    }
  }

  async function choose(file: File) {
    reset();
    fileName = file.name;
    if (file.size > 2 * 1024 * 1024) {
      importError = "Die Datei ist größer als 2 MB.";
      return;
    }
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      importError = "Keine gültige JSON-Datei.";
      return;
    }
    busy = true;
    try {
      preview = await api.config.import(parsed, true);
      creds = Object.fromEntries(preview.missingConfig.map((m) => [m.id, {}]));
    } catch (err) {
      importError = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  /** Datei mit den eingegebenen Zugangsdaten ergänzen (Klartext, der Server prüft und verschlüsselt sie) */
  function withSecrets(file: unknown): unknown {
    if (!preview?.missingConfig.length) return file;
    const f = structuredClone($state.snapshot(file)) as { channels?: { id: string; config?: unknown; configEncrypted?: string }[] };
    for (const m of preview.missingConfig) {
      const ch = f.channels?.find((c) => c.id === m.id);
      if (!ch) continue;
      delete ch.configEncrypted;
      ch.config = buildConfig(m.type, creds[m.id] ?? {});
    }
    return f;
  }

  async function apply(e?: SubmitEvent) {
    e?.preventDefault();
    if (!parsed) return;
    busy = true;
    try {
      const res = await api.config.import(withSecrets(parsed), false);
      toast(`Übernommen: ${res.summary.forms.created.length + res.summary.forms.updated.length} Formulare, ${res.summary.channels.created.length + res.summary.channels.updated.length} Kanäle`);
      reset();
    } catch (err) {
      toastError(err);
    } finally {
      busy = false;
    }
  }

  function reset() {
    fileName = null;
    parsed = null;
    preview = null;
    importError = null;
    creds = {};
  }

  const count = (x: { created: string[]; updated: string[] }) =>
    [x.created.length ? `${x.created.length} neu` : "", x.updated.length ? `${x.updated.length} überschrieben` : ""].filter(Boolean).join(", ") || "keine";
</script>

<header class="spread">
  <div>
    <h1>Sicherung</h1>
    <p class="muted">Formulare, Kanäle und Regeln als Datei sichern, auf eine andere Installation umziehen oder in Git verwalten.</p>
  </div>
</header>

<section class="card">
  <div class="card-head"><h2>Exportieren</h2><span class="faint small">deine Formulare und Kanäle{isAdmin() ? " + Systemeinstellungen" : ""}</span></div>
  <div class="card-body stack">
    <fieldset class="stack tight">
      <legend class="field-label">Zugangsdaten der Kanäle</legend>
      <label class="choice">
        <input type="radio" bind:group={secrets} value="encrypted" />
        <span>
          <strong>verschlüsselt mitnehmen</strong>
          <span class="field-hint">Nur auf Installationen mit demselben <code>SECRETS_KEY</code> wieder lesbar – gut für Sicherungen.</span>
        </span>
      </label>
      <label class="choice">
        <input type="radio" bind:group={secrets} value="none" />
        <span>
          <strong>weglassen</strong>
          <span class="field-hint">Die Datei enthält keine Geheimnisse und passt z. B. in ein Git-Repository. Beim Import bleiben die Zugangsdaten vorhandener Kanäle erhalten.</span>
        </span>
      </label>
    </fieldset>
    <p class="faint small">
      Zugangsdaten im Klartext (für einen Umzug mit neuem Schlüssel) gibt es nur über die CLI des Betreibers:
      <code>pnpm cli config:export --user … --secrets plain --out sendseal.json</code>
    </p>
    <div class="row">
      <button class="btn primary" onclick={download} disabled={exporting}>{exporting ? "Exportiere …" : "Datei herunterladen"}</button>
    </div>
  </div>
</section>

<section class="card">
  <div class="card-head"><h2>Importieren</h2><span class="faint small">legt an oder überschreibt nach ID – löscht nichts anderes</span></div>
  <div class="card-body stack">
    <div class="field">
      <span class="field-label">Konfigurationsdatei</span>
      <FilePicker accept="application/json,.json" hint="JSON, höchstens 2 MB" {fileName} disabled={busy} onfile={choose} />
      <span class="field-hint">Erst kommt ein Probelauf: Du siehst, was sich ändert, bevor etwas gespeichert wird.</span>
    </div>

    {#if busy && !preview}
      <p class="muted">Prüfe {fileName} …</p>
    {/if}
    {#if importError}
      <div class="notice error" role="alert">{importError}</div>
    {/if}
    {#if preview}
      <div class="preview" aria-live="polite">
        <h3>Probelauf für {fileName}</h3>
        <dl>
          <dt>Kanäle</dt><dd>{count(preview.summary.channels)}</dd>
          <dt>Formulare</dt><dd>{count(preview.summary.forms)}</dd>
          <dt>Schlüssel und Routen</dt><dd>{preview.summary.keys} Schlüssel, {preview.summary.routes} Routen</dd>
          {#if isAdmin()}<dt>Systemeinstellungen</dt><dd>{preview.summary.settings ? "werden übernommen" : "nicht in der Datei"}</dd>{/if}
        </dl>
        {#if preview.summary.forms.updated.length}
          <p class="faint small">Bei überschriebenen Formularen gelten Routen und Schlüssel danach genau so, wie sie in der Datei stehen.</p>
        {/if}
        {#if preview.warnings.length}
          <ul class="warnings">
            {#each preview.warnings as w (w)}<li>{w}</li>{/each}
          </ul>
        {/if}
        <form class="stack" onsubmit={apply} autocomplete="off">
          {#if preview.missingConfig.length}
            <div class="notice">
              <span aria-hidden="true">🔑</span>
              <span>
                <strong>Zugangsdaten fehlen für {preview.missingConfig.length === 1 ? "einen Kanal" : `${preview.missingConfig.length} Kanäle`}.</strong>
                {#if preview.missingConfig.some((m) => m.reason === "none")}Die Datei wurde ohne Zugangsdaten exportiert.{/if}
                {#if preview.missingConfig.some((m) => m.reason === "other_key")}Ein Teil ist mit dem <code>SECRETS_KEY</code> einer anderen Installation verschlüsselt.{/if}
                Bitte hier neu eintragen – sie werden verschlüsselt gespeichert.
              </span>
            </div>
            {#each preview.missingConfig as m (m.id)}
              <fieldset class="secrets stack">
                <legend>{m.label} <span class="faint">· {CHANNEL_LABEL[m.type]}</span></legend>
                <ChannelConfigFields type={m.type} bind:values={creds[m.id]!} />
              </fieldset>
            {/each}
          {/if}
          <div class="row">
            <button type="submit" class="btn primary" disabled={busy}>{busy ? "Übernehme …" : "Übernehmen"}</button>
            <button type="button" class="btn ghost" onclick={reset} disabled={busy}>Verwerfen</button>
          </div>
        </form>
      </div>
    {/if}
  </div>
</section>

<style>
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
  }
  .tight {
    gap: 0.5rem;
  }
  .choice {
    display: flex;
    gap: 0.6rem;
    align-items: flex-start;
    cursor: pointer;
  }
  .choice input {
    margin-top: 0.25rem;
  }
  .choice > span {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }
  .preview {
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .preview h3 {
    margin: 0;
    font-size: 1rem;
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.35rem 1.25rem;
    margin: 0;
  }
  dt {
    color: var(--ink-2);
  }
  dd {
    margin: 0;
    font-weight: 550;
  }
  .secrets {
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 0.75rem 1rem 1rem;
    margin: 0;
  }
  .secrets legend {
    font-weight: 600;
    padding: 0 0.35rem;
  }
  .warnings {
    margin: 0;
    padding-left: 1.1rem;
    color: var(--ink-2);
    font-size: 0.9rem;
  }
</style>
