<script lang="ts">
  import { storedBackups } from "@sendseal/hpke/store";
  import { api, HPKE_ALG, type E2eMode, type FormDetail } from "../lib/api.js";
  import { formatDate, groupFingerprint, splitList } from "../lib/format.js";
  import { me } from "../lib/session.svelte.js";
  import { toast, toastError } from "../lib/toast.svelte.js";
  import CopyButton from "./CopyButton.svelte";
  import HpkeKeygen from "./HpkeKeygen.svelte";
  import Modal from "./Modal.svelte";
  import FilePicker from "./FilePicker.svelte";

  let { form, onchange }: { form: FormDetail; onchange: (f: FormDetail) => void } = $props();

  let adding = $state(false);
  let addMode = $state<"hpke" | "pgp">("hpke");
  let keygenRun = $state(0);
  let localFps = $state<Set<string>>(new Set());
  let armored = $state("");
  let label = $state("");
  let enableAfter = $state(true);
  let busy = $state(false);
  let addError = $state<string | null>(null);
  let plain = $state("");
  let keyFileName = $state<string | null>(null);

  const hpkeReady = $derived(me().features.hpke);
  const activePgp = $derived(form.keys.some((k) => k.active && k.alg === "pgp"));
  const activeHpke = $derived(form.keys.some((k) => k.active && k.alg === HPKE_ALG));
  const on = $derived(form.e2eMode !== "off");
  const MODE_LABEL: Record<E2eMode, string> = { off: "aus", pgp: "PGP", hpke: "Web" };

  $effect(() => {
    void form.keys;
    localFps = new Set(storedBackups().map((b) => b.fingerprint));
  });

  function openAdd(mode: "hpke" | "pgp") {
    addMode = mode;
    keygenRun++;
    adding = true;
  }

  function enable(mode: "pgp" | "hpke") {
    run(() => api.forms.update(form.id, { e2eMode: mode }), mode === "pgp" ? "E2E mit PGP eingeschaltet" : "E2E im Web-Modus eingeschaltet");
  }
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

  async function readFile(file: File) {
    if (file.size > 32 * 1024) {
      addError = "Datei ist zu groß für einen öffentlichen Schlüssel.";
      return;
    }
    armored = await file.text();
    keyFileName = file.name;
    if (!label) label = file.name.replace(/\.(asc|pub|gpg|txt)$/i, "");
  }

  async function addKey(e: SubmitEvent) {
    e.preventDefault();
    if (looksPrivate) return;
    busy = true;
    addError = null;
    try {
      const res = await api.forms.addKey(form.id, { alg: "pgp", publicKey: armored, label: label.trim() || null, enableE2e: enableAfter });
      onchange(res.form);
      toast(`Schlüssel hinterlegt · ${groupFingerprint(res.fingerprint).slice(0, 14)} …`);
      adding = false;
      armored = "";
      label = "";
      keyFileName = null;
    } catch (err) {
      addError = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<section class={["card", { sealed: on }]}>
  <div class="card-head">
    <div>
      <div class="row">
        <h2>Ende-zu-Ende-Verschlüsselung</h2>
        {#if on}<span class="badge seal">an · {MODE_LABEL[form.e2eMode]}</span>{:else}<span class="badge">aus</span>{/if}
      </div>
      <p class="faint small">Nachrichten werden schon im Browser des Absenders verschlüsselt. SendSeal, Mail- und Chat-Dienste sehen nur Chiffretext.</p>
    </div>
    {#if on}
      <button class="btn" disabled={busy} onclick={() => run(() => api.forms.update(form.id, { e2eMode: "off" }), "E2E ausgeschaltet. Bitte den Einbinde-Code auf der Webseite ersetzen: Mit data-fingerprint sendet das Formular nicht mehr.")}>Ausschalten</button>
    {:else}
      <div class="row">
        {#if activePgp}
          <button class={["btn", { primary: !activeHpke }]} disabled={busy} onclick={() => enable("pgp")}>Mit PGP einschalten</button>
        {/if}
        {#if activeHpke}
          <button
            class="btn primary"
            disabled={busy || !hpkeReady}
            title={hpkeReady ? "" : "Der Server unterstützt den Web-Modus noch nicht"}
            onclick={() => enable("hpke")}>Web-Modus einschalten</button>
        {/if}
        {#if !activePgp && !activeHpke}
          <button class="btn primary" onclick={() => openAdd("hpke")}>Einrichten</button>
        {/if}
      </div>
    {/if}
  </div>

  {#if form.keys.length === 0}
    <div class="card-body stack">
      <p class="muted">Noch kein Schlüssel hinterlegt. Zwei Wege:</p>
      <ul class="modes">
        <li><strong>Web-Modus (empfohlen):</strong> Schlüssel hier im Browser erzeugen. Mails und Chats enthalten einen Link „Nachricht öffnen“, entschlüsselt wird auf der Seite <code>/open/</code> mit deinem Backup und Passwort.</li>
        <li><strong>PGP:</strong> Du hast schon einen PGP-Schlüssel, z. B. in Thunderbird. Nachrichten kommen als verschlüsselte Mail. In Chats steht nur ein Hinweis.</li>
      </ul>
    </div>
  {:else}
    <table class="list">
      <thead>
        <tr><th>Schlüssel</th><th>Art</th><th>Fingerprint</th><th>Status</th><th><span class="sr-only">Aktionen</span></th></tr>
      </thead>
      <tbody>
        {#each form.keys as k (k.id)}
          <tr>
            <td>
              <strong>{k.label ?? "Ohne Bezeichnung"}</strong>
              <div class="faint small">{formatDate(k.createdAt)}</div>
            </td>
            <td>
              {#if k.alg === "pgp"}<span class="badge">PGP</span>{:else}<span class="badge seal">Web</span>{/if}
              {#if k.alg !== "pgp" && localFps.has(k.fingerprint)}<div class="faint small">auf diesem Gerät</div>{/if}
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
      <button class="btn" onclick={() => openAdd("hpke")}>+ Schlüssel hinzufügen</button>
      {#if form.keys.some((k) => k.alg !== "pgp")}
        <a class="btn ghost" href="../open/" target="_blank" rel="noopener">Entschlüsselungsseite öffnen ↗</a>
      {/if}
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
        <span>Auf der Webseite <code>data-fingerprint</code> setzen (siehe „Einbinden“) und Turnstile einbinden – bei E2E Pflicht.{#if form.e2eMode === "hpke"} Zum Lesen den Link „Nachricht öffnen“ in Mail oder Chat anklicken.{/if}</span>
      </div>
    {/if}
  </div>
</section>

<Modal bind:open={adding} title="Schlüssel hinzufügen" wide>
  <div class="row tabs" role="tablist" aria-label="Art des Schlüssels">
    <button type="button" class={["btn sm", { primary: addMode === "hpke" }]} role="tab" aria-selected={addMode === "hpke"} onclick={() => (addMode = "hpke")}>Im Browser erzeugen (Web-Modus)</button>
    <button type="button" class={["btn sm", { primary: addMode === "pgp" }]} role="tab" aria-selected={addMode === "pgp"} onclick={() => (addMode = "pgp")}>PGP-Schlüssel hochladen</button>
  </div>
  {#if addMode === "hpke"}
    {#key keygenRun}
      <HpkeKeygen
        {form}
        enableAfter={!on && hpkeReady}
        oncancel={() => (adding = false)}
        ondone={(f) => {
          onchange(f);
          adding = false;
        }}
      />
    {/key}
  {:else}
    <form id="key-form" class="stack" onsubmit={addKey}>
      <div class="notice">
        <span aria-hidden="true">⚠</span>
        <span>Nur den <strong>öffentlichen</strong> Schlüssel hochladen. Der private Schlüssel bleibt bei dir – geht er verloren, sind alle verschlüsselten Nachrichten unlesbar.</span>
      </div>
      <div class="field">
        <span class="field-label">Datei</span>
        <FilePicker accept=".asc,.pub,.txt,.gpg,application/pgp-keys" hint=".asc" fileName={keyFileName} onfile={readFile} />
      </div>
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
          <input type="checkbox" bind:checked={enableAfter} />
          <span><span class="field-label">E2E danach direkt einschalten</span></span>
        </label>
      {/if}
      {#if addError}<div class="notice error">{addError}</div>{/if}
    </form>
    <div class="row end">
      <button type="button" class="btn" onclick={() => (adding = false)}>Abbrechen</button>
      <button type="submit" form="key-form" class="btn primary" disabled={busy || !armored.trim() || looksPrivate}>Hinterlegen</button>
    </div>
  {/if}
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
  .tabs {
    margin-bottom: 1rem;
  }
  .end {
    justify-content: flex-end;
  }
  .modes {
    margin: 0;
    padding-left: 1.2rem;
    display: grid;
    gap: 0.4rem;
    color: var(--ink-2);
  }
</style>
