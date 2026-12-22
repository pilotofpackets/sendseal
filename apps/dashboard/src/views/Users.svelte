<script lang="ts">
  import { api, type Role, type User } from "../lib/api.js";
  import { formatDate } from "../lib/format.js";
  import { me } from "../lib/session.svelte.js";
  import { toast, toastError } from "../lib/toast.svelte.js";
  import { loadUsers, users } from "../lib/users.svelte.js";
  import Confirm from "../components/Confirm.svelte";
  import Modal from "../components/Modal.svelte";

  let loadError = $state<string | null>(null);
  let adding = $state(false);
  let email = $state("");
  let role = $state<Role>("user");
  let busy = $state(false);
  let deleting = $state<User | null>(null);
  let confirmOpen = $state(false);

  async function load() {
    try {
      await loadUsers(true);
      loadError = null;
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
    }
  }
  load();

  async function add(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    try {
      const u = await api.users.create(email.trim(), role);
      toast(`${u.email} eingetragen – jetzt noch in der Access-Policy freigeben`, "info", 6000);
      adding = false;
      email = "";
      role = "user";
      await load();
    } catch (err) {
      toastError(err);
    } finally {
      busy = false;
    }
  }

  async function changeRole(u: User, r: Role) {
    try {
      await api.users.update(u.id, r);
      toast(`${u.email} ist jetzt ${r === "admin" ? "Admin" : "Benutzer"}`);
      await load();
    } catch (err) {
      toastError(err);
      await load();
    }
  }

  async function remove() {
    if (!deleting) return;
    try {
      await api.users.remove(deleting.id);
      toast(`${deleting.email} gelöscht`);
      await load();
    } catch (err) {
      toastError(err);
    }
  }
</script>

<header class="spread">
  <div>
    <h1>Benutzer</h1>
    <p class="muted">Wer dieses SendSeal nutzen darf. Benutzer sehen nur ihre eigenen Formulare und Kanäle.</p>
  </div>
  <button class="btn primary" onclick={() => (adding = true)}>+ Benutzer eintragen</button>
</header>

<div class="notice info">
  <span aria-hidden="true">ℹ</span>
  <span>Der Login läuft über Cloudflare Access. Neue Adressen müssen zusätzlich in der Access-Policy der Anwendung stehen (Zero Trust → Access → Applications).</span>
</div>

<section class="card">
  {#if loadError}
    <div class="card-body"><div class="notice error">{loadError}</div></div>
  {:else if !users.loaded}
    <div class="empty">Lade …</div>
  {:else}
    <table class="list">
      <thead>
        <tr><th>E-Mail</th><th>Rolle</th><th>Formulare</th><th>Kanäle</th><th>Seit</th><th><span class="sr-only">Aktionen</span></th></tr>
      </thead>
      <tbody>
        {#each users.list as u (u.id)}
          {const self = $derived(u.id === me().user.id)}
          <tr>
            <td><strong>{u.email}</strong>{#if self}<span class="faint small"> (du)</span>{/if}</td>
            <td>
              <select
                aria-label={`Rolle von ${u.email}`}
                value={u.role}
                disabled={self}
                title={self ? "Die eigene Admin-Rolle lässt sich nicht entfernen" : ""}
                onchange={(e) => changeRole(u, e.currentTarget.value as Role)}
              >
                <option value="admin">Admin</option>
                <option value="user">Benutzer</option>
              </select>
            </td>
            <td>{u.formCount}</td>
            <td>{u.channelCount}</td>
            <td class="muted small">{formatDate(u.createdAt)}</td>
            <td>
              {#if !self}
                <button class="btn sm ghost" onclick={() => ((deleting = u), (confirmOpen = true))} aria-label={`${u.email} löschen`}>🗑</button>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</section>

<Modal bind:open={adding} title="Benutzer eintragen">
  <form id="user-form" class="stack" onsubmit={add}>
    <label class="field">
      <span class="field-label">E-Mail-Adresse</span>
      <input type="email" bind:value={email} required maxlength="254" placeholder="kunde@example.com" />
      <span class="field-hint">Mit dieser Adresse meldet sich die Person bei Cloudflare Access an.</span>
    </label>
    <label class="field">
      <span class="field-label">Rolle</span>
      <select bind:value={role}>
        <option value="user">Benutzer – nur eigene Formulare und Kanäle</option>
        <option value="admin">Admin – alles, inkl. Benutzerverwaltung</option>
      </select>
    </label>
  </form>
  {#snippet footer()}
    <button type="button" class="btn" onclick={() => (adding = false)}>Abbrechen</button>
    <button type="submit" form="user-form" class="btn primary" disabled={busy || !email.trim()}>Eintragen</button>
  {/snippet}
</Modal>

<Confirm
  bind:open={confirmOpen}
  title="Benutzer löschen?"
  message={deleting
    ? `${deleting.email} wird gelöscht – zusammen mit ${deleting.formCount} Formular(en) und ${deleting.channelCount} Kanal/Kanälen. Das lässt sich nicht rückgängig machen.`
    : ""}
  onconfirm={remove}
/>

<style>
  td select {
    width: auto;
  }
</style>
