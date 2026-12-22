<script lang="ts">
  /**
   * Entschlüsselt Nachrichten aus dem E2E-Web-Modus – vollständig lokal im Browser.
   * Der Link aus Mail/Chat trägt Chiffretext im #-Teil; der #-Teil wird von Browsern nie an Server geschickt.
   * Den privaten Schlüssel liefert ein passwortgeschütztes Backup (Datei oder auf diesem Gerät gemerkt).
   */
  import {
    decodeMessage,
    decodeOpenPayload,
    infoFor,
    open,
    parseBackup,
    unlockBackup,
    type KeyBackup,
    type MessageContent,
    type OpenPayload,
  } from "@sendseal/hpke";
  import { findStoredBackup, forgetBackup, storeBackup, storedBackups } from "@sendseal/hpke/store";
  import { openFile } from "@sendseal/hpke/file";
  import Seal from "../../dashboard/src/components/Seal.svelte";
  import CopyButton from "../../dashboard/src/components/CopyButton.svelte";

  const group = (fp: string) => fp.replace(/(.{4})/g, "$1 ").trim();
  const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" });
  const fmtDate = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : dateFmt.format(d);
  };

  const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`);
  const fmtDay = (d: string) => d.split("-").reverse().join(".");
  const todayUtc = new Date().toISOString().slice(0, 10);

  function readPayload(): { payload: OpenPayload | null; error: string | null } {
    const raw = location.hash.replace(/^#/, "");
    if (!raw) return { payload: null, error: null };
    try {
      return { payload: decodeOpenPayload(raw), error: null };
    } catch {
      return { payload: null, error: "Der Link ist unvollständig oder beschädigt. Wurde er beim Kopieren abgeschnitten?" };
    }
  }

  let { payload, error: linkError } = $state(readPayload());
  let saved = $state<KeyBackup[]>(storedBackups());
  let backup = $state<KeyBackup | null>(null);
  let fromFile = $state(false);
  let remember = $state(false);
  let password = $state("");
  let busy = $state(false);
  let error = $state<string | null>(null);
  let message = $state<MessageContent | null>(null);

  /** Anhänge: Name/Schlüssel aus dem entschlüsselten Text, Link aus dem Payload (gleiche Reihenfolge) */
  const attachments = $derived(
    (message?.files ?? []).map((f, i) => {
      const a = payload?.a?.[i];
      return { ...f, path: a?.[0] ?? null, expiresOn: a?.[2] ?? null };
    }),
  );
  let fileState = $state<Record<number, string>>({});

  async function download(i: number) {
    const f = attachments[i];
    if (!f?.path || !f.path.startsWith("/files/")) return;
    fileState[i] = "lädt …";
    try {
      // Nur /files/ dieser Domain ist per CSP erreichbar – der Klartext verlässt den Browser nicht
      const res = await fetch(f.path, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
      if (res.status === 410) throw new Error("expired");
      if (!res.ok) throw new Error("missing");
      const plain = await openFile(new Uint8Array(await res.arrayBuffer()), f.key, f.iv);
      const url = URL.createObjectURL(new Blob([plain], { type: "application/octet-stream" }));
      const a = document.createElement("a");
      a.href = url;
      // ohne Pfad- und Schreibrichtungszeichen (sonst könnte ein Name eine andere Endung vortäuschen)
      a.download = f.name.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/[\\/]/g, "_") || `anhang-${i + 1}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      fileState[i] = "✓ entschlüsselt";
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      fileState[i] =
        code === "expired" ? "abgelaufen und gelöscht" : code === "file_tampered" ? "⚠ Datei verändert – nicht geöffnet" : "nicht verfügbar";
    }
  }

  let fileInput: HTMLInputElement | undefined = $state();

  // Passendes gemerktes Backup automatisch wählen
  $effect(() => {
    if (payload && !backup) {
      const hit = payload.fp ? findStoredBackup(payload.fp) : saved.length === 1 ? saved[0] : undefined;
      if (hit) backup = hit;
    }
  });

  addEventListener("hashchange", () => {
    ({ payload, error: linkError } = readPayload());
    message = null;
    error = null;
  });

  const mismatch = $derived(Boolean(payload?.fp && backup && payload.fp !== backup.fingerprint));
  const replyTo = $derived.by(() => {
    const all: [string, string][] = [...(message?.fields ?? []), ...Object.entries(payload?.p ?? {})];
    const hit = all.find(([n, v]) => /^(e-?mail|mail|email_address)$/i.test(n) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()));
    return hit?.[1].trim() ?? null;
  });

  async function importFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    error = null;
    try {
      if (file.size > 64 * 1024) throw new Error("invalid_backup");
      backup = parseBackup(await file.text());
      fromFile = true;
      remember = false;
    } catch {
      error = "Das ist keine SendSeal-Schlüsseldatei.";
    } finally {
      input.value = "";
    }
  }

  async function decrypt(e: SubmitEvent) {
    e.preventDefault();
    if (!payload || !backup) return;
    busy = true;
    error = null;
    try {
      const pair = await unlockBackup(backup, password);
      try {
        message = decodeMessage(await open(pair.privateKey, payload.ct, infoFor(payload.f, payload.k)));
      } catch {
        throw new Error("not_for_key");
      } finally {
        pair.privateKey.fill(0);
      }
      password = "";
      if (fromFile && remember) {
        storeBackup(backup);
        saved = storedBackups();
      }
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      error =
        code === "wrong_password"
          ? "Falsches Passwort."
          : code === "not_for_key"
            ? "Diese Nachricht passt nicht zu diesem Schlüssel oder wurde verändert."
            : "Entschlüsseln fehlgeschlagen.";
    } finally {
      busy = false;
    }
  }

  function discard() {
    message = null;
    fileState = {};
    history.replaceState(null, "", location.pathname);
    payload = null;
  }

  function forget(fp: string) {
    forgetBackup(fp);
    saved = storedBackups();
    if (backup?.fingerprint === fp) backup = null;
  }
