<script lang="ts">
  import { api } from "../lib/api.js";
  import { deliveryErrorText } from "../lib/channels.js";
  import { toast, toastError } from "../lib/toast.svelte.js";

  let { channelId, label = "Test senden" }: { channelId: string; label?: string } = $props();
  let busy = $state(false);

  async function run() {
    busy = true;
    try {
      const r = await api.channels.test(channelId);
      if (r.delivered) toast("Testnachricht zugestellt ✓");
      else toast(`Test fehlgeschlagen: ${deliveryErrorText(r.error)}`, "error");
    } catch (err) {
      toastError(err);
    } finally {
      busy = false;
    }
  }
</script>

<button type="button" class="btn sm" onclick={run} disabled={busy}>{busy ? "Sende …" : label}</button>
