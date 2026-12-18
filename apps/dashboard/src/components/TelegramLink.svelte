<script lang="ts">
  import { onDestroy } from "svelte";
  import { api, type TelegramLink } from "../lib/api.js";
  import CopyButton from "./CopyButton.svelte";

  /** Zeigt den Deep-Link und fragt alle 2 s nach, bis der Bot den Chat verknüpft hat. */
  let { link, onlinked }: { link: TelegramLink; onlinked: (channelId: string) => void } = $props();

  let status = $state<"pending" | "linked" | "expired">("pending");
  let left = $state(0);
  let timer: ReturnType<typeof setInterval> | undefined;

  async function poll() {
    left = Math.max(0, Math.round((new Date(link.expiresAt).getTime() - Date.now()) / 1000));
    try {
      const r = await api.telegram.linkStatus(link.token);
      status = r.status;
      if (r.status === "linked" && r.channelId) {
        stop();
        onlinked(r.channelId);
      } else if (r.status === "expired") stop();
    } catch {
      // kurz nicht erreichbar – beim nächsten Durchlauf erneut
    }
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = undefined;
  }

  $effect(() => {
    void link.token;
    status = "pending";
    stop();
    poll();
    timer = setInterval(poll, 2000);
    return stop;
  });
  onDestroy(stop);

  const mmss = $derived(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`);
</script>

<div class="tg stack">
  {#if status === "expired"}
    <div class="notice error">Der Link ist abgelaufen. Bitte einen neuen erzeugen.</div>
  {:else}
    <div class="steps">
      <div class="step">
        <span class="n">1</span>
        <div class="stack tight">
          <strong>Chat öffnen</strong>
          <div class="row">
            <a class="btn primary" href={link.url} target="_blank" rel="noopener noreferrer">In Telegram öffnen</a>
            <a class="btn" href={link.groupUrl} target="_blank" rel="noopener noreferrer">Zu Gruppe hinzufügen</a>
          </div>
          <span class="faint small">Am Handy: Link öffnen. Am Rechner: Telegram Desktop öffnet sich, oder Link aufs Handy schicken.</span>
        </div>
      </div>
      <div class="step">
        <span class="n">2</span>
        <div><strong>„Start“ tippen</strong> <span class="muted">– der Bot @{link.botUsername} bestätigt die Verbindung.</span></div>
      </div>
    </div>
    <div class="row link">
      <code class="url">{link.url}</code>
      <CopyButton text={link.url} label="Link kopieren" />
    </div>
    <div class="row waiting">
      <span class="dot" aria-hidden="true"></span>
      <span class="muted small">Warte auf Telegram … gültig noch {mmss} min</span>
    </div>
    {#if link.webhook === "skipped"}
      <div class="notice info small">Lokale Entwicklung: Telegram kann diese Installation nicht erreichen (keine öffentliche https-Adresse), die Verknüpfung kommt hier also nicht an.</div>
    {/if}
  {/if}
</div>

<style>
  .tight {
    gap: 0.4rem;
  }
  .steps {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }
  .step {
    display: flex;
    gap: 0.75rem;
    align-items: flex-start;
  }
  .n {
    flex: none;
    width: 1.6rem;
    height: 1.6rem;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--seal-soft);
    color: var(--seal);
    font-weight: 700;
    font-size: 0.85rem;
  }
  .link {
    flex-wrap: nowrap;
  }
  .url {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0.4rem 0.6rem;
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
  }
  .dot {
    width: 0.55rem;
    height: 0.55rem;
    border-radius: 50%;
    background: var(--seal);
    animation: pulse 1.4s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.25;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .dot {
      animation: none;
    }
  }
</style>
