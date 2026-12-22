<script lang="ts">
  /** Fehlgeschlagene Zustellungen (erneut senden, entfernen) und – für Admins – Alarm und Aufbewahrung. */
  import { api, type Channel, type DeliveryFailure, type SystemSettings } from "../lib/api.js";
  import { deliveryErrorText } from "../lib/channels.js";
  import { CHANNEL_LABEL, formatDate } from "../lib/format.js";
  import { isAdmin } from "../lib/session.svelte.js";
  import { toast, toastError } from "../lib/toast.svelte.js";
  import Confirm from "../components/Confirm.svelte";

  let failures = $state<DeliveryFailure[] | null>(null);
  let loadError = $state<string | null>(null);
  let busyId = $state<string | null>(null);
  let removing = $state<DeliveryFailure | null>(null);
  let confirmOpen = $state(false);

  async function load() {
    try {
      failures = await api.failures.list();
      loadError = null;
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
    }
  }
  load();

  async function resend(f: DeliveryFailure) {
    busyId = f.id;
    try {
      const r = await api.failures.resend(f.id);
      if (r.result.delivered) toast(`Erneut zugestellt an „${f.channel.label}“`);
      else toastError(new Error(`Wieder fehlgeschlagen: ${deliveryErrorText(r.result.error)}`));
      failures = (failures ?? []).map((x) => (x.id === f.id ? r.failure : x));
    } catch (err) {
      toastError(err);
      await load();
    } finally {
      busyId = null;
    }
  }

  async function remove() {
    if (!removing) return;
    try {
      await api.failures.remove(removing.id);
      failures = (failures ?? []).filter((x) => x.id !== removing!.id);
      toast("Eintrag entfernt");
    } catch (err) {
      toastError(err);
    }
  }

  // ---------- Einstellungen (Admins) ----------
  let settings = $state<SystemSettings | null>(null);
  let channels = $state<Channel[]>([]);
  let alertChannelId = $state("");
  let retention = $state(0);
  let threshold = $state(3);
  let reportChannelId = $state("");
  let saving = $state(false);

  async function loadSettings() {
    if (!isAdmin()) return;
    try {
      [settings, channels] = await Promise.all([api.settings.get(), api.channels.list()]);
      alertChannelId = settings.alertChannelId ?? "";
      retention = settings.failureRetentionHours;
      threshold = settings.alertThreshold;
      reportChannelId = settings.reportChannelId ?? "";
    } catch (err) {
      toastError(err);
    }
  }
  loadSettings();

  const verified = $derived(channels.filter((c) => c.verified));
  const dirty = $derived(
    settings !== null &&
      ((settings.alertChannelId ?? "") !== alertChannelId || settings.failureRetentionHours !== retention || settings.alertThreshold !== threshold || (settings.reportChannelId ?? "") !== reportChannelId),
  );

  async function saveSettings(e: SubmitEvent) {
    e.preventDefault();
    saving = true;
    try {
      settings = await api.settings.update({ alertChannelId: alertChannelId || null, failureRetentionHours: retention, alertThreshold: threshold, reportChannelId: reportChannelId || null });
      toast("Einstellungen gespeichert");
      await load();
    } catch (err) {
      toastError(err);
    } finally {
      saving = false;
    }
  }

  async function alertTest() {
    try {
      const ok = await api.settings.alertTest();
      if (ok) toast("Testalarm verschickt");
      else toastError(new Error("Testalarm konnte nicht zugestellt werden – Kanal mit „Test“ prüfen."));
    } catch (err) {
      toastError(err);
    }
  }

  async function reportTest() {
    try {
      const ok = await api.settings.reportTest();
      if (ok) toast("Bericht für den laufenden Monat verschickt");
      else toastError(new Error("Bericht konnte nicht zugestellt werden – Kanal mit „Test“ prüfen."));
    } catch (err) {
      toastError(err);
    }
  }

  const open = $derived((failures ?? []).filter((f) => !f.resentAt).length);
</script>

<header class="spread">
  <div>
    <h1>Zustellung</h1>
    <p class="muted">Nachrichten, die ein Kanal auch nach allen Wiederholungen und dem Ersatzkanal nicht annehmen wollte (letzte 30 Tage).</p>
  </div>
</header>

