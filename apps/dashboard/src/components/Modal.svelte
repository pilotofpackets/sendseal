<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    open = $bindable(false),
    title,
    children,
    footer,
    wide = false,
  }: { open?: boolean; title: string; children: Snippet; footer?: Snippet; wide?: boolean } = $props();

  let dialog: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  });
</script>

<dialog bind:this={dialog} class={{ wide }} onclose={() => (open = false)} aria-labelledby="modal-title">
  <div class="head">
    <h2 id="modal-title">{title}</h2>
    <button type="button" class="btn ghost sm" onclick={() => (open = false)} aria-label="Schließen">✕</button>
  </div>
  <div class="body">{@render children()}</div>
  {#if footer}
    <div class="foot">{@render footer()}</div>
  {/if}
</dialog>

<style>
  dialog {
    width: min(520px, calc(100vw - 2rem));
    padding: 0;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--card);
    color: var(--ink);
    box-shadow: 0 20px 60px #0000003a;
  }
  dialog.wide {
    width: min(720px, calc(100vw - 2rem));
  }
  dialog::backdrop {
    background: #1d1b1866;
    backdrop-filter: blur(2px);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1.25rem 0.5rem;
  }
  .body {
    padding: 0.5rem 1.25rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .foot {
    display: flex;
    justify-content: flex-end;
    gap: 0.6rem;
    padding: 0.9rem 1.25rem;
    border-top: 1px solid var(--line);
    background: var(--paper);
    border-radius: 0 0 var(--radius) var(--radius);
  }
</style>
