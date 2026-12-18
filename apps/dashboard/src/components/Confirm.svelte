<script lang="ts">
  import Modal from "./Modal.svelte";

  let {
    open = $bindable(false),
    title,
    message,
    confirmLabel = "Löschen",
    onconfirm,
  }: { open?: boolean; title: string; message: string; confirmLabel?: string; onconfirm: () => Promise<void> | void } = $props();

  let busy = $state(false);

  async function confirm() {
    busy = true;
    try {
      await onconfirm();
      open = false;
    } finally {
      busy = false;
    }
  }
</script>

<Modal bind:open {title}>
  <p class="muted">{message}</p>
  {#snippet footer()}
    <button type="button" class="btn" onclick={() => (open = false)}>Abbrechen</button>
    <button type="button" class="btn primary" onclick={confirm} disabled={busy}>{confirmLabel}</button>
  {/snippet}
</Modal>
