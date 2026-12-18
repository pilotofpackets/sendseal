<script lang="ts">
  let { size = 28 }: { size?: number } = $props();
</script>

<!-- Wachssiegel: gewellter Rand, Haken in der Mitte -->
<svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
  <path
    fill="var(--seal)"
    d="M16 1.5l2.6 1.9 3.2-.4 1.6 2.8 3 1.2.2 3.2 2.3 2.3-1 3.1 1 3.1-2.3 2.3-.2 3.2-3 1.2-1.6 2.8-3.2-.4L16 30.5l-2.6-1.9-3.2.4-1.6-2.8-3-1.2-.2-3.2-2.3-2.3 1-3.1-1-3.1 2.3-2.3.2-3.2 3-1.2 1.6-2.8 3.2.4z"
  />
  <circle cx="16" cy="16" r="9.2" fill="none" stroke="var(--seal-ink)" stroke-opacity=".35" stroke-width="1" />
  <path d="M11.5 16.4l3.1 3.1 6-6.6" fill="none" stroke="var(--seal-ink)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
</svg>
