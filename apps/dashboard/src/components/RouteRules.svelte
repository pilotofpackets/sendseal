<script lang="ts">
  /** Bearbeitet die Bedingung einer Route: immer · nur wenn … · sonst. */
  import { RULE_OPS, describeCondition, type RouteCondition, type RouteRule, type RuleOp } from "@sendseal/shared";
  import { api, type FormDetail, type Route } from "../lib/api.js";
  import { toast } from "../lib/toast.svelte.js";
  import Modal from "./Modal.svelte";

  let {
    open = $bindable(false),
    form,
    route,
    onchange,
  }: { open?: boolean; form: FormDetail; route: Route | null; onchange: (f: FormDetail) => void } = $props();

  type Kind = "always" | "rules" | "otherwise";
  type Row = { field: string; op: RuleOp; value: string };

  let kind = $state<Kind>("always");
  let match = $state<"all" | "any">("all");
  let rows = $state<Row[]>([]);
  let busy = $state(false);
  let error = $state<string | null>(null);

  const OP_LABEL: Record<RuleOp, string> = {
    equals: "ist",
    not_equals: "ist nicht",
    contains: "enthält",
    not_contains: "enthält nicht",
    starts_with: "beginnt mit",
    ends_with: "endet mit",
    empty: "ist leer",
    not_empty: "ist ausgefüllt",
  };
  const needsValue = (op: RuleOp) => op !== "empty" && op !== "not_empty";
  const e2e = $derived(form.e2eMode !== "off");

  // Beim Öffnen den gespeicherten Stand übernehmen
  $effect(() => {
    if (!open || !route) return;
    const c = route.condition;
    error = null;
    if (!c) {
      kind = "always";
      match = "all";
      rows = [{ field: "", op: "equals", value: "" }];
    } else if ("otherwise" in c) {
      kind = "otherwise";
      rows = [{ field: "", op: "equals", value: "" }];
    } else {
      kind = "rules";
      match = c.match;
      rows = c.rules.map((r) => ({ field: r.field, op: r.op, value: r.value ?? "" }));
    }
  });

  const condition = $derived.by((): RouteCondition | null => {
    if (kind === "always") return null;
    if (kind === "otherwise") return { otherwise: true };
    const rules: RouteRule[] = rows.map((r) => (needsValue(r.op) ? { field: r.field.trim(), op: r.op, value: r.value.trim() } : { field: r.field.trim(), op: r.op }));
    return { match, rules };
  });
  const incomplete = $derived(kind === "rules" && rows.some((r) => !r.field.trim() || (needsValue(r.op) && !r.value.trim())));
  const hiddenFields = $derived(
    kind === "rules" && e2e ? rows.map((r) => r.field.trim()).filter((f) => f && !f.startsWith("$") && !form.e2ePlainFields.includes(f)) : [],
  );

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
      <div class="row">
        <select bind:value={match} aria-label="Verknüpfung">
          <option value="all">alle Regeln zutreffen</option>
          <option value="any">mindestens eine Regel zutrifft</option>
        </select>
      </div>
      <datalist id="rule-fields">
        <option value="$origin">Webseite</option>
        <option value="$country">Land (z. B. DE)</option>
        {#each form.e2ePlainFields as f (f)}<option value={f}></option>{/each}
      </datalist>
      {#each rows as row, i (i)}
        <div class="rule">
          <input type="text" list="rule-fields" bind:value={row.field} placeholder="Feldname, z. B. thema" aria-label="Feld" spellcheck="false" />
          <select bind:value={row.op} aria-label="Vergleich">
            {#each RULE_OPS as op (op)}<option value={op}>{OP_LABEL[op]}</option>{/each}
          </select>
          {#if needsValue(row.op)}
            <input type="text" bind:value={row.value} placeholder="Wert" aria-label="Wert" maxlength="200" />
          {:else}
            <span></span>
          {/if}
          <button type="button" class="btn sm ghost" disabled={rows.length === 1} onclick={() => rows.splice(i, 1)} aria-label="Regel entfernen">✕</button>
        </div>
      {/each}
      <div class="row">
        <button type="button" class="btn sm" disabled={rows.length >= 10} onclick={() => rows.push({ field: "", op: "equals", value: "" })}>+ Regel</button>
      </div>
      <p class="faint small">
        Feldname wie im HTML (<code>name="thema"</code>). Groß-/Kleinschreibung egal. <code>$origin</code> = Webseite, <code>$country</code> = Land des Absenders.
      </p>
      {#if hiddenFields.length > 0}
        <div class="notice">
          <span aria-hidden="true">⚠</span>
          <span>E2E ist an: {hiddenFields.join(", ")} {hiddenFields.length === 1 ? "ist" : "sind"} verschlüsselt und für Regeln unsichtbar (gilt als leer). Nur unverschlüsselt erlaubte Felder lassen sich prüfen.</span>
        </div>
      {/if}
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
  .rule {
    display: grid;
    grid-template-columns: 1.2fr 0.9fr 1.4fr auto;
    gap: 0.5rem;
    align-items: center;
  }
  @media (max-width: 640px) {
    .rule {
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
