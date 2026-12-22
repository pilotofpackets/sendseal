<script lang="ts">
  /** Regel-Zeilen bearbeiten: Feld · Vergleich · Wert. Bei E2E nur sichtbare Felder auswählbar. */
  import type { FormDetail } from "../lib/api.js";
  import { META_OPTIONS, OPS, emptyRow, isList, needsValue, valuePlaceholder, type RuleRow } from "../lib/rules.js";

  let {
    form,
    match = $bindable("all"),
    rows = $bindable([]),
    idPrefix = "rule",
  }: { form: FormDetail; match?: "all" | "any"; rows?: RuleRow[]; idPrefix?: string } = $props();

  const e2e = $derived(form.e2eMode !== "off");
  // Feldnamen, die das Formular sicher kennt (Gestaltung, Klartext-Freigaben)
  const UI_NAMES: Record<string, string> = { name: "name", email: "email", phone: "telefon", subject: "betreff", message: "nachricht", file: "anhang" };
  const known = $derived([...new Set([...form.ui.fields.map((f) => UI_NAMES[f]!), ...form.e2ePlainFields])]);
  // bei E2E: gespeicherte Regeln auf inzwischen verschlüsselte Felder trotzdem anzeigen (als ungültig)
  const legacy = $derived(e2e ? rows.map((r) => r.field).filter((f) => f && !f.startsWith("$") && !form.e2ePlainFields.includes(f)) : []);
</script>

<div class="row">
  <select bind:value={match} aria-label="Verknüpfung">
    <option value="all">alle Regeln zutreffen</option>
    <option value="any">mindestens eine Regel zutrifft</option>
  </select>
</div>

{#if !e2e}
  <datalist id={`${idPrefix}-fields`}>
    {#each META_OPTIONS as m (m.field)}<option value={m.field}>{m.label}</option>{/each}
    {#each known as f (f)}<option value={f}></option>{/each}
  </datalist>
{/if}

{#each rows as row, i (i)}
  <div class="rule">
    {#if e2e}
      <select bind:value={row.field} aria-label="Feld" class={{ invalid: legacy.includes(row.field) }}>
        <option value="" disabled>Feld wählen …</option>
        {#each META_OPTIONS as m (m.field)}<option value={m.field}>{m.label}</option>{/each}
        {#if form.e2ePlainFields.length}
          <optgroup label="Unverschlüsselte Felder">
            {#each form.e2ePlainFields as f (f)}<option value={f}>{f}</option>{/each}
          </optgroup>
        {/if}
        {#if legacy.includes(row.field)}<option value={row.field}>{row.field} (verschlüsselt – greift nicht)</option>{/if}
      </select>
    {:else}
      <input type="text" list={`${idPrefix}-fields`} bind:value={row.field} placeholder="Feld, z. B. betreff oder $any" aria-label="Feld" spellcheck="false" />
    {/if}
    <select bind:value={row.op} aria-label="Vergleich">
      {#each OPS as o (o.op)}<option value={o.op}>{o.label}</option>{/each}
    </select>
    {#if needsValue(row.op)}
      <input type="text" bind:value={row.value} placeholder={valuePlaceholder(row)} aria-label="Wert" maxlength="500" />
    {:else}
      <span></span>
    {/if}
    <button type="button" class="btn sm ghost" disabled={rows.length === 1} onclick={() => rows.splice(i, 1)} aria-label="Regel entfernen">✕</button>
  </div>
  {#if isList(row.op)}<p class="faint small sub">Mehrere Werte durch Komma trennen – einer reicht. „Enthält das Wort“ trifft nur ganze Wörter: „rechnung“ findet „Rechnung!“, aber nicht „Rechnungsadresse“.</p>{/if}
  {#if row.op === "matches"}<p class="faint small sub"><code>*</code> = beliebig viel, <code>?</code> = ein Zeichen. Der ganze Wert muss passen, z. B. <code>/jobs/*</code>.</p>{/if}
{/each}

<div class="row">
  <button type="button" class="btn sm" disabled={rows.length >= 10} onclick={() => rows.push(emptyRow())}>+ Regel</button>
</div>

<p class="faint small">
  Feldname wie im HTML (<code>name="betreff"</code>), Groß-/Kleinschreibung egal.
  {#each META_OPTIONS as m, i (m.field)}<code>{m.field}</code> = {m.label} ({m.hint}){i < META_OPTIONS.length - 1 ? ", " : "."}{/each}
</p>
{#if e2e}
  <div class="notice info">
    <span aria-hidden="true">🔒</span>
    <span>
      E2E ist an: Der Server sieht nur die unverschlüsselt freigegebenen Felder{form.e2ePlainFields.length ? ` (${form.e2ePlainFields.join(", ")})` : " – im Moment keine"}.
      Nur diese, die Seite, Webseite und das Land lassen sich prüfen. Freigaben unter „Ende-zu-Ende“.
    </span>
  </div>
{/if}
{#if legacy.length > 0}
  <div class="notice">
    <span aria-hidden="true">⚠</span>
    <span>{legacy.join(", ")} {legacy.length === 1 ? "ist" : "sind"} verschlüsselt – diese Regel greift nie. Bitte ein sichtbares Feld wählen oder die Regel entfernen.</span>
  </div>
{/if}

<style>
  .rule {
    display: grid;
    grid-template-columns: 1.2fr 1fr 1.4fr auto;
    gap: 0.5rem;
    align-items: center;
  }
  .sub {
    margin-top: -0.5rem;
  }
  .invalid {
    border-color: var(--seal);
  }
  @media (max-width: 640px) {
    .rule {
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
