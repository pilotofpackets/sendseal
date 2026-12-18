<script lang="ts">
  import { api, type Channel, type ChannelType } from "../lib/api.js";
  import { CHANNEL_SPECS, buildConfig, randomSecret } from "../lib/channels.js";
  import { CHANNEL_LABEL } from "../lib/format.js";
  import { isAdmin, me } from "../lib/session.svelte.js";
  import { toast, toastError } from "../lib/toast.svelte.js";
  import Modal from "./Modal.svelte";
  import OwnerSelect from "./OwnerSelect.svelte";

  let {
    open = $bindable(false),
    channel = null,
    ownerId = null,
    onsaved,
  }: { open?: boolean; channel?: Channel | null; ownerId?: string | null; onsaved: (c: Channel) => void } = $props();

  let type = $state<ChannelType>("email");
  let label = $state("");
  let values = $state<Record<string, string>>({});
  let replaceConfig = $state(true);
  let owner = $state("");
  let busy = $state(false);
  let error = $state<string | null>(null);

  const editing = $derived(channel !== null);
  const spec = $derived(CHANNEL_SPECS[type]);
  const features = $derived(me().features);

  // Beim Öffnen zurücksetzen
  $effect(() => {
    if (!open) return;
    type = channel?.type ?? "email";
    label = channel?.label ?? "";
    values = {};
    replaceConfig = channel === null;
    owner = ownerId ?? "";
    error = null;
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = null;
    try {
      const saved = channel
        ? await api.channels.update(channel.id, { label, ...(replaceConfig ? { config: buildConfig(type, values) } : {}) })
        : await api.channels.create({ type, label, config: buildConfig(type, values), ...(isAdmin() && owner ? { userId: owner } : {}) });
      toast(editing ? "Kanal gespeichert" : `Kanal „${saved.label}“ angelegt`);
      open = false;
      onsaved(saved);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      if (!(err instanceof Error)) toastError(err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal bind:open title={editing ? "Kanal bearbeiten" : "Neuer Kanal"}>
  <form id="channel-form" class="stack" onsubmit={submit} autocomplete="off">
    {#if !editing}
      <fieldset class="types">
        <legend class="field-label">Typ</legend>
        {#each me().channelTypes as t (t)}
          <label class="type" class:selected={type === t}>
            <input type="radio" name="type" value={t} bind:group={type} />
            {CHANNEL_LABEL[t]}
          </label>
        {/each}
      </fieldset>
    {/if}

    {#if !editing && isAdmin() && !ownerId}<OwnerSelect bind:value={owner} />{/if}

    <label class="field">
      <span class="field-label">Bezeichnung</span>
      <input type="text" bind:value={label} required maxlength="100" placeholder={`z. B. ${CHANNEL_LABEL[type]} privat`} />
    </label>

    {#if type === "email" && !features.email}
      <div class="notice">Email Routing ist auf dem Server nicht eingerichtet (MAILER/MAIL_FROM) – E-Mails können noch nicht zugestellt werden.</div>
    {/if}
    {#if type === "telegram" && !features.telegram}
      <div class="notice">TELEGRAM_BOT_TOKEN ist nicht gesetzt – Telegram kann noch nicht zugestellt werden.</div>
    {/if}

    {#if editing}
      <label class="check">
        <input type="checkbox" bind:checked={replaceConfig} />
        <span>
          <span class="field-label">Ziel neu eintragen</span>
          <span class="field-hint">Das gespeicherte Ziel wird aus Sicherheitsgründen nicht angezeigt{channel?.hint ? ` (aktuell ${channel.hint})` : ""}.</span>
        </span>
      </label>
    {/if}

    {#if replaceConfig}
      <p class="faint small">{spec.help}</p>
      {#each spec.fields as f (f.key)}
        <label class="field">
          <span class="field-label">{f.label}</span>
          {#if f.input === "secret" && f.key === "secret"}
            <div class="row nowrap">
              <input type="text" class="mono" bind:value={values[f.key]} required={f.required} minlength="16" spellcheck="false" />
              <button type="button" class="btn sm" onclick={() => (values[f.key] = randomSecret())}>Erzeugen</button>
            </div>
          {:else if f.input === "secret"}
            <input type="url" class="mono" bind:value={values[f.key]} required={f.required} placeholder={f.placeholder} spellcheck="false" />
          {:else if f.input === "number"}
            <input type="text" inputmode="numeric" pattern="-?[0-9]+" bind:value={values[f.key]} required={f.required} placeholder={f.placeholder} />
          {:else}
            <input type={f.input} bind:value={values[f.key]} required={f.required} placeholder={f.placeholder} spellcheck="false" />
          {/if}
          {#if f.hint}<span class="field-hint">{f.hint}</span>{/if}
        </label>
      {/each}
      <p class="faint small">🔒 Wird verschlüsselt gespeichert und nie wieder im Klartext angezeigt.</p>
    {/if}

    {#if error}<div class="notice error">{error}</div>{/if}
  </form>
  {#snippet footer()}
    <button type="button" class="btn" onclick={() => (open = false)}>Abbrechen</button>
    <button type="submit" form="channel-form" class="btn primary" disabled={busy || !label.trim()}>{editing ? "Speichern" : "Anlegen"}</button>
  {/snippet}
</Modal>

<style>
  .types {
    border: 0;
    padding: 0;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .types legend {
    margin-bottom: 0.4rem;
  }
  .type {
    padding: 0.35rem 0.7rem;
    border: 1px solid var(--line-2);
    border-radius: 999px;
    cursor: pointer;
    font-size: 0.88rem;
    font-weight: 550;
  }
  .type input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
  .type.selected {
    background: var(--seal);
    border-color: var(--seal);
    color: var(--seal-ink);
  }
  .type:has(input:focus-visible) {
    outline: 3px solid var(--focus);
  }
  .nowrap {
    flex-wrap: nowrap;
  }
</style>
