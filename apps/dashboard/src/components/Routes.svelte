<script lang="ts">
  import { api, type Channel, type FormDetail, type Route } from "../lib/api.js";
  import { CHANNEL_LABEL } from "../lib/format.js";
  import { href } from "../lib/router.svelte.js";
  import { toast, toastError } from "../lib/toast.svelte.js";
  import ChannelEditor from "./ChannelEditor.svelte";
  import RouteRules from "./RouteRules.svelte";
  import RouteTemplate from "./RouteTemplate.svelte";
  import TestButton from "./TestButton.svelte";

  let { form, onchange }: { form: FormDetail; onchange: (f: FormDetail) => void } = $props();

  let channels = $state<Channel[]>([]);
  let adding = $state("");
  let editorOpen = $state(false);
  let rulesOpen = $state(false);
  let rulesRoute = $state<Route | null>(null);
  let tplOpen = $state(false);
  let busy = $state(false);

  // Nur Kanäle des Formular-Besitzers kommen in Frage
  const own = $derived(channels.filter((c) => c.userId === form.userId));
  const connected = $derived(new Set(form.routes.map((r) => r.channel.id)));
  const available = $derived(own.filter((c) => !connected.has(c.id)));

  async function loadChannels() {
    try {
      channels = await api.channels.list();
    } catch (err) {
      toastError(err);
    }
  }
  loadChannels();

  async function run(action: () => Promise<FormDetail>, message?: string) {
    busy = true;
    try {
      onchange(await action());
      if (message) toast(message);
    } catch (err) {
      toastError(err);
    } finally {
      busy = false;
    }
  }

  function add() {
    if (!adding) return;
    const id = adding;
    adding = "";
    run(() => api.forms.addRoute(form.id, id, null), "Kanal verbunden");
  }

  function move(index: number, delta: -1 | 1) {
    const order = [...form.routes];
    const [moved] = order.splice(index, 1);
    if (!moved) return;
    order.splice(index + delta, 0, moved);
    // Positionen durchnummerieren (0, 1, 2 …), nur geänderte schreiben
    run(async () => {
      let latest = form;
      for (const [pos, r] of order.entries()) {
        if (r.position !== pos) latest = await api.forms.updateRoute(form.id, r.id, { position: pos });
      }
      return latest;
    });
  }

  async function created(c: Channel) {
    await loadChannels();
    if (c.userId === form.userId) run(() => api.forms.addRoute(form.id, c.id, null), "Kanal angelegt und verbunden");
  }
</script>

<section class="card">
  <div class="card-head">
    <div>
      <h2>Kanäle</h2>
      <p class="faint small">Jede Einsendung geht an alle verbundenen Kanäle, deren Bedingung passt. Fällt einer aus, springt der Ersatzkanal ein.</p>
    </div>
  </div>

  {#if form.routes.length === 0}
    <div class="empty">Noch kein Kanal verbunden.</div>
  {:else}
    <table class="list">
      <thead>
        <tr>
          <th>Kanal</th>
          <th>Wann</th>
          <th>Ersatzkanal bei Ausfall</th>
          <th><span class="sr-only">Aktionen</span></th>
        </tr>
      </thead>
      <tbody>
        {#each form.routes as r, i (r.id)}
          <tr>
            <td>
              <div class="row nowrap">
                <span class="badge">{CHANNEL_LABEL[r.channel.type]}</span>
                <strong>{r.channel.label}</strong>
              </div>
            </td>
            <td>
              <button
                class="btn sm ghost when"
                class:conditional={r.condition !== null}
                onclick={() => {
                  rulesRoute = r;
                  rulesOpen = true;
                }}
                title="Bedingung bearbeiten">{r.condition ? r.conditionText : "immer"} ✎</button>
              {#if r.conditionHidden.length > 0}
                <span class="badge warn" title={`${r.conditionHidden.join(", ")} ist bei E2E verschlüsselt`}>greift nicht</span>
              {/if}
            </td>
            <td>
              <select
                aria-label={`Ersatzkanal für ${r.channel.label}`}
                value={r.fallback?.id ?? ""}
                disabled={busy}
                onchange={(e) => {
                  const v = e.currentTarget.value || null;
                  run(() => api.forms.updateRoute(form.id, r.id, { fallbackChannelId: v }), v ? "Ersatzkanal gesetzt" : "Ersatzkanal entfernt");
                }}
              >
                <option value="">– keiner –</option>
                {#each own.filter((c) => c.id !== r.channel.id) as c (c.id)}
                  <option value={c.id}>{CHANNEL_LABEL[c.type]} · {c.label}</option>
                {/each}
              </select>
            </td>
            <td>
              <div class="row nowrap actions">
                <button
                  class="btn sm"
                  class:has-tpl={r.template !== null}
                  title={r.template ? "Eigene Vorlage aktiv" : "Betreff und Text anpassen"}
                  onclick={() => {
                    rulesRoute = r;
                    tplOpen = true;
                  }}>Vorlage{r.template ? " ✓" : ""}</button>
                <TestButton channelId={r.channel.id} label="Test" />
                <button class="btn sm ghost" onclick={() => move(i, -1)} disabled={busy || i === 0} aria-label="Nach oben">↑</button>
                <button class="btn sm ghost" onclick={() => move(i, 1)} disabled={busy || i === form.routes.length - 1} aria-label="Nach unten">↓</button>
                <button class="btn sm danger" onclick={() => run(() => api.forms.removeRoute(form.id, r.id), "Verbindung entfernt")} disabled={busy}>Trennen</button>
              </div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}

  <div class="card-body add">
    {#if available.length > 0}
      <select bind:value={adding} aria-label="Kanal zum Verbinden auswählen">
        <option value="" disabled>Vorhandenen Kanal wählen …</option>
        {#each available as c (c.id)}
          <option value={c.id}>{CHANNEL_LABEL[c.type]} · {c.label}{c.hint ? ` (${c.hint})` : ""}</option>
        {/each}
      </select>
      <button class="btn" onclick={add} disabled={!adding || busy}>Verbinden</button>
      <span class="faint small">oder</span>
    {/if}
    <button class="btn primary" onclick={() => (editorOpen = true)}>+ Neuer Kanal</button>
    <a class="faint small manage" href={href("/channels")}>Alle Kanäle verwalten →</a>
  </div>
</section>

<ChannelEditor bind:open={editorOpen} ownerId={form.userId} onsaved={created} />
<RouteRules bind:open={rulesOpen} {form} route={rulesRoute} {onchange} />
<RouteTemplate bind:open={tplOpen} {form} route={rulesRoute} {onchange} />

<style>
  .when {
    text-align: left;
    white-space: normal;
    max-width: 22rem;
  }
  .when.conditional,
  .has-tpl {
    color: var(--seal);
  }
  .add {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex-wrap: wrap;
    border-top: 1px solid var(--line);
  }
  .add select {
    width: auto;
    min-width: 260px;
    flex: 1 1 260px;
    max-width: 420px;
  }
  .manage {
    margin-left: auto;
  }
  .nowrap {
    flex-wrap: nowrap;
  }
  .actions {
    justify-content: flex-end;
  }
  td select {
    max-width: 280px;
  }
</style>
