<script lang="ts">
  // Update-Hinweis für Admins: neue Version verfügbar, Stand der automatischen Updates (Deploy Hook),
  // „Jetzt installieren“. „Später“ blendet ihn bis zur nächsten neuen Version aus.
  import { api, ApiError, type AutoUpdateInfo, type UpdateStatus } from "../lib/api.js";
  import { formatDate } from "../lib/format.js";
  import { isAdmin, session } from "../lib/session.svelte.js";
  import { toast } from "../lib/toast.svelte.js";

  const DISMISS_KEY = "sendseal.update.dismissed";
  /** so lange gilt ein gestarteter Build als „läuft noch“ */
  const PENDING_MS = 2 * 60 * 60 * 1000;

  let update = $state<UpdateStatus | null>(null);
  let auto = $state<AutoUpdateInfo | null>(null);
  let dismissed = $state(localStorage.getItem(DISMISS_KEY));
  let busy = $state(false);
  let loaded = false;

  $effect(() => {
    if (session.current.status !== "ready" || !isAdmin() || loaded) return;
    loaded = true;
    api.update().then(
      (r) => {
        update = r.update;
        auto = r.autoUpdate ?? null;
      },
      () => {}, // still: ohne Verbindung eben kein Hinweis
    );
  });

  const last = $derived(update?.latest && auto?.last?.version === update.latest ? auto.last : null);
  const phase = $derived.by((): "invalid" | "manual" | "failed" | "pending" | "stale" | "scheduled" | "off" => {
    if (!auto?.configured) return auto?.invalid ? "invalid" : "manual";
    if (last?.error) return "failed";
    if (last) return Date.now() - Date.parse(last.at) < PENDING_MS ? "pending" : "stale";
    return auto.enabled ? "scheduled" : "off";
  });
  const docsUrl = $derived(update?.changelogUrl?.replace(/CHANGELOG\.md$/, "docs/installation.md#6-automatische-updates") ?? null);

  function dismiss() {
    if (!update?.latest) return;
    localStorage.setItem(DISMISS_KEY, update.latest);
    dismissed = update.latest;
  }

  async function install() {
    busy = true;
    try {
      const attempt = await api.installUpdate();
      if (auto) auto.last = attempt;
      toast(`Update auf v${attempt.version} gestartet. Cloudflare baut und deployt jetzt – das dauert ein paar Minuten.`);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Update konnte nicht gestartet werden.", "error");
    } finally {
      busy = false;
    }
  }
</script>

{#if update?.newer && update.latest !== dismissed}
  <div class="notice info update" role="status">
    <div class="text">
      <p>
        <strong>SendSeal v{update.latest} ist verfügbar</strong> (hier läuft v{update.current}).
        {#if update.changelogUrl}<a href={update.changelogUrl} target="_blank" rel="noopener noreferrer">Was ist neu?</a>{/if}
      </p>
      {#if phase === "scheduled"}
        <p>Wird automatisch in der Nacht installiert, samt Datenbank-Updates.</p>
      {:else if phase === "off"}
        <p>Automatische Updates sind ausgeschaltet (<code>AUTO_UPDATE = "off"</code>).</p>
      {:else if phase === "pending" && last}
        <p>Wird gerade installiert (gestartet {formatDate(last.at)}). Nach ein paar Minuten die Seite neu laden.</p>
      {:else if phase === "stale" && last}
        <p>
          Die Installation wurde am {formatDate(last.at)} gestartet, die neue Version läuft aber noch nicht. Im Cloudflare-Dashboard
          beim Worker unter <em>Builds</em> das Protokoll prüfen.
        </p>
      {:else if phase === "failed" && last}
        <p>Der letzte Versuch am {formatDate(last.at)} ist fehlgeschlagen ({last.error}).</p>
      {:else}
        {#if phase === "invalid"}
          <p><code>UPDATE_DEPLOY_HOOK</code> ist keine Deploy-Hook-Adresse von Cloudflare.</p>
        {/if}
        <p>
          Installation ohne Rechner: im Cloudflare-Dashboard beim Worker einen neuen Build starten. Automatisch geht es mit einem
          Deploy Hook als Secret <code>UPDATE_DEPLOY_HOOK</code>{#if docsUrl}
            (<a href={docsUrl} target="_blank" rel="noopener noreferrer">Anleitung</a>){/if}.
        </p>
        <p class="muted">Mit Rechner: <code>git pull && pnpm install && pnpm --filter @sendseal/backend run deploy</code></p>
      {/if}
    </div>
    <div class="actions">
      {#if phase === "scheduled" || phase === "off" || phase === "failed" || phase === "stale"}
        <button class="btn sm" onclick={install} disabled={busy}>
          {busy ? "Startet …" : phase === "failed" || phase === "stale" ? "Erneut starten" : "Jetzt installieren"}
        </button>
      {/if}
      <button class="btn ghost sm" onclick={dismiss}>Später</button>
    </div>
  </div>
{/if}

<style>
  .update {
    display: flex;
    gap: 1rem;
    align-items: flex-start;
    justify-content: space-between;
  }
  .text p {
    margin: 0;
  }
  .text p + p {
    margin-top: 0.35rem;
  }
  .actions {
    display: flex;
    gap: 0.5rem;
    flex-shrink: 0;
  }
  @media (max-width: 640px) {
    .update {
      flex-direction: column;
    }
  }
</style>
