<script lang="ts">
  import { VERSION } from "@sendseal/shared";
  import Seal from "./components/Seal.svelte";
  import Toasts from "./components/Toasts.svelte";
  import { href, router } from "./lib/router.svelte.js";
  import { isAdmin, loadSession, session } from "./lib/session.svelte.js";
  import Forms from "./views/Forms.svelte";
  import FormDetail from "./views/FormDetail.svelte";
  import Channels from "./views/Channels.svelte";
  import Users from "./views/Users.svelte";
  import ApiKeys from "./views/ApiKeys.svelte";
  import Failures from "./views/Failures.svelte";
  import Stats from "./views/Stats.svelte";
  import Backup from "./views/Backup.svelte";
  import { api, type UpdateStatus } from "./lib/api.js";

  loadSession();

  // Update-Hinweis für Admins; „Später“ blendet ihn bis zur nächsten neuen Version aus
  const DISMISS_KEY = "sendseal.update.dismissed";
  let update = $state<UpdateStatus | null>(null);
  let dismissed = $state(localStorage.getItem(DISMISS_KEY));
  let updateLoaded = false;
  $effect(() => {
    if (session.current.status !== "ready" || !isAdmin() || updateLoaded) return;
    updateLoaded = true;
    api.update().then(
      (u) => (update = u),
      () => {}, // still: ohne Verbindung eben kein Hinweis
    );
  });
  function dismissUpdate() {
    if (!update?.latest) return;
    localStorage.setItem(DISMISS_KEY, update.latest);
    dismissed = update.latest;
  }

  const nav = $derived([
    { path: "/forms", label: "Formulare" },
    { path: "/channels", label: "Kanäle" },
    { path: "/failures", label: "Zustellung" },
    { path: "/stats", label: "Statistik" },
    { path: "/keys", label: "API-Schlüssel" },
    { path: "/backup", label: "Sicherung" },
    ...(isAdmin() ? [{ path: "/users", label: "Benutzer" }] : []),
  ]);

  const section = $derived(router.segments[0] ?? "forms");
</script>

