<script lang="ts">
  /** Einen Filter anlegen oder bearbeiten: Beschreibung, Aktion, Regeln. */
  import { describeCondition, type FilterAction } from "@sendseal/shared";
  import type { FormDetail, FormFilterInput } from "../lib/api.js";
  import { emptyRow, fromRules, incomplete as isIncomplete, toRules, type RuleRow } from "../lib/rules.js";
  import Modal from "./Modal.svelte";
  import RuleEditor from "./RuleEditor.svelte";

  let {
    open = $bindable(false),
    form,
    filter,
    onsave,
  }: { open?: boolean; form: FormDetail; filter: FormFilterInput | null; onsave: (f: FormFilterInput) => Promise<void> } = $props();

  let label = $state("");
  let action = $state<FilterAction>("spam");
  let match = $state<"all" | "any">("any");
  let rows = $state<RuleRow[]>([]);
  let busy = $state(false);
  let error = $state<string | null>(null);

  $effect(() => {
    if (!open) return;
    error = null;
    label = filter?.label ?? "";
    action = filter?.action ?? "spam";
    match = filter?.condition.match ?? "any";
    rows = filter ? fromRules(filter.condition.rules) : [emptyRow()];
  });

  const condition = $derived({ match, rules: toRules(rows) });
  const incomplete = $derived(isIncomplete(rows));

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (incomplete) return;
    busy = true;
    error = null;
    try {
      await onsave({ label: label.trim(), action, condition });
      open = false;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal bind:open title={filter ? "Filter bearbeiten" : "Neuer Filter"} wide>
  <form id="filter-form" class="stack" onsubmit={save}>
    <label class="field">
      <span class="field-label">Beschreibung (optional)</span>
      <input type="text" bind:value={label} maxlength="80" placeholder="z. B. Werbung für Casinos" />
    </label>
    <div class="stack choices" role="radiogroup" aria-label="Aktion">
      <label class="check">
        <input type="radio" bind:group={action} value="spam" />
        <span>
          <span class="field-label">Als Spam markieren</span>
          <span class="field-hint">Wird zugestellt, aber mit „[Spam?]“ im Titel. Kanäle können mit „Spam-Markierung“ darauf reagieren.</span>
        </span>
      </label>
      <label class="check">
        <input type="radio" bind:group={action} value="drop" />
        <span>
          <span class="field-label">Verwerfen</span>
          <span class="field-hint">Der Absender sieht „Danke“, zugestellt und gespeichert wird nichts. Gezählt wird es in der Statistik.</span>
        </span>
      </label>
    </div>
    <p class="field-label">… wenn</p>
    <RuleEditor {form} bind:match bind:rows idPrefix="filter" />
    <p class="muted small">Vorschau: <strong>{describeCondition(condition)}</strong> → {action === "drop" ? "verwerfen" : "als Spam markieren"}</p>
    {#if error}<div class="notice error">{error}</div>{/if}
  </form>
  {#snippet footer()}
    <button type="button" class="btn" onclick={() => (open = false)}>Abbrechen</button>
    <button type="submit" form="filter-form" class="btn primary" disabled={busy || incomplete}>Speichern</button>
  {/snippet}
</Modal>

<style>
  .choices {
    gap: 0.4rem;
  }
</style>
