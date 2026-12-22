<script lang="ts">
  import { api, type ApiKey, type KeyScope } from "../lib/api.js";
  import { formatDate } from "../lib/format.js";
  import { toast, toastError } from "../lib/toast.svelte.js";
  import Confirm from "../components/Confirm.svelte";
  import CopyButton from "../components/CopyButton.svelte";
  import Modal from "../components/Modal.svelte";

  let keys = $state<ApiKey[] | null>(null);
  let loadError = $state<string | null>(null);
  let adding = $state(false);
  let name = $state("");
  let scope = $state<KeyScope>("read");
  let expiry = $state("90");
  let busy = $state(false);
  let created = $state<{ key: string; apiKey: ApiKey } | null>(null);
  let revoking = $state<ApiKey | null>(null);
  let confirmOpen = $state(false);

  const base = location.origin;

  async function load() {
    try {
      keys = await api.keys.list();
      loadError = null;
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
    }
  }
  load();

  function openAdd() {
    name = "";
    scope = "read";
    expiry = "90";
    created = null;
    adding = true;
  }

  async function add(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    try {
      created = await api.keys.create({ name: name.trim(), scope, expiresInDays: expiry === "never" ? null : Number(expiry) });
      await load();
    } catch (err) {
      toastError(err);
    } finally {
      busy = false;
    }
  }

  async function revoke() {
    if (!revoking) return;
    try {
      await api.keys.remove(revoking.id);
      toast(`„${revoking.name}“ widerrufen`);
      await load();
    } catch (err) {
      toastError(err);
    }
  }
</script>

<header class="spread">
  <div>
    <h1>API-Schlüssel</h1>
    <p class="muted">Für Skripte und Automationen: Formulare und Kanäle über die REST-API unter <code>/v1</code> verwalten – ohne Cloudflare Access.</p>
  </div>
  <button class="btn primary" onclick={openAdd}>+ Schlüssel erstellen</button>
</header>

<div class="notice info">
  <span aria-hidden="true">ℹ</span>
  <span>Ein Schlüssel handelt in deinem Namen und hat deine Rechte. <strong>Lesen</strong> erlaubt nur Abfragen, <strong>Schreiben</strong> auch Anlegen, Ändern, Löschen und Testnachrichten. Nachrichten selbst lassen sich nie abrufen – SendSeal speichert keine.</span>
</div>

<section class="card">
  {#if loadError}
    <div class="card-body"><div class="notice error">{loadError}</div></div>
  {:else if !keys}
    <div class="empty">Lade …</div>
  {:else if keys.length === 0}
    <div class="empty">Noch keine API-Schlüssel.</div>
  {:else}
    <table class="list">
      <thead>
        <tr><th>Name</th><th>Schlüssel</th><th>Recht</th><th>Zuletzt benutzt</th><th>Läuft ab</th><th><span class="sr-only">Aktionen</span></th></tr>
      </thead>
      <tbody>
        {#each keys as k (k.id)}
          <tr class={{ dim: k.expired }}>
            <td><strong>{k.name}</strong><div class="faint small">erstellt {formatDate(k.createdAt)}</div></td>
            <td><code>{k.prefix}…</code></td>
            <td><span class={["badge", { warn: k.scope === "write" }]}>{k.scope === "write" ? "Schreiben" : "Lesen"}</span></td>
            <td class="muted small">{k.lastUsedAt ? formatDate(k.lastUsedAt) : "nie"}</td>
            <td class="small">
              {#if k.expired}<span class="badge seal">abgelaufen</span>{:else if k.expiresAt}<span class="muted">{formatDate(k.expiresAt)}</span>{:else}<span class="muted">nie</span>{/if}
            </td>
            <td>
              <button class="btn sm ghost" onclick={() => ((revoking = k), (confirmOpen = true))} aria-label={`${k.name} widerrufen`}>🗑</button>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</section>

<section class="card">
  <div class="card-body stack">
    <h2>So geht’s</h2>
    <pre class="code">curl -H "Authorization: Bearer ssk_…" {base}/v1/forms</pre>
    <p class="muted small">Endpunkte: <code>/v1/me</code>, <code>/v1/forms</code> (mit <code>/routes</code> und <code>/keys</code>) und <code>/v1/channels</code> – gleiche Felder wie im Dashboard. Details in <code>docs/api.md</code>.</p>
  </div>
</section>

<Modal bind:open={adding} title={created ? "Schlüssel erstellt" : "API-Schlüssel erstellen"}>
  {#if created}
    <div class="stack">
      <div class="notice">
        <span aria-hidden="true">⚠</span>
        <span>Kopiere den Schlüssel jetzt – er wird <strong>nur dieses eine Mal</strong> angezeigt. Gespeichert ist nur ein Hash.</span>
      </div>
      <div class="keybox">
        <code class="key" data-testid="new-key">{created.key}</code>
        <CopyButton text={created.key} />
      </div>
      <p class="muted small">„{created.apiKey.name}“ · {created.apiKey.scope === "write" ? "Schreiben" : "Lesen"} · {created.apiKey.expiresAt ? `läuft ab am ${formatDate(created.apiKey.expiresAt)}` : "läuft nicht ab"}</p>
    </div>
  {:else}
    <form id="key-form" class="stack" onsubmit={add}>
      <label class="field">
        <span class="field-label">Name</span>
        <input bind:value={name} required maxlength="100" placeholder="z. B. n8n oder Backup-Skript" />
        <span class="field-hint">Nur für dich – damit du später weißt, wofür der Schlüssel ist.</span>
      </label>
      <label class="field">
        <span class="field-label">Recht</span>
        <select bind:value={scope}>
          <option value="read">Lesen – nur abfragen</option>
          <option value="write">Schreiben – auch anlegen, ändern, löschen</option>
        </select>
      </label>
      <label class="field">
        <span class="field-label">Gültig</span>
        <select bind:value={expiry}>
          <option value="7">7 Tage</option>
          <option value="30">30 Tage</option>
          <option value="90">90 Tage</option>
          <option value="365">1 Jahr</option>
          <option value="never">unbegrenzt</option>
        </select>
      </label>
    </form>
  {/if}
  {#snippet footer()}
    {#if created}
      <button type="button" class="btn primary" onclick={() => ((adding = false), (created = null))}>Fertig</button>
    {:else}
      <button type="button" class="btn" onclick={() => (adding = false)}>Abbrechen</button>
      <button type="submit" form="key-form" class="btn primary" disabled={busy || !name.trim()}>Erstellen</button>
    {/if}
  {/snippet}
</Modal>

<Confirm
  bind:open={confirmOpen}
  title="Schlüssel widerrufen?"
  message={revoking ? `„${revoking.name}“ (${revoking.prefix}…) funktioniert danach sofort nicht mehr. Skripte, die ihn nutzen, bekommen 401.` : ""}
  confirmLabel="Widerrufen"
  onconfirm={revoke}
/>

<style>
  tr.dim td {
    opacity: 0.6;
  }
  .keybox {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .key {
    flex: 1;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: var(--paper-2);
    font-family: var(--mono);
    word-break: break-all;
    user-select: all;
  }
</style>
