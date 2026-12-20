<script lang="ts">
  import { api, type Channel } from "../lib/api.js";
  import { CHANNEL_LABEL, formatDate } from "../lib/format.js";
  import { deliveryErrorText } from "../lib/channels.js";
  import { isAdmin } from "../lib/session.svelte.js";
  import { toast, toastError } from "../lib/toast.svelte.js";
  import ChannelEditor from "../components/ChannelEditor.svelte";
  import Confirm from "../components/Confirm.svelte";
  import TestButton from "../components/TestButton.svelte";

  let channels = $state<Channel[] | null>(null);
  let loadError = $state<string | null>(null);
  let editorOpen = $state(false);
  let editing = $state<Channel | null>(null);
  let deleting = $state<Channel | null>(null);
  let confirmOpen = $state(false);

  async function load() {
    try {
      channels = await api.channels.list();
      loadError = null;
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
    }
  }
  load();

  function openEditor(c: Channel | null) {
    editing = c;
    editorOpen = true;
  }

  function askDelete(c: Channel) {
    deleting = c;
    confirmOpen = true;
  }

  async function remove() {
    if (!deleting) return;
    try {
      await api.channels.remove(deleting.id);
      toast(`„${deleting.label}“ gelöscht`);
      await load();
    } catch (err) {
      toastError(err);
    }
  }
</script>

<header class="spread">
  <div>
    <h1>Kanäle</h1>
    <p class="muted">Wohin Einsendungen zugestellt werden. Ein Kanal kann von mehreren Formularen genutzt werden.</p>
  </div>
  <button class="btn primary" onclick={() => openEditor(null)}>+ Neuer Kanal</button>
</header>

<section class="card">
  {#if loadError}
    <div class="card-body"><div class="notice error">{loadError}</div></div>
  {:else if channels === null}
    <div class="empty">Lade …</div>
  {:else if channels.length === 0}
    <div class="empty stack">
      <p>Noch keine Kanäle.</p>
      <p><button class="btn primary" onclick={() => openEditor(null)}>Ersten Kanal anlegen</button></p>
    </div>
  {:else}
    <table class="list">
      <thead>
        <tr>
          <th>Bezeichnung</th>
          <th>Typ</th>
          <th>Ziel</th>
          <th>Formulare</th>
          {#if isAdmin()}<th>Besitzer</th>{/if}
          <th><span class="sr-only">Aktionen</span></th>
        </tr>
      </thead>
      <tbody>
        {#each channels as c (c.id)}
          <tr>
            <td>
              <strong>{c.label}</strong>
              <div class="faint mono">{c.id}</div>
              {#if c.health && c.health.failCount > 0}
                <div class="small health" title={c.health.lastError ? deliveryErrorText(c.health.lastError) : undefined}>
                  <span class="badge seal">⚠ {c.health.failCount} {c.health.failCount === 1 ? "Fehlschlag" : "Fehlschläge"} in Folge</span>
                  {#if c.health.lastFailedAt}<span class="faint">zuletzt {formatDate(c.health.lastFailedAt)}</span>{/if}
                  {#if c.health.alertedAt}<span class="faint">· Alarm gesendet</span>{/if}
                </div>
              {/if}
            </td>
            <td><span class="badge">{CHANNEL_LABEL[c.type]}</span></td>
            <td>
              {#if c.configOk}
                <span class="mono muted">{c.hint ?? "–"}</span>
              {:else}
                <span class="badge seal" title="Konfiguration lässt sich nicht entschlüsseln – neu eintragen">neu eintragen</span>
              {/if}
            </td>
            <td>{c.routeCount}</td>
            {#if isAdmin()}<td class="muted small">{c.ownerEmail}</td>{/if}
            <td>
              <div class="row actions">
                <TestButton channelId={c.id} label="Test" />
                <button class="btn sm" onclick={() => openEditor(c)}>Bearbeiten</button>
                <button class="btn sm ghost" onclick={() => askDelete(c)} aria-label={`${c.label} löschen`}>🗑</button>
              </div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</section>

<ChannelEditor bind:open={editorOpen} channel={editing} onsaved={load} />

<Confirm
  bind:open={confirmOpen}
  title="Kanal löschen?"
  message={deleting
    ? `„${deleting.label}“ wird gelöscht${deleting.routeCount > 0 ? ` und aus ${deleting.routeCount} Formular-Verbindung(en) entfernt` : ""}.`
    : ""}
  onconfirm={remove}
/>

<style>
  .health {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
    margin-top: 0.25rem;
  }
  .actions {
    justify-content: flex-end;
    flex-wrap: nowrap;
  }
</style>
