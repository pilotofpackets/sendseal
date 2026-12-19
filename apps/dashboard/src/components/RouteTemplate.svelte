<script lang="ts">
  /** Vorlage einer Route: eigener Betreff und Text mit Platzhaltern, mit Live-Vorschau. */
  import { TEMPLATE_LIMITS, applyTemplate, parseTemplate, type Submission } from "@sendseal/shared";
  import { api, type FormDetail, type Route } from "../lib/api.js";
  import { toast } from "../lib/toast.svelte.js";
  import Modal from "./Modal.svelte";

  let {
    open = $bindable(false),
    form,
    route,
    onchange,
  }: { open?: boolean; form: FormDetail; route: Route | null; onchange: (f: FormDetail) => void } = $props();

  let subject = $state("");
  let body = $state("");
  let busy = $state(false);
  let error = $state<string | null>(null);
  let bodyEl: HTMLTextAreaElement | undefined = $state();

  $effect(() => {
    if (!open || !route) return;
    subject = route.template?.subject ?? "";
    body = route.template?.body ?? "";
    error = null;
  });

  const e2e = $derived(form.e2eMode !== "off");
  const VARS: [string, string][] = [
    ["{{fields}}", "alle Felder"],
    ["{{name}}", "Feld „name“"],
    ["{{form}}", "Formularname"],
    ["{{subject}}", "Betreff des Absenders"],
    ["{{time}}", "Eingang"],
    ["{{origin}}", "Webseite"],
    ["{{page}}", "Seite (Pfad)"],
    ["{{country}}", "Land"],
  ];

  // Vorschau mit Beispieldaten (bei E2E: nur Klartext-Felder sichtbar)
  const sample = $derived.by((): Submission => {
    const fields = { name: "Ada Lovelace", email: "ada@example.com", nachricht: "Ich interessiere mich für euer Angebot.\nBitte ruft mich zurück." };
    return {
      id: "sub_beispiel",
      formId: form.id,
      formName: form.name,
      fields: e2e ? {} : fields,
      subject: "Anfrage",
      replyTo: null,
      envelope: e2e
        ? { v: 1, alg: "pgp", kid: "k", ct: "", plain: Object.fromEntries(form.e2ePlainFields.map((f) => [f, f in fields ? fields[f as keyof typeof fields] : "…"])) }
        : null,
      meta: { receivedAt: new Date().toISOString(), origin: "https://example.com", country: "DE" },
    };
  });
  const preview = $derived.by(() => {
    try {
      return applyTemplate(parseTemplate({ subject, body }), sample).presentation ?? null;
    } catch {
      return null;
    }
  });

  function insert(v: string) {
    if (!bodyEl) return;
    const start = bodyEl.selectionStart ?? body.length;
    const end = bodyEl.selectionEnd ?? body.length;
    body = body.slice(0, start) + v + body.slice(end);
    queueMicrotask(() => {
      bodyEl?.focus();
      bodyEl?.setSelectionRange(start + v.length, start + v.length);
    });
  }

  async function save(e: SubmitEvent, reset = false) {
    e.preventDefault();
    if (!route) return;
    busy = true;
    error = null;
    try {
      onchange(await api.forms.updateRoute(form.id, route.id, { template: reset ? null : { subject, body } }));
      toast(reset ? "Standard-Darstellung wiederhergestellt" : "Vorlage gespeichert");
      open = false;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal bind:open title={route ? `Vorlage für „${route.channel.label}“` : "Vorlage"} wide>
  <form id="tpl-form" class="stack" onsubmit={(e) => save(e)}>
    <label class="field">
      <span class="field-label">Betreff / Überschrift</span>
      <input type="text" bind:value={subject} maxlength={TEMPLATE_LIMITS.subject} placeholder={`Neue Nachricht über „${form.name}“`} />
    </label>
    <label class="field">
      <span class="field-label">Text</span>
      <textarea bind:this={bodyEl} bind:value={body} rows="7" maxlength={TEMPLATE_LIMITS.body} placeholder="Leer = alle Felder als Liste"></textarea>
    </label>
    <div class="row vars">
      {#each VARS as [v, label] (v)}
        <button type="button" class="btn sm ghost" title={label} onclick={() => insert(v)}><code>{v}</code></button>
      {/each}
    </div>
    <p class="faint small">
      Platzhalter: <code>{"{{feldname}}"}</code> wie im HTML (<code>name="…"</code>). Reiner Text, Formatierung und Escaping übernimmt jeder Kanal. Webhooks bekommen weiterhin alle Daten strukturiert.
      {#if e2e}Bei E2E sind nur unverschlüsselt erlaubte Felder lesbar, andere werden zu 🔒.{/if}
    </p>
    {#if preview && (preview.title || preview.body)}
      <div class="preview">
        <div class="faint small">Vorschau mit Beispieldaten</div>
        {#if preview.title}<strong>{preview.title}</strong>{/if}
        {#if preview.body}<div class="pre">{preview.body}</div>{/if}
      </div>
    {/if}
    {#if error}<div class="notice error">{error}</div>{/if}
  </form>
  {#snippet footer()}
    {#if route?.template}
      <button type="button" class="btn ghost" disabled={busy} onclick={(e) => save(e as unknown as SubmitEvent, true)}>Zurücksetzen</button>
    {/if}
    <button type="button" class="btn" onclick={() => (open = false)}>Abbrechen</button>
    <button type="submit" form="tpl-form" class="btn primary" disabled={busy}>Speichern</button>
  {/snippet}
</Modal>

<style>
  .vars {
    gap: 0.25rem;
  }
  .preview {
    display: grid;
    gap: 0.35rem;
    padding: 0.8rem 1rem;
    border: 1px dashed var(--line);
    border-radius: var(--radius-sm);
    background: var(--paper-2);
  }
  .pre {
    white-space: pre-wrap;
    word-break: break-word;
  }
</style>
