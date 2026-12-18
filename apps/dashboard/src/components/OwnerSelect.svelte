<script lang="ts">
  import { me } from "../lib/session.svelte.js";
  import { loadUsers, users } from "../lib/users.svelte.js";

  /** Nur für Admins: für wen wird angelegt? */
  let { value = $bindable("") }: { value?: string } = $props();

  loadUsers().catch(() => {});
  $effect(() => {
    if (!value) value = me().user.id;
  });
</script>

{#if users.list.length > 1}
  <label class="field">
    <span class="field-label">Besitzer</span>
    <select bind:value>
      {#each users.list as u (u.id)}
        <option value={u.id}>{u.email}{u.id === me().user.id ? " (du)" : ""}</option>
      {/each}
    </select>
    <span class="field-hint">Formulare können nur Kanäle desselben Besitzers nutzen.</span>
  </label>
{/if}
