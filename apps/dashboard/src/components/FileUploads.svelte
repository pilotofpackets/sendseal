<script lang="ts">
  import { api, type FileSettings, type FormDetail } from "../lib/api.js";
  import { me } from "../lib/session.svelte.js";
  import { toast, toastError } from "../lib/toast.svelte.js";

  let { form, onchange }: { form: FormDetail; onchange: (f: FormDetail) => void } = $props();

  const DEFAULTS: FileSettings = {
    maxFiles: 3,
    maxFileMb: 5,
    types: ["pdf", "jpg", "jpeg", "png", "webp", "gif", "heic", "txt", "csv", "docx", "xlsx", "odt", "ods"],
    retentionDays: 7,
  };

  const available = $derived(me().features.files);
  let enabled = $state(false);
  let maxFiles = $state(3);
  let maxFileMb = $state(5);
  let types = $state("");
  let retentionDays = $state(7);
  let busy = $state(false);

  function load(s: FileSettings | null) {
    const v = s ?? DEFAULTS;
    enabled = s !== null;
    maxFiles = v.maxFiles;
    maxFileMb = v.maxFileMb;
    types = v.types.join(", ");
    retentionDays = v.retentionDays;
  }
  $effect.pre(() => load(form.files));

  const parsedTypes = $derived(
    types
      .split(/[\s,;]+/)
      .map((t) => t.trim().toLowerCase().replace(/^\./, ""))
      .filter(Boolean),
  );
  const current = $derived(JSON.stringify(form.files));
  const next = $derived(JSON.stringify(enabled ? { maxFiles, maxFileMb, types: parsedTypes, retentionDays } : null));
  const dirty = $derived(current !== next);

  async function save(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    try {
      const f = await api.forms.update(form.id, { files: enabled ? { maxFiles, maxFileMb, types: parsedTypes, retentionDays } : null });
      toast(enabled ? "Datei-Uploads gespeichert" : "Datei-Uploads ausgeschaltet");
      onchange(f);
    } catch (err) {
      toastError(err);
    } finally {
      busy = false;
    }
  }
</script>

<section class="card">
  <div class="card-head">
    <h2>Datei-Uploads</h2>
    <span class={["badge", { ok: form.files !== null }]}>{form.files ? "an" : "aus"}</span>
  </div>
  <form class="card-body stack" onsubmit={save}>
    {#if !available && !form.files}
      <div class="notice info">
        <span aria-hidden="true">ℹ</span>
        <span>Für Anhänge braucht diese Installation einen R2-Bucket (Binding <code>FILES</code>, siehe <code>docs/setup.md</code>, Abschnitt 12).</span>
      </div>
    {/if}
    <label class="check">
      <input type="checkbox" bind:checked={enabled} disabled={!available && !form.files} />
      <span>
        <span class="field-label">Dateien annehmen</span>
        <span class="field-hint">
          Anhänge werden verschlüsselt in R2 abgelegt und nach Ablauf automatisch gelöscht. Die Kanäle bekommen nur Links.
          {#if form.e2eMode !== "off"}Bei E2E verschlüsselt schon der Browser – SendSeal sieht weder Inhalt noch Dateinamen.{/if}
        </span>
      </span>
    </label>
    {#if enabled}
      <div class="grid-3">
        <label class="field">
          <span class="field-label">Dateien pro Nachricht</span>
          <input type="number" min="1" max="5" bind:value={maxFiles} required />
        </label>
        <label class="field">
          <span class="field-label">Größe pro Datei (MB)</span>
          <input type="number" min="1" max="10" bind:value={maxFileMb} required />
        </label>
        <label class="field">
          <span class="field-label">Abrufbar (Tage)</span>
          <input type="number" min="1" max="30" bind:value={retentionDays} required />
        </label>
      </div>
      <label class="field">
        <span class="field-label">Erlaubte Dateiendungen</span>
        <input type="text" bind:value={types} placeholder="pdf, jpg, png" />
        <span class="field-hint">
          Durch Komma getrennt. Ausführbares sowie HTML/SVG wird immer abgelehnt. Dateien werden nie im Browser angezeigt, nur heruntergeladen.
          {#if form.e2eMode !== "off"}Bei E2E prüft nur der Browser die Endung (der Server sieht sie nicht).{/if}
        </span>
      </label>
    {/if}
    <div class="row">
      <button type="submit" class="btn primary" disabled={!dirty || busy || (enabled && parsedTypes.length === 0)}>Speichern</button>
      {#if dirty}<button type="button" class="btn ghost" onclick={() => load(form.files)}>Verwerfen</button>{/if}
    </div>
  </form>
</section>
