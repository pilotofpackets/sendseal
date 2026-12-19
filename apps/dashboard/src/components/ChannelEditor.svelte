<script lang="ts">
  import { api, type Channel, type ChannelType, type TelegramLink as Link } from "../lib/api.js";
  import { CHANNEL_SPECS, buildConfig, randomSecret } from "../lib/channels.js";
  import { CHANNEL_LABEL } from "../lib/format.js";
  import { isAdmin, me } from "../lib/session.svelte.js";
  import { toast, toastError } from "../lib/toast.svelte.js";
  import Modal from "./Modal.svelte";
  import OwnerSelect from "./OwnerSelect.svelte";
  import TelegramLink from "./TelegramLink.svelte";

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
  // Telegram: per Deep-Link (empfohlen) oder Chat-ID von Hand
  let tgMode = $state<"link" | "manual">("link");
  let link = $state<Link | null>(null);
  let busy = $state(false);
  let error = $state<string | null>(null);

  const editing = $derived(channel !== null);
  const linkMode = $derived(!channel && type === "telegram" && tgMode === "link");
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
    link = null;
    tgMode = "link";
  });

  // Auswahlfelder mit dem ersten Wert vorbelegen
  $effect(() => {
    for (const f of CHANNEL_SPECS[type].fields) {
      if (f.input === "select" && !values[f.key] && f.options?.length) values[f.key] = f.options[0]!.value;
    }
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (linkMode) return createLink();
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
  async function createLink() {
    busy = true;
    error = null;
    try {
      link = await api.telegram.createLink(label.trim() || null, isAdmin() && owner ? owner : undefined);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  async function linked(channelId: string) {
    try {
      const c = (await api.channels.list()).find((x) => x.id === channelId);
      toast(`Telegram verbunden: „${c?.label ?? "Telegram"}“`);
      open = false;
      if (c) onsaved(c);
    } catch (err) {
      toastError(err);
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
      <input type="text" bind:value={label} required={!linkMode} maxlength="100" placeholder={linkMode ? "optional – sonst Name des Chats" : `z. B. ${CHANNEL_LABEL[type]} privat`} />
    </label>

    {#if type === "telegram" && !editing}
      <div class="row" role="radiogroup" aria-label="Verbindungsart">
        <label class="check"><input type="radio" name="tgmode" value="link" bind:group={tgMode} /> <span>Per Link verbinden <span class="faint">(empfohlen)</span></span></label>
        <label class="check"><input type="radio" name="tgmode" value="manual" bind:group={tgMode} /> <span>Chat-ID von Hand</span></label>
      </div>
    {/if}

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

    {#if linkMode}
      {#if link}
        <TelegramLink {link} onlinked={linked} />
      {:else}
        <p class="faint small">SendSeal erzeugt einen Einmal-Link (15 Minuten gültig). Öffnest du ihn und tippst „Start“, wird der Chat automatisch als Kanal angelegt – die Chat-ID musst du nicht kennen.</p>
      {/if}
    {:else if replaceConfig}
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
          {:else if f.input === "select"}
            <select bind:value={values[f.key]} required={f.required}>
              {#each f.options ?? [] as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
            </select>
          {:else if f.input === "password"}
            <input type="password" bind:value={values[f.key]} required={f.required} autocomplete="new-password" spellcheck="false" />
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
    {#if linkMode}
      <button type="submit" form="channel-form" class="btn primary" disabled={busy || !features.telegram}>{link ? "Neuen Link erzeugen" : "Link erzeugen"}</button>
    {:else}
      <button type="submit" form="channel-form" class="btn primary" disabled={busy || !label.trim()}>{editing ? "Speichern" : "Anlegen"}</button>
    {/if}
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
