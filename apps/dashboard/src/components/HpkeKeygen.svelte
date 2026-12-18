<script lang="ts">
  /**
   * Erzeugt ein Schlüsselpaar für den E2E-Web-Modus direkt im Browser.
   * Der private Schlüssel verlässt das Gerät nur als passwortgeschütztes Backup (Datei, optional localStorage).
   * Hochgeladen wird erst, wenn die Backup-Datei heruntergeladen und das bestätigt wurde.
   */
  import type { KeyBackup } from "@sendseal/hpke";
  import { downloadBackup, storeBackup } from "@sendseal/hpke/store";
  import { api, HPKE_ALG, type FormDetail } from "../lib/api.js";
  import { groupFingerprint } from "../lib/format.js";
  import { toast } from "../lib/toast.svelte.js";

  let {
    form,
    enableAfter = false,
    ondone,
    oncancel,
  }: { form: FormDetail; enableAfter?: boolean; ondone: (f: FormDetail) => void; oncancel: () => void } = $props();

  type Step = { name: "setup" } | { name: "backup"; backup: KeyBackup };

  let step = $state<Step>({ name: "setup" });
  let label = $state("");
  let password = $state("");
  let password2 = $state("");
  let remember = $state(true);
  let confirmed = $state(false);
  let busy = $state(false);
  let error = $state<string | null>(null);

  const MIN = 12;
  const pwError = $derived(
    password.length > 0 && password.length < MIN
      ? `Mindestens ${MIN} Zeichen.`
      : password2.length > 0 && password !== password2
        ? "Die Passwörter stimmen nicht überein."
        : null,
  );
  const canGenerate = $derived(password.length >= MIN && password === password2 && !busy);

  // Krypto erst bei Bedarf laden – hält das Dashboard-Bundle klein
  const lib = () => import("@sendseal/hpke");

  async function generate(e: SubmitEvent) {
    e.preventDefault();
    if (!canGenerate) return;
    busy = true;
    error = null;
    try {
      const h = await lib();
      const pair = await h.generateKeyPair();
      const backup = await h.createBackup(pair, password, label.trim() || form.name);
      pair.privateKey.fill(0);
      password = password2 = "";
      downloadBackup(backup, form.name);
      step = { name: "backup", backup };
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  function again() {
    if (step.name !== "backup") return;
    downloadBackup(step.backup, form.name);
  }

  async function upload() {
    if (step.name !== "backup" || !confirmed) return;
    busy = true;
    error = null;
    try {
      const { backup } = step;
      const res = await api.forms.addKey(form.id, {
        alg: HPKE_ALG,
        publicKey: backup.publicKey,
        label: backup.label,
        enableE2e: false,
      });
      if (res.fingerprint !== backup.fingerprint) throw new Error("Der Server meldet einen anderen Fingerprint – abgebrochen.");
      if (remember) storeBackup(backup);
      let f = res.form;
      if (enableAfter) f = await api.forms.update(form.id, { e2eMode: "hpke" });
      toast(`Web-Schlüssel hinterlegt · ${groupFingerprint(backup.fingerprint).slice(0, 14)} …`);
      ondone(f);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

{#if step.name === "setup"}
  <form class="stack" onsubmit={generate}>
    <p class="muted small">
      Das Schlüsselpaar entsteht hier im Browser. Hochgeladen wird nur der öffentliche Teil. Der private Schlüssel wird mit deinem Passwort verschlüsselt und als Datei gespeichert. Mit Datei und Passwort öffnest du Nachrichten auf jedem Gerät unter <code>/open/</code>.
    </p>
    <label class="field">
      <span class="field-label">Bezeichnung (optional)</span>
      <input type="text" bind:value={label} maxlength="100" placeholder={form.name} />
    </label>
    <label class="field">
      <span class="field-label">Passwort für das Backup</span>
      <input type="password" bind:value={password} autocomplete="new-password" minlength={MIN} required />
    </label>
    <label class="field">
      <span class="field-label">Passwort wiederholen</span>
      <input type="password" bind:value={password2} autocomplete="new-password" required />
      <span class="field-hint">Kein Weg zurück: SendSeal kennt das Passwort nicht und kann es nicht zurücksetzen.</span>
    </label>
    {#if pwError}<div class="notice error">{pwError}</div>{/if}
    <label class="check">
      <input type="checkbox" bind:checked={remember} />
      <span>
        <span class="field-label">Auf diesem Gerät merken</span>
        <span class="field-hint">Speichert das verschlüsselte Backup in diesem Browser. Zum Öffnen braucht es trotzdem das Passwort.</span>
      </span>
    </label>
    {#if error}<div class="notice error">{error}</div>{/if}
    <div class="row end">
      <button type="button" class="btn" onclick={oncancel}>Abbrechen</button>
      <button type="submit" class="btn primary" disabled={!canGenerate}>{busy ? "Erzeuge …" : "Schlüssel erzeugen"}</button>
    </div>
  </form>
{:else}
  <div class="stack">
    <div class="notice ok">
      <span aria-hidden="true">✓</span>
      <span>Schlüsselpaar erzeugt, das Backup wurde heruntergeladen.</span>
    </div>
    <div class="field">
      <span class="field-label">Fingerprint</span>
      <code class="fp">{groupFingerprint(step.backup.fingerprint)}</code>
    </div>
    <div class="notice">
      <span aria-hidden="true">⚠</span>
      <span>Bewahre die Datei sicher auf, z. B. im Passwort-Manager. Ohne Datei <em>und</em> Passwort lassen sich die Nachrichten nicht mehr öffnen.</span>
    </div>
    <div class="row">
      <button type="button" class="btn sm" onclick={again}>Datei nochmal herunterladen</button>
    </div>
    <label class="check">
      <input type="checkbox" bind:checked={confirmed} />
      <span><span class="field-label">Ich habe die Datei gespeichert und kenne das Passwort.</span></span>
    </label>
    {#if error}<div class="notice error">{error}</div>{/if}
    <div class="row end">
      <button type="button" class="btn" onclick={oncancel} disabled={busy}>Verwerfen</button>
      <button type="button" class="btn primary" disabled={!confirmed || busy} onclick={upload}>{enableAfter ? "Hinterlegen und einschalten" : "Öffentlichen Schlüssel hinterlegen"}</button>
    </div>
  </div>
{/if}

<style>
  .fp {
    font-size: 0.8rem;
    word-break: break-all;
  }
  .end {
    justify-content: flex-end;
  }
</style>