</script>

<main class="page">
  <div class="brand"><Seal size={30} /> SendSeal <span class="faint">· Nachricht öffnen</span></div>

  {#if linkError}
    <div class="notice error">{linkError}</div>
  {/if}

  {#if payload && message}
    <section class="card">
      <div class="card-head">
        <div>
          <h2>{payload.n ?? "Nachricht"}</h2>
          <p class="faint small">
            {#if payload.t}Eingegangen {fmtDate(payload.t)}{/if}
            {#if message.page} · von <span class="mono">{message.page}</span>{/if}
          </p>
        </div>
        <span class="badge ok">entschlüsselt</span>
      </div>
      <table class="fields">
        <tbody>
          {#each message.fields as [name, value], i (i)}
            <tr><th>{name}</th><td>{value}</td></tr>
          {/each}
          {#each Object.entries(payload.p ?? {}) as [name, value] (name)}
            <tr><th>{name} <span class="badge" title="Wurde unverschlüsselt übertragen">Klartext</span></th><td>{value}</td></tr>
          {/each}
        </tbody>
      </table>
      {#if attachments.length}
        <div class="card-body attachments">
          <h3>📎 {attachments.length === 1 ? "Anhang" : `Anhänge (${attachments.length})`}</h3>
          <ul>
            {#each attachments as f, i (i)}
              <li>
                <span class="name">{f.name}</span>
                <span class="faint small">{fmtSize(f.size)}</span>
                {#if !f.path}
                  <span class="faint small">kein Link</span>
                {:else if f.expiresOn && f.expiresOn < todayUtc}
                  <span class="faint small">abgelaufen</span>
                {:else}
                  <button class="btn sm" onclick={() => download(i)} disabled={fileState[i] === "lädt …"}>Herunterladen</button>
                {/if}
                {#if fileState[i]}<span class="small" data-testid="file-state">{fileState[i]}</span>{/if}
              </li>
            {/each}
          </ul>
          {#if attachments[0]?.expiresOn}<p class="faint small">Abrufbar bis {fmtDay(attachments[0].expiresOn)}, danach automatisch gelöscht. Entschlüsselt wird hier im Browser.</p>{/if}
        </div>
      {/if}
      <div class="card-body row between">
        <div class="row">
          <CopyButton text={message.fields.map(([n, v]) => `${n}: ${v}`).join("\n")} label="Alles kopieren" />
          {#if replyTo}<a class="btn sm" href={`mailto:${encodeURIComponent(replyTo)}`}>Antworten an {replyTo}</a>{/if}
        </div>
        <button class="btn sm ghost" onclick={discard}>Schließen</button>
      </div>
    </section>
    <p class="faint small">Der Klartext existiert nur in diesem Tab. Beim Schließen ist er weg.</p>
  {:else if payload}
    <section class="card">
      <div class="card-head">
        <div>
          <h2>{payload.n ?? "Verschlüsselte Nachricht"}</h2>
          {#if payload.t}<p class="faint small">Eingegangen {fmtDate(payload.t)}</p>{/if}
        </div>
        <span class="badge seal">verschlüsselt</span>
      </div>
      <div class="card-body stack">
        {#if backup}
          <div class="field">
            <span class="field-label">Schlüssel</span>
            <div class="row between">
              <span><strong>{backup.label ?? "Ohne Bezeichnung"}</strong> <code class="fp">{group(backup.fingerprint).slice(0, 19)} …</code></span>
              <button class="btn sm ghost" onclick={() => (backup = null)}>Anderen wählen</button>
            </div>
          </div>
          {#if mismatch}
            <div class="notice">Dieser Schlüssel passt laut Link nicht zur Nachricht. Bitte die passende Schlüsseldatei wählen.</div>
          {/if}
          <form class="stack" onsubmit={decrypt}>
            <label class="field">
              <span class="field-label">Passwort</span>
              <!-- svelte-ignore a11y_autofocus -->
              <input type="password" bind:value={password} autocomplete="current-password" required autofocus />
            </label>
            {#if fromFile}
              <label class="check">
                <input type="checkbox" bind:checked={remember} />
                <span>
                  <span class="field-label">Schlüsseldatei auf diesem Gerät merken</span>
                  <span class="field-hint">Nur verschlüsselt. Das Passwort wird nie gespeichert.</span>
                </span>
              </label>
            {/if}
            {#if error}<div class="notice error">{error}</div>{/if}
            <div class="row end">
              <button class="btn primary" type="submit" disabled={busy || !password}>{busy ? "Entschlüssele …" : "Entschlüsseln"}</button>
            </div>
          </form>
        {:else}
          {#if saved.length > 0}
            <div class="field">
              <span class="field-label">Gemerkte Schlüssel</span>
              <div class="stack">
                {#each saved as b (b.fingerprint)}
                  <button class="btn" onclick={() => { backup = b; fromFile = false; }}>{b.label ?? "Ohne Bezeichnung"} · {group(b.fingerprint).slice(0, 9)} …</button>
                {/each}
              </div>
            </div>
          {/if}
          <label class="field">
            <span class="field-label">Schlüsseldatei wählen</span>
            <input bind:this={fileInput} type="file" accept=".json,application/json" onchange={importFile} />
            <span class="field-hint">Die Datei <code>sendseal-schluessel-….json</code> aus der Einrichtung im Dashboard. Sie wird nirgendwohin hochgeladen.</span>
          </label>
          {#if error}<div class="notice error">{error}</div>{/if}
        {/if}
      </div>
    </section>
  {:else if !linkError}
    <section class="card">
      <div class="card-head"><h2>Verschlüsselte Nachrichten öffnen</h2></div>
      <div class="card-body stack">
        <p>Öffne den Link <strong>„Nachricht öffnen“</strong> aus der Mail oder dem Chat. Entschlüsselt wird nur hier im Browser mit deiner Schlüsseldatei und deinem Passwort.</p>
        <p class="faint small">Diese Seite baut keine Verbindung auf. Die Nachricht steht im Teil des Links nach <code>#</code>, und den schickt der Browser nie an einen Server.</p>
      </div>
    </section>
  {/if}

  {#if !message && saved.length > 0 && !payload}
    <section class="card">
      <div class="card-head"><h2>Auf diesem Gerät gemerkt</h2></div>
      <table class="fields">
        <tbody>
          {#each saved as b (b.fingerprint)}
            <tr>
              <th>{b.label ?? "Ohne Bezeichnung"}<div class="faint small">{fmtDate(b.createdAt)}</div></th>
              <td class="row between"><code class="fp">{group(b.fingerprint)}</code><button class="btn sm ghost" onclick={() => forget(b.fingerprint)}>Vergessen</button></td>
            </tr>
          {/each}
        </tbody>
      </table>
    </section>
  {/if}
</main>

<style>
  .attachments h3 {
    margin: 0 0 0.5rem;
    font-size: 0.95rem;
  }
  .attachments ul {
    list-style: none;
    margin: 0 0 0.5rem;
    padding: 0;
    display: grid;
    gap: 0.4rem;
  }
  .attachments li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
  }
  .attachments .name {
    font-weight: 600;
    word-break: break-all;
  }
</style>