<section class="card">
  {#if loadError}
    <div class="card-body"><div class="notice error">{loadError}</div></div>
  {:else if !failures}
    <div class="empty">Lade …</div>
  {:else if failures.length === 0}
    <div class="empty">Keine fehlgeschlagenen Zustellungen. 🎉</div>
  {:else}
    <div class="card-head">
      <h2>{open} offen</h2>
      <span class="faint small">{failures.length} insgesamt</span>
    </div>
    <table class="list">
      <thead>
        <tr><th>Zeit</th><th>Formular</th><th>Kanal</th><th>Fehler</th><th><span class="sr-only">Aktionen</span></th></tr>
      </thead>
      <tbody>
        {#each failures as f (f.id)}
          <tr class={{ dim: f.resentAt !== null }}>
            <td class="small">{formatDate(f.failedAt)}<div class="faint mono">{f.submissionId}</div></td>
            <td><a href={`#/forms/${f.formId}`}>{f.formName}</a></td>
            <td><span class="badge">{CHANNEL_LABEL[f.channel.type] ?? f.channel.type}</span> {f.channel.label}{#if !f.channel.id}<span class="faint small"> (gelöscht)</span>{/if}</td>
            <td class="small">
              {deliveryErrorText(f.error)}
              <div class="faint">{f.attempts} {f.attempts === 1 ? "Versuch" : "Versuche"}{#if f.resentAt}{` · erneut zugestellt ${formatDate(f.resentAt)}`}{:else if f.expiresAt}{` · aufbewahrt bis ${formatDate(f.expiresAt)}`}{/if}</div>
            </td>
            <td>
              <div class="row actions">
                {#if f.resendable}
                  <button class="btn sm" onclick={() => resend(f)} disabled={busyId !== null}>{busyId === f.id ? "Sende …" : "Erneut senden"}</button>
                {:else if !f.resentAt}
                  <span class="faint small" title="Die Nachricht wurde nicht aufbewahrt (No-Storage) oder die Frist ist abgelaufen.">nicht aufbewahrt</span>
                {/if}
                <button class="btn sm ghost" onclick={() => ((removing = f), (confirmOpen = true))} aria-label="Eintrag entfernen">🗑</button>
              </div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</section>

{#if isAdmin() && settings}
  <section class="card">
    <div class="card-head"><h2>Alarm, Aufbewahrung und Bericht</h2><span class="faint small">gilt für alle Formulare</span></div>
    <form class="card-body stack" onsubmit={saveSettings}>
      <div class="grid-2">
        <label class="field">
          <span class="field-label">Alarm-Kanal</span>
          <select bind:value={alertChannelId}>
            <option value="">kein Alarm</option>
            {#each verified as c (c.id)}<option value={c.id}>{c.label} ({CHANNEL_LABEL[c.type]})</option>{/each}
          </select>
          <span class="field-hint">Meldet, wenn ein Kanal ausfällt: nur Kanalname, Fehler und Anzahl – nie Inhalte. Höchstens einmal pro Tag und Kanal; eine erfolgreiche Zustellung setzt zurück.</span>
        </label>
        <label class="field">
          <span class="field-label">Alarm ab … Fehlschlägen in Folge</span>
          <input type="number" min="1" max="20" step="1" bind:value={threshold} />
          <span class="field-hint">Fehler in der Konfiguration (z. B. ungültige Zugangsdaten) melden sofort.</span>
        </label>
      </div>
      <label class="field">
        <span class="field-label">Fehlgeschlagene Nachrichten aufbewahren</span>
        <select bind:value={retention}>
          <option value={0}>nein (No-Storage, Standard)</option>
          <option value={24}>24 Stunden</option>
          <option value={72}>3 Tage</option>
          <option value={168}>7 Tage</option>
        </select>
        <span class="field-hint">
          Nur dann lässt sich eine Nachricht erneut senden. Sie liegt verschlüsselt (mit SECRETS_KEY) in der Datenbank – bei E2E ohnehin nur als Chiffretext –
          und wird nach erneutem Senden bzw. nach Ablauf gelöscht. Ausschalten löscht alle aufbewahrten Nachrichten sofort.
        </span>
      </label>
      <label class="field">
        <span class="field-label">Monatsbericht</span>
        <select bind:value={reportChannelId}>
          <option value="">kein Bericht</option>
          {#each verified as c (c.id)}<option value={c.id}>{c.label} ({CHANNEL_LABEL[c.type]})</option>{/each}
        </select>
        <span class="field-hint">Am 1. jedes Monats: pro Formular eingegangen, zugestellt, fehlgeschlagen und Spam im Vormonat – nur Zahlen.</span>
      </label>
      <div class="row">
        <button class="btn primary" type="submit" disabled={!dirty || saving}>Speichern</button>
        {#if settings.alertChannelId}<button class="btn" type="button" onclick={alertTest}>Testalarm senden</button>{/if}
        {#if settings.reportChannelId}<button class="btn" type="button" onclick={reportTest}>Bericht jetzt senden</button>{/if}
      </div>
    </form>
  </section>
{/if}

<Confirm
  bind:open={confirmOpen}
  title="Eintrag entfernen?"
  message="Der Eintrag und eine ggf. aufbewahrte Nachricht werden gelöscht."
  confirmLabel="Entfernen"
  onconfirm={remove}
/>

<style>
  tr.dim td {
    opacity: 0.6;
  }
  .actions {
    justify-content: flex-end;
  }
</style>
