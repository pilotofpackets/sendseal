<script lang="ts">
  /** Filter pro Formular, Übersicht aller Regeln in Auswertungsreihenfolge und Probelauf. */
  import { api, type FormDetail, type FormFilterInput, type RulesTestResult, type SpamMode } from "../lib/api.js";
  import { CHANNEL_LABEL } from "../lib/format.js";
  import { toast, toastError } from "../lib/toast.svelte.js";
  import Confirm from "./Confirm.svelte";
  import FilterEditor from "./FilterEditor.svelte";

  let { form, onchange }: { form: FormDetail; onchange: (f: FormDetail) => void } = $props();

  let editorOpen = $state(false);
  let editIndex = $state<number | null>(null);
  let removeIndex = $state<number | null>(null);
  let confirmOpen = $state(false);
  let busy = $state(false);

  const plain = (f: FormDetail["filters"][number]): FormFilterInput => ({ label: f.label, action: f.action, condition: f.condition });

  async function saveAll(list: FormFilterInput[], message: string) {
    busy = true;
    try {
      onchange(await api.forms.update(form.id, { filters: list }));
      toast(message);
    } finally {
      busy = false;
    }
  }

  async function onsave(f: FormFilterInput) {
    const list = form.filters.map(plain);
    if (editIndex === null) list.push(f);
    else list[editIndex] = f;
    await saveAll(list, editIndex === null ? "Filter angelegt" : "Filter gespeichert");
  }

  async function move(i: number, d: -1 | 1) {
    const list = form.filters.map(plain);
    const [x] = list.splice(i, 1);
    list.splice(i + d, 0, x!);
    await saveAll(list, "Reihenfolge geändert").catch(toastError);
  }

  async function remove() {
    if (removeIndex === null) return;
    const list = form.filters.map(plain).filter((_, i) => i !== removeIndex);
    await saveAll(list, "Filter gelöscht").catch(toastError);
  }

  // ---------- Spam-Score ----------
  const SPAM_MODE_TEXT: Record<SpamMode, string> = {
    off: "aus",
    mark: "als Spam markieren",
    drop: "still verwerfen",
  };
  let spamMode = $state<SpamMode>("off");
  let spamThreshold = $state(5);
  $effect.pre(() => {
    spamMode = form.spam.mode;
    spamThreshold = form.spam.threshold;
  });
  const spamDirty = $derived(spamMode !== form.spam.mode || spamThreshold !== form.spam.threshold);
  const spamValid = $derived(Number.isInteger(spamThreshold) && spamThreshold >= 1 && spamThreshold <= 20);

  async function saveSpam(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    try {
      onchange(await api.forms.update(form.id, { spam: { mode: spamMode, threshold: spamThreshold } }));
      toast("Spam-Score gespeichert");
    } catch (err) {
      toastError(err);
    } finally {
      busy = false;
    }
  }

  // ---------- Probelauf ----------
  let sample = $state("betreff: Frage zur Rechnung\nnachricht: Bitte um Rückruf");
  let page = $state("");
  let origin = $state("");
  let country = $state("");
  let result = $state<RulesTestResult | null>(null);
  let testing = $state(false);

  function parseSample(text: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const line of text.split("\n")) {
      const i = line.indexOf(":");
      if (i <= 0) continue;
      const k = line.slice(0, i).trim();
      const v = line.slice(i + 1).trim();
      if (k && v) out[k] = out[k] ? `${out[k]}\n${v}` : v;
    }
    return out;
  }

  async function test(e: SubmitEvent) {
    e.preventDefault();
    testing = true;
    try {
      result = await api.forms.testRules(form.id, { fields: parseSample(sample), page: page.trim(), origin: origin.trim(), country: country.trim() });
    } catch (err) {
      toastError(err);
    } finally {
      testing = false;
    }
  }
</script>

