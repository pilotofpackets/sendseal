<script lang="ts">
  /**
   * Dateiauswahl im Stil des Dashboards statt des nativen „Choose File“-Knopfs:
   * Fläche zum Hineinziehen oder Klicken. Das echte <input type="file"> bleibt (unsichtbar) für Tastatur und Screenreader.
   */
  interface Props {
    accept: string;
    /** gewählte Datei (Anzeige), null = noch keine */
    fileName?: string | null;
    hint?: string;
    disabled?: boolean;
    onfile: (file: File) => void;
  }
  let { accept, fileName = null, hint, disabled = false, onfile }: Props = $props();

  let dragging = $state(false);
  let depth = 0;

  function pick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    // leeren, damit dieselbe Datei nach einer Änderung erneut gewählt werden kann
    input.value = "";
    if (file) onfile(file);
  }

  function enter(e: DragEvent) {
    if (disabled || !e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    depth++;
    dragging = true;
  }
  function over(e: DragEvent) {
    if (disabled || !e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }
  function leave() {
    depth = Math.max(0, depth - 1);
    if (depth === 0) dragging = false;
  }
  function drop(e: DragEvent) {
    e.preventDefault();
    depth = 0;
    dragging = false;
    if (disabled) return;
    const file = e.dataTransfer?.files[0];
    if (file) onfile(file);
  }
</script>

<label
  class="drop"
  class:dragging
  class:chosen={fileName}
  class:disabled
  ondragenter={enter}
  ondragover={over}
  ondragleave={leave}
  ondrop={drop}
>
  <input class="sr-only" type="file" {accept} {disabled} onchange={pick} />
  <svg class="icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    {#if fileName}
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M9 14l2 2 4-4" />
    {:else}
      <path d="M12 16V4 M7 9l5-5 5 5 M5 20h14" />
    {/if}
  </svg>
  <span class="text">
    {#if fileName}
      <strong class="name">{fileName}</strong>
      <span class="sub">Andere Datei wählen oder hierher ziehen</span>
    {:else}
      <strong>{dragging ? "Datei hier loslassen" : "Datei hierher ziehen"}</strong>
      <span class="sub">oder <span class="link">vom Gerät auswählen</span>{hint ? ` · ${hint}` : ""}</span>
    {/if}
  </span>
</label>

<style>
  .drop {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    padding: 1rem 1.1rem;
    border: 1.5px dashed var(--line-2);
    border-radius: var(--radius-sm);
    background: var(--paper);
    cursor: pointer;
    transition:
      border-color 0.12s,
      background 0.12s;
  }
  .drop:hover {
    border-color: var(--ink-3);
    background: var(--paper-2);
  }
  .drop:focus-within {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
  .drop.dragging {
    border-color: var(--seal);
    border-style: solid;
    background: var(--seal-soft);
  }
  .drop.chosen {
    border-style: solid;
    background: var(--card);
  }
  .drop.disabled {
    opacity: 0.6;
    cursor: progress;
  }
  .icon {
    flex: none;
    fill: none;
    stroke: var(--ink-2);
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .dragging .icon,
  .chosen .icon {
    stroke: var(--seal);
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    min-width: 0;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sub {
    color: var(--ink-2);
    font-size: 0.88rem;
  }
  .link {
    color: var(--seal);
    font-weight: 550;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
</style>
