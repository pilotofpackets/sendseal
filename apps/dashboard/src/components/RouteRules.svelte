<script lang="ts">
  /** Bearbeitet die Bedingung einer Route: immer · nur wenn … · sonst. */
  import { describeCondition, type RouteCondition } from "@sendseal/shared";
  import { api, type FormDetail, type Route } from "../lib/api.js";
  import { emptyRow, fromRules, incomplete as isIncomplete, toRules, type RuleRow } from "../lib/rules.js";
  import { toast } from "../lib/toast.svelte.js";
  import Modal from "./Modal.svelte";
  import RuleEditor from "./RuleEditor.svelte";

  let {
    open = $bindable(false),
    form,
    route,
    onchange,
  }: { open?: boolean; form: FormDetail; route: Route | null; onchange: (f: FormDetail) => void } = $props();

  type Kind = "always" | "rules" | "otherwise";

  let kind = $state<Kind>("always");
  let match = $state<"all" | "any">("all");
  let rows = $state<RuleRow[]>([]);
  let busy = $state(false);
  let error = $state<string | null>(null);

  // Beim Öffnen den gespeicherten Stand übernehmen
  $effect(() => {
    if (!open || !route) return;
    const c = route.condition;
    error = null;
    if (!c) {
      kind = "always";
      match = "all";
      rows = [emptyRow()];
    } else if ("otherwise" in c) {
      kind = "otherwise";
      rows = [emptyRow()];
    } else {
      kind = "rules";
      match = c.match;
      rows = fromRules(c.rules);
    }
  });

  const condition = $derived.by((): RouteCondition | null => {
    if (kind === "always") return null;
    if (kind === "otherwise") return { otherwise: true };
    return { match, rules: toRules(rows) };
  });
  const incomplete = $derived(kind === "rules" && isIncomplete(rows));

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (!route || incomplete) return;
    busy = true;
    error = null;
    try {
      onchange(await api.forms.updateRoute(form.id, route.id, { condition }));
      toast(`Bedingung gespeichert · ${describeCondition(condition)}`);
      open = false;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal bind:open title={route ? `Wann geht eine Nachricht an „${route.channel.label}“?` : "Bedingung"} wide>
  <form id="rule-form" class="stack" onsubmit={save}>
    <div class="stack choices" role="radiogroup" aria-label="Art der Bedingung">
      <label class="check"><input type="radio" bind:group={kind} value="always" /> <span><span class="field-label">Immer</span></span></label>
      <label class="check"><input type="radio" bind:group={kind} value="rules" /> <span><span class="field-label">Nur wenn …</span></span></label>
      <label class="check">
        <input type="radio" bind:group={kind} value="otherwise" />
        <span>
          <span class="field-label">Sonst</span>
          <span class="field-hint">Nur, wenn bei keinem anderen Kanal eine „Nur wenn“-Bedingung zutrifft.</span>
        </span>
      </label>
    </div>

    {#if kind === "rules"}
      <RuleEditor {form} bind:match bind:rows idPrefix="route" />
    {/if}
    <p class="muted small">Vorschau: <strong>{describeCondition(condition)}</strong></p>
    {#if error}<div class="notice error">{error}</div>{/if}
  </form>
  {#snippet footer()}
    <button type="button" class="btn" onclick={() => (open = false)}>Abbrechen</button>
    <button type="submit" form="rule-form" class="btn primary" disabled={busy || incomplete}>Speichern</button>
  {/snippet}
</Modal>

<style>
  .choices {
    gap: 0.4rem;
  }
</style>
