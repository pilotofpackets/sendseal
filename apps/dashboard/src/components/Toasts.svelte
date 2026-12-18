<script lang="ts">
  import { dismiss, toasts } from "../lib/toast.svelte.js";
</script>

<div class="toasts" role="status" aria-live="polite">
  {#each toasts as t (t.id)}
    <div class="toast {t.kind}">
      <span>{t.text}</span>
      <button type="button" class="x" onclick={() => dismiss(t.id)} aria-label="Ausblenden">✕</button>
    </div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    right: 1rem;
    bottom: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    z-index: 50;
    max-width: min(420px, calc(100vw - 2rem));
  }
  .toast {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    padding: 0.7rem 0.9rem;
    border-radius: var(--radius-sm);
    background: var(--ink);
    color: var(--paper);
    box-shadow: 0 8px 24px #00000030;
    font-size: 0.9rem;
  }
  .toast.error {
    background: var(--seal);
    color: var(--seal-ink);
  }
  .x {
    margin-left: auto;
    border: 0;
    background: none;
    color: inherit;
    opacity: 0.7;
    cursor: pointer;
    font: inherit;
  }
</style>
