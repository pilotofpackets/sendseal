<script lang="ts">
  import { api, type FormDetail, type UiField, type UiSettings } from "../lib/api.js";
  import { me } from "../lib/session.svelte.js";
  import { toast, toastError } from "../lib/toast.svelte.js";

  let { form, onchange }: { form: FormDetail; onchange: (f: FormDetail) => void } = $props();

  const FIELDS: { id: UiField; label: string; hint?: string }[] = [
    { id: "name", label: "Name" },
    { id: "email", label: "E-Mail" },
    { id: "phone", label: "Telefon" },
    { id: "subject", label: "Betreff" },
    { id: "message", label: "Nachricht" },
    { id: "file", label: "Datei-Anhang", hint: "nur mit Datei-Uploads" },
  ];

  let title = $state("");
  let intro = $state("");
  let fields = $state<UiField[]>([]);
  let submit = $state("");
  let color = $state("#9f2a2a");
  let success = $state("");
  let privacyUrl = $state("");
  let hostedPage = $state(false);
  let lang = $state<UiSettings["lang"]>("auto");
  let busy = $state(false);

  function load(u: UiSettings) {
    title = u.title;
    intro = u.intro;
    fields = [...u.fields];
    submit = u.submit;
    color = u.color;
    success = u.success;
    privacyUrl = u.privacyUrl;
    hostedPage = u.hostedPage;
    lang = u.lang ?? "auto";
  }
  $effect.pre(() => load(form.ui));

  function toggle(id: UiField, on: boolean) {
    // Reihenfolge wie in FIELDS halten
    const set = new Set(fields);
    if (on) set.add(id);
    else set.delete(id);
    fields = FIELDS.map((f) => f.id).filter((f) => set.has(f));
  }

  const next = $derived<UiSettings>({
    title: title.trim(),
    intro: intro.trim(),
    fields,
    submit: submit.trim(),
    color,
    success: success.trim(),
    privacyUrl: privacyUrl.trim(),
    hostedPage,
    lang,
  });
  const dirty = $derived(JSON.stringify(next) !== JSON.stringify(form.ui));
  const valid = $derived(
    next.title !== "" && next.submit !== "" && (fields.includes("email") || fields.includes("message")) && (next.privacyUrl === "" || next.privacyUrl.startsWith("https://")),
  );
  const page = $derived(`${me().publicBaseUrl.replace(/\/+$/, "")}/f/${form.id}`);

  async function save(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    try {
      const f = await api.forms.update(form.id, { ui: next });
      toast("Gestaltung gespeichert – gilt sofort überall, wo das fertige Formular eingebunden ist");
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
    <h2>Gestaltung</h2>
    <span class="faint small">für eingebettetes Formular, Pop-up, Widget und Formularseite</span>
  </div>
  <form class="card-body stack" onsubmit={save}>
    <div class="grid-2">
      <label class="field">
        <span class="field-label">Überschrift</span>
        <input type="text" bind:value={title} required maxlength="100" />
      </label>
      <label class="field">
        <span class="field-label">Beschriftung des Buttons</span>
        <input type="text" bind:value={submit} required maxlength="40" />
      </label>
    </div>
    <label class="field">
      <span class="field-label">Einleitung</span>
      <textarea bind:value={intro} rows="2" maxlength="1000" placeholder="Wir melden uns in der Regel innerhalb eines Werktags."></textarea>
      <span class="field-hint">Optional, reiner Text. Leerzeile = neuer Absatz.</span>
    </label>
    <fieldset class="field">
      <legend class="field-label">Felder</legend>
      <div class="row wrap">
        {#each FIELDS as f (f.id)}
          <label class="check inline">
            <input type="checkbox" checked={fields.includes(f.id)} onchange={(e) => toggle(f.id, e.currentTarget.checked)} disabled={f.id === "file" && !form.files && !fields.includes("file")} />
            <span>{f.label}{#if f.hint && !form.files}<span class="faint small"> ({f.hint})</span>{/if}</span>
          </label>
        {/each}
      </div>
      <span class="field-hint">
        E-Mail oder Nachricht muss dabei sein. Feldnamen in der Nachricht: name, email, telefon, betreff, nachricht, anhang.
        {#if form.e2eMode !== "off"}Bei E2E werden alle Felder im Browser verschlüsselt.{/if}
      </span>
    </fieldset>
    <label class="field">
      <span class="field-label">Sprache der festen Texte</span>
      <select bind:value={lang}>
        <option value="auto">Automatisch (Sprache der Webseite bzw. des Browsers)</option>
        <option value="de">Deutsch</option>
        <option value="en">Englisch</option>
      </select>
      <span class="field-hint">
        Gilt für Feldbeschriftungen, Status- und Fehlermeldungen. Unveränderte Standardtexte (Überschrift, Button) werden mit übersetzt; eigene Texte bleiben, wie sie sind.
        Auf der Webseite überschreibbar mit <code>data-lang="en"</code>.
      </span>
    </label>
    <div class="grid-2">
      <label class="field">
        <span class="field-label">Akzentfarbe</span>
        <span class="row">
          <input type="color" bind:value={color} class="swatch" aria-label="Farbe wählen" />
          <code>{color}</code>
        </span>
      </label>
      <label class="field">
        <span class="field-label">Link zur Datenschutzerklärung</span>
        <input type="url" bind:value={privacyUrl} placeholder="https://example.com/datenschutz" maxlength="500" />
        <span class="field-hint">Gesetzt = Pflicht-Häkchen „Ich habe die Datenschutzerklärung gelesen“.</span>
      </label>
    </div>
    <label class="field">
      <span class="field-label">Text nach dem Absenden</span>
      <input type="text" bind:value={success} maxlength="300" placeholder="Danke! Deine Nachricht ist angekommen." />
    </label>
    <label class="check">
      <input type="checkbox" bind:checked={hostedPage} />
      <span>
        <span class="field-label">Eigene Formularseite</span>
        <span class="field-hint">
          Öffentliche Seite unter <code>{page}</code> – zum Verlinken, als QR-Code oder per iframe.
          {#if form.allowedOrigins.length > 0}Als iframe nur auf den erlaubten Webseiten.{/if}
        </span>
      </span>
    </label>
    <div class="row">
      <button type="submit" class="btn primary" disabled={!dirty || busy || !valid}>Speichern</button>
      {#if dirty}<button type="button" class="btn ghost" onclick={() => load(form.ui)}>Verwerfen</button>{/if}
      {#if form.ui.hostedPage && form.isActive}<a class="btn ghost" href={page} target="_blank" rel="noopener">Seite ansehen ↗</a>{/if}
    </div>
  </form>
</section>

<style>
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
  }
  .wrap {
    flex-wrap: wrap;
    gap: 0.5rem 1.25rem;
  }
  .check.inline {
    align-items: center;
  }
  .swatch {
    width: 3rem;
    height: 2.25rem;
    padding: 0.15rem;
    cursor: pointer;
  }
</style>
