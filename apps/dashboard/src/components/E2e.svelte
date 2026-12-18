<script lang="ts">
  import { api, type FormDetail } from "../lib/api.js";
  import { formatDate, groupFingerprint, splitList } from "../lib/format.js";
  import { toast, toastError } from "../lib/toast.svelte.js";
  import CopyButton from "./CopyButton.svelte";
  import Modal from "./Modal.svelte";

  let { form, onchange }: { form: FormDetail; onchange: (f: FormDetail) => void } = $props();

  let adding = $state(false);
  let armored = $state("");
  let label = $state("");
  let enable = $state(true);
  let busy = $state(false);
  let addError = $state<string | null>(null);
  let plain = $state("");
  let fileInput: HTMLInputElement | undefined = $state();

  const activeKeys = $derived(form.keys.filter((k) => k.active));
  const on = $derived(form.e2eMode !== "off");
  // Private Schlüssel gar nicht erst an den Server schicken
  const looksPrivate = $derived(/PRIVATE KEY BLOCK/.test(armored));

  $effect(() => {
    plain = form.e2ePlainFields.join(", ");
  });

  async function run(action: () => Promise<FormDetail>, message: string) {
    busy = true;
    try {
      onchange(await action());
      toast(message);
    } catch (err) {
      toastError(err);
    } finally {
      busy = false;
    }
  }

  async function readFile(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > 32 * 1024) {
      addError = "Datei ist zu groß für einen öffentlichen Schlüssel.";
      return;
    }
    armored = await file.text();
    if (!label) label = file.name.replace(/\.(asc|pub|gpg|txt)$/i, "");
  }

  async function addKey(e: SubmitEvent) {
    e.preventDefault();
    if (looksPrivate) return;
    busy = true;
    addError = null;
    try {
      const res = await api.forms.addKey(form.id, armored, label.trim() || null, enable);
      onchange(res.form);
      toast(`Schlüssel hinterlegt · ${groupFingerprint(res.fingerprint).slice(0, 14)} …`);
      adding = false;
      armored = "";
      label = "";
      if (fileInput) fileInput.value = "";
    } catch (err) {
      addError = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<section class="card" class:sealed={on}>
  <div class="card-head">
    <div>
      <div class="row">
        <h2>Ende-zu-Ende-Verschlüsselung</h2>
        {#if on}<span class="badge seal">an · PGP</span>{:else}<span class="badge">aus</span>{/if}
      </div>
      <p class="faint small">Nachrichten werden schon im Browser mit deinem öffentlichen Schlüssel verschlüsselt. SendSeal, Mail- und Chat-Dienste sehen nur Chiffretext.</p>
    </div>
    {#if on}
      <button class="btn" disabled={busy} onclick={() => run(() => api.forms.update(form.id, { e2eMode: "off" }), "E2E ausgeschaltet")}>Ausschalten</button>
    {:else}
      <button
        class="btn primary"
        disabled={busy || activeKeys.length === 0}
        title={activeKeys.length === 0 ? "Erst einen öffentlichen Schlüssel hinterlegen" : ""}
        onclick={() => run(() => api.forms.update(form.id, { e2eMode: "pgp" }), "E2E eingeschaltet")}>Einschalten</button>
    {/if}
  </div>

  {#if form.keys.length === 0}
    <div class="card-body stack">
      <p class="muted">Noch kein Schlüssel hinterlegt. Du brauchst ein PGP-Schlüsselpaar, z. B. aus Thunderbird (Konten-Einstellungen → Ende-zu-Ende-Verschlüsselung) oder mit <code>pnpm cli keygen</code>.</p>
    </div>
  {:else}
    <table class="list">
      <thead>
        <tr><th>Schlüssel</th><th>Fingerprint</th><th>Status</th><th><span class="sr-only">Aktionen</span></th></tr>
      </thead>
      <tbody>
        {#each form.keys as k (k.id)}
          <tr>
            <td>
              <strong>{k.label ?? "Ohne Bezeichnung"}</strong>
              <div class="faint small">{formatDate(k.createdAt)}</div>
            </td>
            <td><code class="fp">{groupFingerprint(k.fingerprint)}</code></td>
            <td>{#if k.active}<span class="badge ok">aktiv</span>{:else}<span class="badge">inaktiv</span>{/if}</td>
            <td>
              <div class="row nowrap actions">
                <CopyButton text={groupFingerprint(k.fingerprint)} label="Fingerprint" />
                <button class="btn sm" disabled={busy} onclick={() => run(() => api.forms.updateKey(form.id, k.id, { active: !k.active }), k.active ? "Schlüssel deaktiviert" : "Schlüssel aktiviert")}>
                  {k.active ? "Deaktivieren" : "Aktivieren"}
                </button>
                <button class="btn sm ghost" disabled={busy} onclick={() => run(() => api.forms.removeKey(form.id, k.id), "Schlüssel entfernt")} aria-label="Schlüssel löschen">🗑</button>
              </div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}

  <div class="card-body stack bordered">
    <div class="row">
      <button class="btn" onclick={() => (adding = true)}>+ Öffentlichen Schlüssel hinterlegen</button>
    </div>
    {#if on}
      <form
        class="plain"
        onsubmit={(e) => {
          e.preventDefault();
          run(() => api.forms.update(form.id, { e2ePlainFields: splitList(plain) }), "Klartext-Felder gespeichert");
        }}
      >
        <label class="field">
          <span class="field-label">Unverschlüsselt erlaubte Felder (optional)</span>
          <div class="row nowrap">
            <input type="text" bind:value={plain} placeholder="z. B. email" spellcheck="false" />
            <button class="btn" type="submit" disabled={busy || plain === form.e2ePlainFields.join(", ")}>Speichern</button>
          </div>
          <span class="field-hint">Diese Felder gehen zusätzlich im Klartext mit, z. B. <code>email</code>, damit „Antworten“ direkt an den Absender geht. Alles andere bleibt verschlüsselt.</span>
        </label>
      </form>
      <div class="notice info">
        <span aria-hidden="true">ℹ</span>
        <span>Auf der Webseite <code>data-fingerprint</code> setzen (siehe „Einbinden“) und Turnstile einbinden – bei E2E Pflicht.</span>
      </div>
    {/if}
  </div>
</section>

<Modal bind:open={adding} title="Öffentlichen Schlüssel hinterlegen" wide>
  <form id="key-form" class="stack" onsubmit={addKey}>
    <div class="notice">
      <span aria-hidden="true">⚠</span>
      <span>Nur den <strong>öffentlichen</strong> Schlüssel hochladen. Der private Schlüssel bleibt bei dir – geht er verloren, sind alle verschlüsselten Nachrichten unlesbar.</span>
    </div>
    <label class="field">
      <span class="field-label">Datei (.asc)</span>
      <input bind:this={fileInput} type="file" accept=".asc,.pub,.txt,.gpg,application/pgp-keys" onchange={readFile} />
    </label>
    <label class="field">
      <span class="field-label">… oder einfügen</span>
      <textarea class="mono" rows="8" bind:value={armored} required placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----" spellcheck="false"></textarea>
    </label>
    {#if looksPrivate}
      <div class="notice error">Das ist ein <strong>privater</strong> Schlüssel! Er wird nicht hochgeladen. Bitte nur den öffentlichen Schlüssel exportieren.</div>
    {/if}
    <label class="field">
      <span class="field-label">Bezeichnung (optional)</span>
      <input type="text" bind:value={label} maxlength="100" placeholder="z. B. Laptop / Thunderbird" />
    </label>
    {#if !on}
      <label class="check">
        <input type="checkbox" bind:checked={enable} />
        <span><span class="field-label">E2E danach direkt einschalten</span></span>
      </label>
    {/if}
    {#if addError}<div class="notice error">{addError}</div>{/if}
  </form>
  {#snippet footer()}
    <button type="button" class="btn" onclick={() => (adding = false)}>Abbrechen</button>
    <button type="submit" form="key-form" class="btn primary" disabled={busy || !armored.trim() || looksPrivate}>Hinterlegen</button>
  {/snippet}
</Modal>

<style>
  .sealed {
    border-color: color-mix(in srgb, var(--seal) 35%, var(--line));
  }
  .fp {
    font-size: 0.78rem;
    word-break: break-all;
  }
  .bordered {
    border-top: 1px solid var(--line);
  }
  .nowrap {
    flex-wrap: nowrap;
  }
  .actions {
    justify-content: flex-end;
  }
  .plain {
    max-width: 560px;
  }
</style>
