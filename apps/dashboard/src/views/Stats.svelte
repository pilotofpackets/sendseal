<script lang="ts">
  /** Statistik aus den Tageszählern: Kennzahlen, Eingänge pro Tag (Säulen mit Tooltip), Tabelle pro Formular. */
  import { api, type Stats, type StatsCounts } from "../lib/api.js";
  import { formatDay } from "../lib/format.js";

  let days = $state(30);
  let stats = $state<Stats | null>(null);
  let loadError = $state<string | null>(null);

  async function load(n: number) {
    try {
      stats = await api.stats.get(n);
      loadError = null;
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
    }
  }
  $effect(() => {
    void load(days);
  });

  const nf = new Intl.NumberFormat("de-DE");
  const fmt = (n: number) => nf.format(n);

  const TILES: { key: keyof StatsCounts; label: string }[] = [
    { key: "received", label: "Eingegangen" },
    { key: "delivered", label: "Zustellungen" },
    { key: "failed", label: "Fehlgeschlagen" },
    { key: "spam", label: "Spam" },
  ];

  // ---------- Säulen: Eingänge pro Tag ----------
  const H = 160;
  const PAD_TOP = 8;
  /** Platz links für die Achsenwerte */
  const GUTTER = 36;
  let width = $state(720);
  /** saubere obere Achsengrenze (1, 2, 5 × 10^n) */
  function niceMax(v: number): number {
    if (v <= 4) return 4;
    const p = 10 ** Math.floor(Math.log10(v));
    for (const m of [1, 2, 5, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }
  const chart = $derived.by(() => {
    if (!stats) return null;
    const values = stats.days.map((d) => d.received);
    const max = niceMax(Math.max(0, ...values));
    const slot = (width - GUTTER) / values.length;
    const barW = Math.max(1, Math.min(24, slot - 2));
    const y = (v: number) => PAD_TOP + (H - PAD_TOP) * (1 - v / max);
    return {
      max,
      ticks: [0, max / 2, max],
      y,
      bars: stats.days.map((d, i) => {
        const h = H - y(d.received);
        const x = GUTTER + i * slot + (slot - barW) / 2;
        return { day: d.day, value: d.received, x, w: barW, h, slotX: GUTTER + i * slot, slotW: slot };
      }),
    };
  });

  /** Säule mit 4px-Rundung oben, eckig an der Grundlinie */
  function barPath(x: number, w: number, h: number): string {
    if (h <= 0) return "";
    const r = Math.min(4, w / 2, h);
    const top = H - h;
    return `M${x},${H}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${H}Z`;
  }

  let hover = $state<{ day: string; value: number; x: number; y: number } | null>(null);
</script>

<header class="spread">
  <div>
    <h1>Statistik</h1>
    <p class="muted">Nur Zahlen pro Formular und Tag – keine Inhalte. Am 1. jedes Monats kann ein Bericht an einen Kanal gehen (Zustellung → Einstellungen).</p>
  </div>
  <label class="field period">
    <span class="sr-only">Zeitraum</span>
    <select bind:value={days}>
      <option value={7}>letzte 7 Tage</option>
      <option value={30}>letzte 30 Tage</option>
      <option value={90}>letzte 90 Tage</option>
      <option value={365}>letzte 365 Tage</option>
    </select>
  </label>
</header>

{#if loadError}
  <div class="notice error">{loadError}</div>
{:else if !stats || !chart}
  <div class="empty">Lade …</div>
{:else}
  <div class="tiles">
    {#each TILES as t (t.key)}
      <div class="card tile">
        <div class="tile-label">{t.label}</div>
        <div class="tile-value">{fmt(stats.totals[t.key])}</div>
      </div>
    {/each}
  </div>

  <section class="card">
    <div class="card-head">
      <h2>Eingänge pro Tag</h2>
      <span class="faint small">{formatDay(stats.from)} – {formatDay(stats.to)}</span>
    </div>
    <div class="card-body">
      <div class="chart" bind:clientWidth={width}>
        <svg width="100%" height={H + 22} viewBox={`0 0 ${width} ${H + 22}`} role="img" aria-label={`Eingänge pro Tag, insgesamt ${stats.totals.received}`}>
          {#each chart.ticks as t (t)}
            <line class="grid" x1={GUTTER} x2={width} y1={chart.y(t)} y2={chart.y(t)} />
          {/each}
          {#each chart.bars as b (b.day)}
            <path class={["bar", { active: hover?.day === b.day }]} d={barPath(b.x, b.w, b.h)} />
            <!-- Trefferfläche: die ganze Spalte, nicht nur die Säule -->
            <rect
              class="hit"
              x={b.slotX}
              y="0"
              width={b.slotW}
              height={H}
              role="presentation"
              onmouseenter={() => (hover = { day: b.day, value: b.value, x: b.x + b.w / 2, y: H - b.h })}
              onmouseleave={() => (hover = null)}
            />
          {/each}
          <text class="axis" x={GUTTER} y={H + 16}>{formatDay(stats.from)}</text>
          <text class="axis" x={width} y={H + 16} text-anchor="end">{formatDay(stats.to)}</text>
        </svg>
        <div class="ticks" aria-hidden="true">
          {#each chart.ticks as t (t)}<span style:top={`${chart.y(t)}px`}>{fmt(t)}</span>{/each}
        </div>
        {#if hover}
          <div class="tip" style:left={`${hover.x}px`} style:top={`${hover.y}px`}>
            <strong>{fmt(hover.value)}</strong> <span class="faint">am {formatDay(hover.day)}</span>
          </div>
        {/if}
      </div>
      <details>
        <summary class="small muted">Als Tabelle</summary>
        <table class="list compact">
          <thead><tr><th>Tag</th><th class="num">Eingegangen</th><th class="num">Zugestellt</th><th class="num">Fehlgeschlagen</th><th class="num">Spam</th></tr></thead>
          <tbody>
            {#each [...stats.days].reverse() as d (d.day)}
              <tr><td>{formatDay(d.day)}</td><td class="num">{fmt(d.received)}</td><td class="num">{fmt(d.delivered)}</td><td class="num">{fmt(d.failed)}</td><td class="num">{fmt(d.spam)}</td></tr>
            {/each}
          </tbody>
        </table>
      </details>
    </div>
  </section>

  <section class="card">
    <div class="card-head"><h2>Pro Formular</h2></div>
    {#if stats.forms.length === 0}
      <div class="empty">Keine Ereignisse in diesem Zeitraum.</div>
    {:else}
      <table class="list">
        <thead>
          <tr><th>Formular</th><th class="num">Eingegangen</th><th class="num">Zugestellt</th><th class="num">Fehlgeschlagen</th><th class="num">Spam</th><th class="num">Gefiltert</th><th class="num">Abgelehnt</th></tr>
        </thead>
        <tbody>
          {#each stats.forms as f (f.formId)}
            <tr>
              <td><a href={`#/forms/${f.formId}`}>{f.formName}</a></td>
              <td class="num">{fmt(f.received)}</td>
              <td class="num">{fmt(f.delivered)}</td>
              <td class="num">{fmt(f.failed)}</td>
              <td class="num">{fmt(f.spam)}</td>
              <td class="num">{fmt(f.filtered)}</td>
              <td class="num">{fmt(f.rejected)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
    <p class="card-body faint small">Zustellungen zählen pro Kanal: eine Nachricht an zwei Kanäle ergibt zwei Zustellungen. „Abgelehnt“ sind ungültige Einsendungen (z. B. falsche Webseite, Turnstile fehlgeschlagen).</p>
  </section>
{/if}

<style>
  .period {
    min-width: 12rem;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    gap: 0.75rem;
    margin-bottom: 1rem;
  }
  .tile {
    padding: 0.9rem 1rem;
  }
  .tile-label {
    font-size: 0.85rem;
    color: var(--ink-2);
  }
  .tile-value {
    font-size: 1.7rem;
    font-weight: 600;
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }
  .chart {
    position: relative;
    padding-left: 0;
  }
  svg {
    display: block;
    overflow: visible;
  }
  .grid {
    stroke: var(--line);
    stroke-width: 1;
  }
  .bar {
    fill: var(--seal);
  }
  .bar.active {
    opacity: 0.8;
  }
  .hit {
    fill: transparent;
  }
  .axis {
    fill: var(--ink-3);
    font-size: 11px;
  }
  .ticks span {
    position: absolute;
    left: 0;
    width: 28px;
    text-align: right;
    transform: translateY(-50%);
    font-size: 11px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }
  .tip {
    position: absolute;
    transform: translate(-50%, calc(-100% - 8px));
    background: var(--card);
    border: 1px solid var(--line-2);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow);
    padding: 0.3rem 0.55rem;
    font-size: 0.85rem;
    white-space: nowrap;
    pointer-events: none;
  }
  details {
    margin-top: 0.75rem;
  }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  table.compact td,
  table.compact th {
    padding-top: 0.25rem;
    padding-bottom: 0.25rem;
  }
</style>
