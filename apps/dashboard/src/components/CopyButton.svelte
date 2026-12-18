<script lang="ts">
  let { text, label = "Kopieren" }: { text: string; label?: string } = $props();
  let copied = $state(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      setTimeout(() => (copied = false), 1600);
    } catch {
      // Clipboard nicht erlaubt (z. B. ohne HTTPS) – Text bleibt markierbar
    }
  }
</script>

<button type="button" class="btn sm" onclick={copy}>{copied ? "Kopiert ✓" : label}</button>