{#if session.current.status === "loading"}
  <div class="center"><Seal size={40} /></div>
{:else if session.current.status === "ready"}
  {@const me = session.current.me}
  <div class="shell">
    <aside>
      <a class="brand" href={href("/forms")}>
        <Seal />
        <span>SendSeal</span>
      </a>
      <nav aria-label="Hauptnavigation">
        {#each nav as item (item.path)}
          <a href={href(item.path)} class:active={section === item.path.slice(1)}>{item.label}</a>
        {/each}
      </nav>
      <div class="who">
        <div class="email" title={me.user.email}>{me.user.email}</div>
        <div class="faint small">{me.user.role === "admin" ? "Admin" : "Benutzer"}{me.environment !== "production" ? ` · ${me.environment}` : ""}</div>
      </div>
    </aside>

    <main>
      {#if isAdmin() && me.schema && me.schema.state !== "ok"}
        <div class="notice {me.schema.state === 'behind' ? 'error' : ''}" role="status">
          <div>
            {#if me.schema.state === "behind"}
              <strong>Datenbank-Update fehlt.</strong> Der Server v{me.version} erwartet die Migration
              <code>{me.schema.expected}</code>, eingespielt ist erst <code>{me.schema.current}</code>. Neue Funktionen
              können bis dahin mit Fehlern abbrechen. Nachholen:
              <code>pnpm --filter @sendseal/backend db:migrate:remote</code> (künftig erledigt das
              <code>pnpm --filter @sendseal/backend run deploy</code> automatisch).
            {:else if me.schema.state === "ahead"}
              <strong>Datenbank ist neuer als der Server.</strong> Eingespielt ist <code>{me.schema.current}</code>, der Server
              v{me.version} kennt nur bis <code>{me.schema.expected}</code>. Wurde eine ältere Version deployt?
            {:else}
              <strong>Schema-Stand unbekannt.</strong> Die Tabelle <code>d1_migrations</code> fehlt. Wurde die Datenbank ohne
              <code>wrangler d1 migrations apply</code> angelegt? Siehe Einrichtung, Abschnitt 5.
            {/if}
          </div>
        </div>
      {/if}

      {#if update?.newer && update.latest !== dismissed}
        <div class="notice info update" role="status">
          <div>
            <strong>SendSeal v{update.latest} ist verfügbar</strong> (hier läuft v{update.current}).
            {#if update.changelogUrl}<a href={update.changelogUrl} target="_blank" rel="noopener noreferrer">Was ist neu?</a>{/if}
            Aktualisieren: <code>git pull && pnpm install && pnpm --filter @sendseal/backend run deploy</code> – Migrationen spielt der Deploy mit ein.
          </div>
          <button class="btn ghost sm" onclick={dismissUpdate}>Später</button>
        </div>
      {/if}

      {#if section === "forms" && router.segments[1]}
        {#key router.segments[1]}
          <FormDetail id={router.segments[1]} />
        {/key}
      {:else if section === "channels"}
        <Channels />
      {:else if section === "stats"}
        <Stats />
      {:else if section === "failures"}
        <Failures />
      {:else if section === "backup"}
        <Backup />
      {:else if section === "keys"}
        <ApiKeys />
      {:else if section === "users" && isAdmin()}
        <Users />
      {:else}
        <Forms />
      {/if}

      <footer class="faint small">
        SendSeal Dashboard v{VERSION}
        {#if me.version !== VERSION}· Server v{me.version}{/if}
      </footer>
    </main>
  </div>
{:else}
  <div class="center">
    <div class="card gate">
      <Seal size={36} />
      {#if session.current.status === "unauthenticated"}
        <h1>Anmeldung abgelaufen</h1>
        <p class="muted">Die Sitzung bei Cloudflare Access ist abgelaufen oder fehlt.</p>
        <button class="btn primary" onclick={() => location.reload()}>Neu anmelden</button>
      {:else if session.current.status === "unknown_user"}
        <h1>Kein Zugang</h1>
        <p class="muted">{session.current.message}</p>
        <p class="faint small">Ein Admin muss dich zuerst als Benutzer eintragen.</p>
      {:else}
        <h1>Fehler</h1>
        <p class="muted">{session.current.message}</p>
        <button class="btn" onclick={loadSession}>Erneut versuchen</button>
      {/if}
      <p class="faint small">v{VERSION}</p>
    </div>
  </div>
{/if}

<Toasts />

<style>
  .shell {
    display: grid;
    grid-template-columns: 232px 1fr;
    min-height: 100vh;
    /* Spalte der Seitenleiste läuft bis ganz nach unten, auch wenn die Seite länger ist */
    background: linear-gradient(90deg, var(--paper-2) 0 231px, var(--line) 231px 232px, var(--paper) 232px);
  }
  aside {
    position: sticky;
    top: 0;
    height: 100vh;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    padding: 1.25rem 1rem;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    font-weight: 700;
    font-size: 1.08rem;
    letter-spacing: -0.01em;
    text-decoration: none;
    padding: 0 0.4rem;
  }
  nav {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }
  nav a {
    padding: 0.45rem 0.65rem;
    border-radius: var(--radius-sm);
    text-decoration: none;
    color: var(--ink-2);
    font-weight: 550;
  }
  nav a:hover {
    background: var(--line);
    color: var(--ink);
  }
  nav a.active {
    background: var(--card);
    color: var(--ink);
    box-shadow: var(--shadow);
  }
  .who {
    margin-top: auto;
    padding: 0.75rem 0.65rem 0;
    border-top: 1px solid var(--line);
  }
  .email {
    font-weight: 550;
    font-size: 0.88rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  main {
    padding: 2rem clamp(1rem, 4vw, 3rem) 1.5rem;
    max-width: 1080px;
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }
  .update {
    display: flex;
    gap: 1rem;
    align-items: flex-start;
    justify-content: space-between;
  }
  footer {
    margin-top: auto;
    padding-top: 2rem;
  }
  .center {
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 1rem;
  }
  .gate {
    max-width: 420px;
    padding: 2rem;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.8rem;
  }
  @media (max-width: 760px) {
    .shell {
      grid-template-columns: 1fr;
      background: var(--paper);
    }
    aside {
      position: static;
      height: auto;
      flex-direction: row;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.75rem 1.25rem;
      border-bottom: 1px solid var(--line);
      background: var(--paper-2);
    }
    nav {
      flex-direction: row;
    }
    .who {
      display: none;
    }
  }
</style>
