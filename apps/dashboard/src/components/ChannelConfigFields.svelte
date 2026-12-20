<script lang="ts">
  /** Eingabefelder für die Zugangsdaten eines Kanals (Kanal-Editor und Import). */
  import type { ChannelType } from "../lib/api.js";
  import { CHANNEL_SPECS, randomSecret } from "../lib/channels.js";

  let { type, values = $bindable() }: { type: ChannelType; values: Record<string, string> } = $props();
  const spec = $derived(CHANNEL_SPECS[type]);

  // Auswahlfelder mit dem ersten Wert vorbelegen
  $effect(() => {
    for (const f of CHANNEL_SPECS[type].fields) {
      if (f.input === "select" && !values[f.key] && f.options?.length) values[f.key] = f.options[0]!.value;
    }
  });
</script>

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

<style>
  .nowrap {
    flex-wrap: nowrap;
  }
</style>
