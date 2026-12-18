<script lang="ts">
  import { api, type FormSummary } from "../lib/api.js";
  import { formatDate, splitList } from "../lib/format.js";
  import { navigate } from "../lib/router.svelte.js";
  import { isAdmin } from "../lib/session.svelte.js";
  import { toast, toastError } from "../lib/toast.svelte.js";
  import Modal from "../components/Modal.svelte";
  import OwnerSelect from "../components/OwnerSelect.svelte";

  let forms = $state<FormSummary[] | null>(null);
  let loadError = $state<string | null>(null);
  let creating = $state(false);
  let busy = $state(false);
  let name = $state("");
  let origins = $state("");
  let owner = $state("");

  async function load() {
    try {
      forms = await api.forms.list();
      loadError = null;
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
    }
  }
  load();

  async function create(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    try {
      const form = await api.forms.create({ name, allowedOrigins: splitList(origins), ...(isAdmin() && owner ? { userId: owner } : {}) });
      toast(`Formular „${form.name}“ angelegt`);
      creating = false;
      name = "";
      origins = "";
      navigate(`/forms/${form.id}`);
    } catch (err) {
      toastError(err);
    } finally {
      busy = false;
    }
  }
</script>

<header class="spread">
  <div>
    <h1>Formulare</h1>
    <p class="muted">Jedes Formular hat eine eigene ID für die Einbindung und eigene Kanäle.</p>
  </div>
  <button class="btn primary" onclick={() => (creating = true)}>+ Neues Formular</button>
</header>

<section class="card">
  {#if loadError}
    <div class="card-body"><div class="notice error">{loadError}</div></div>
  {:else if forms === null}
    <div class="empty">Lade …</div>
  {:else if forms.length === 0}
    <div class="empty stack">
      <p>Noch keine Formulare.</p>
      <p><button class="btn primary" onclick={() => (creating = true)}>Erstes Formular anlegen</button></p>
    </div>
  {:else}
    <table class="list">
      <thead>
        <tr>
          <th>Name</th>
          <th>Status</th>
          <th>Kanäle</th>
          {#if isAdmin()}<th>Besitzer</th>{/if}
          <th>Geändert</th>
        </tr>
      </thead>
      <tbody>
        {#each forms as f (f.id)}
          <tr class="clickable" onclick={() => navigate(`/forms/${f.id}`)}>
            <td>
              <a href={`#/forms/${f.id}`} class="name">{f.name}</a>
              <div class="faint mono">{f.id}</div>
            </td>
            <td>
              <div class="row">
                {#if f.isActive}<span class="badge ok">aktiv</span>{:else}<span class="badge">pausiert</span>{/if}
                {#if f.e2eMode !== "off"}<span class="badge seal" title="Ende-zu-Ende-verschlüsselt">E2E</span>{/if}
              </div>
            </td>
            <td>
              {#if f.routeCount === 0}<span class="badge warn">keine</span>{:else}{f.routeCount}{/if}
            </td>
            {#if isAdmin()}<td class="muted small">{f.ownerEmail}</td>{/if}
            <td class="muted small">{formatDate(f.updatedAt)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</section>

<Modal bind:open={creating} title="Neues Formular">
  <form id="create-form" class="stack" onsubmit={create}>
    <label class="field">
      <span class="field-label">Name</span>
      <input type="text" bind:value={name} required maxlength="100" placeholder="z. B. Kontaktformular Website" />
    </label>
    <label class="field">
      <span class="field-label">Erlaubte Webseiten (Origins)</span>
      <textarea bind:value={origins} rows="3" placeholder="https://example.com"></textarea>
      <span class="field-hint">Eine pro Zeile. Leer lassen erlaubt alle – lässt sich später ändern.</span>
    </label>
    {#if isAdmin()}<OwnerSelect bind:value={owner} />{/if}
  </form>
  {#snippet footer()}
    <button type="button" class="btn" onclick={() => (creating = false)}>Abbrechen</button>
    <button type="submit" form="create-form" class="btn primary" disabled={busy || !name.trim()}>Anlegen</button>
  {/snippet}
</Modal>

<style>
  .name {
    font-weight: 600;
    text-decoration: none;
  }
  .name:hover {
    text-decoration: underline;
  }
</style>