<section class="card">
  <div class="card-head">
    <h2>Regelwerk</h2>
    <button class="btn sm" onclick={() => ((editIndex = null), (editorOpen = true))} disabled={busy || form.filters.length >= 10}>+ Filter</button>
  </div>
  <div class="card-body stack">
    <p class="muted small">
      Reihenfolge der Auswertung: erst die <strong>Filter</strong> (der erste passende entscheidet), dann der <strong>Spam-Score</strong>, dann die <strong>Bedingungen der Kanäle</strong>.
      Bedingungen bearbeitest du oben bei den Kanälen.
    </p>

    <ol class="flow">
      {#each form.filters as f, i (i)}
        <li>
          <span class="step">Filter {i + 1}</span>
          <span class="what">
            {#if f.label}<strong>{f.label}</strong>{" · "}{/if}wenn {f.conditionText}
            → <span class={["badge", { warn: f.action === "drop" }]}>{f.actionText}</span>
            {#if f.hiddenFields.length}<span class="badge warn" title={`${f.hiddenFields.join(", ")} ist bei E2E verschlüsselt`}>greift nicht</span>{/if}
          </span>
          <span class="row nowrap actions">
            <button class="btn sm ghost" aria-label="nach oben" disabled={busy || i === 0} onclick={() => move(i, -1)}>↑</button>
            <button class="btn sm ghost" aria-label="nach unten" disabled={busy || i === form.filters.length - 1} onclick={() => move(i, 1)}>↓</button>
            <button class="btn sm ghost" onclick={() => ((editIndex = i), (editorOpen = true))}>Bearbeiten</button>
            <button class="btn sm ghost" onclick={() => ((removeIndex = i), (confirmOpen = true))} aria-label="Filter löschen">✕</button>
          </span>
        </li>
      {/each}
      <li>
        <span class="step">Spam-Score</span>
        <span class="what">
          {#if form.spam.mode === "off"}
            <span class="faint">aus</span>
          {:else}
            ab <strong>{form.spam.threshold}</strong> Punkten → <span class={["badge", { warn: form.spam.mode === "drop" }]}>{SPAM_MODE_TEXT[form.spam.mode]}</span>
          {/if}
        </span>
        <span></span>
      </li>
      {#each form.routes as r (r.id)}
        <li>
          <span class="step">Kanal</span>
          <span class="what">
            <span class="badge">{CHANNEL_LABEL[r.channel.type]}</span> <strong>{r.channel.label}</strong> · {r.conditionText}
            {#if r.conditionHidden.length}<span class="badge warn">greift nicht</span>{/if}
            {#if !r.channel.verified}<span class="badge">unbestätigt</span>{/if}
          </span>
        </li>
      {:else}
        <li><span class="step">Kanal</span><span class="what faint">Noch kein Kanal verbunden.</span></li>
      {/each}
    </ol>

    <form class="stack spam" onsubmit={saveSpam}>
      <h3>Spam-Score</h3>
      <p class="muted small">
        Punkte für typische Spam-Merkmale: mehrere Links, Link-Markup, Spam-Wörter (z. B. „SEO services“, „casino“), Wegwerf-Adressen,
        Text fast nur in Großbuchstaben, Links im Namensfeld. Läuft nach den Filtern, ohne externe Dienste.
        {#if form.e2eMode !== "off"}Bei E2E zählen nur die unverschlüsselten Felder.{/if}
      </p>
      <div class="row wrap">
        <label class="field">
          <span class="field-label">Ab Schwellwert</span>
          <select bind:value={spamMode}>
            <option value="off">aus</option>
            <option value="mark">als Spam markieren („[Spam?]“ im Betreff)</option>
            <option value="drop">still verwerfen</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Schwellwert (Punkte)</span>
          <input type="number" min="1" max="20" step="1" bind:value={spamThreshold} disabled={spamMode === "off"} />
        </label>
        <button class="btn" type="submit" disabled={busy || !spamDirty || !spamValid}>Speichern</button>
      </div>
      <span class="field-hint">Empfehlung: erst „markieren“ mit 5 Punkten und beobachten, dann ggf. „verwerfen“. Verworfenes ist nicht wiederherstellbar.</span>
    </form>

    <form class="stack tester" onsubmit={test}>
      <h3>Ausprobieren</h3>
      <div class="grid-2">
        <label class="field">
          <span class="field-label">Felder, eins pro Zeile</span>
          <textarea bind:value={sample} rows="4" spellcheck="false"></textarea>
          <span class="field-hint">Format <code>feld: wert</code>. Es wird nichts zugestellt.</span>
        </label>
        <div class="stack">
          <label class="field">
            <span class="field-label">Seite</span>
            <input type="text" bind:value={page} placeholder="/jobs/entwickler" />
          </label>
          <div class="grid-2">
            <label class="field">
              <span class="field-label">Webseite</span>
              <input type="text" bind:value={origin} placeholder="https://example.com" />
            </label>
            <label class="field">
              <span class="field-label">Land</span>
              <input type="text" bind:value={country} placeholder="DE" maxlength="2" />
            </label>
          </div>
        </div>
      </div>
      <div class="row"><button class="btn" type="submit" disabled={testing}>Regeln prüfen</button></div>
      {#if result}
        <div class="result" aria-live="polite">
          {#if result.filter}
            <p>
              Filter {result.filter.index + 1}{result.filter.label ? ` („${result.filter.label}“)` : ""} greift →
              <strong>{result.filter.actionText}</strong>{result.filter.action === "drop" ? ": nichts wird zugestellt." : "."}
            </p>
          {:else}
            <p class="muted">Kein Filter greift.</p>
          {/if}
          <p>
            Spam-Score <strong>{result.spamScore.score}</strong>
            {#if result.spamScore.reasons.length}<span class="faint small">({result.spamScore.reasons.map((r) => `${r.text}${r.detail ? ` – ${r.detail}` : ""} +${r.points}`).join(", ")})</span>{/if}
            {#if result.filter}<span class="faint small"> · zählt nicht, der Filter hat entschieden</span>
            {:else if result.spamScore.mode === "off"}<span class="faint small"> · Spam-Score ist aus</span>
            {:else if result.spamScore.verdict}→ <strong>{SPAM_MODE_TEXT[result.spamScore.verdict]}</strong>{result.spamScore.verdict === "drop" ? ": nichts wird zugestellt." : "."}
            {:else}<span class="faint small"> · unter dem Schwellwert {result.spamScore.threshold}</span>{/if}
          </p>
          {#if result.filter?.action !== "drop" && result.spamScore.verdict !== "drop"}
            <ul>
              {#each result.routes as r (r.id)}
                <li class={{ on: r.matched }}>
                  {r.matched ? "✓" : "–"} {r.channel.label}
                  <span class="faint small">({r.conditionText}){#if r.matched && !r.channel.verified} · unbestätigt, wird nicht beliefert{/if}</span>
                </li>
              {/each}
            </ul>
            {#if !result.routes.some((r) => r.delivered)}<p class="notice">Diese Nachricht würde nirgends zugestellt.</p>{/if}
          {/if}
          {#if result.ignoredFields.length}
            <p class="faint small">Bei E2E verschlüsselt und deshalb nicht geprüft: {result.ignoredFields.join(", ")}.</p>
          {/if}
        </div>
      {/if}
    </form>
  </div>
</section>

<FilterEditor bind:open={editorOpen} {form} filter={editIndex === null ? null : plain(form.filters[editIndex]!)} {onsave} />
<Confirm bind:open={confirmOpen} title="Filter löschen?" message="Der Filter wird sofort entfernt." onconfirm={remove} />

<style>
  .flow {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.4rem;
  }
  .flow li {
    display: grid;
    grid-template-columns: 5.5rem 1fr auto;
    gap: 0.75rem;
    align-items: center;
    padding: 0.5rem 0.7rem;
    border: 1px solid var(--line);
    border-radius: 8px;
  }
  .step {
    font-size: 0.78rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--ink-3);
  }
  .actions {
    gap: 0.2rem;
  }
  .nowrap {
    flex-wrap: nowrap;
  }
  .tester,
  .spam {
    border-top: 1px solid var(--line);
    padding-top: 1rem;
  }
  .wrap {
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.75rem;
  }
  .result ul {
    margin: 0.4rem 0;
    padding-left: 0;
    list-style: none;
  }
  .result li.on {
    color: var(--ok);
    font-weight: 600;
  }
</style>
