# Konzept: Multi-Channel Form-Backend („Formspree, aber modifiziert")

> **Status:** Entwurf / Diskussionsgrundlage
> **Baut auf:** [`projektbeschreibung_jb.md`](../projektbeschreibung_jb.md) (Cloudflare Workers, D1, No-Storage, RBAC)
> **Ziel-Version nach Umsetzung des MVP:** `v0.2.0`

---

## 1. Worum geht's?

Ein Dienst, den man auf **beliebigen Webseiten** einbindet (statische Seiten, WordPress, Hugo, React …), der Formulareingaben **sicher entgegennimmt**, **Spam aussortiert** und die Nachricht an **einen oder mehrere Kanäle** weiterleitet:

**E-Mail · Telegram · Slack · Microsoft Teams · Discord · Webhook · Push · …**

Vergleichbare Dienste und was wir uns von ihnen abschauen bzw. besser machen:

| Dienst | Gut | Fehlt / Schwäche | Unser Ansatz |
|---|---|---|---|
| **Formspree** | Dashboard, Spam-Filter, AJAX | Integrationen fast nur im Bezahlplan, Daten liegen in den USA | Alle Kanäle von Anfang an, EU / speicherlos möglich |
| **FormSubmit** | Kein Account nötig, `action="…/deine@mail"` | Mail-Adresse steht im Quelltext, kaum Kanäle | Öffentliche Form-ID statt Adresse, Ziele sind verifiziert |
| **Web3Forms** | Access-Key, einfach | Nur E-Mail (Rest per Webhook), wenig Regeln | Eigene Adapter je Kanal plus Routing-Regeln |

**Was uns abhebt:** selbst gehostet auf Cloudflare (praktisch kostenlos), *kein Speichern* der Nachrichten als Standard, Weiterleitung an mehrere Kanäle mit Regeln, optional **Ende-zu-Ende-Verschlüsselung**.

---

## 2. Architektur-Überblick

```mermaid
flowchart LR
    subgraph Client["Webseite des Kunden"]
        F["HTML-Formular / embed.js / API"]
    end

    F -->|"POST /f/:formId"| I["Worker: Ingest (Hono)"]

    I --> KV[("KV: Form-Config-Cache")]
    KV -. cache miss .-> D1[("D1: Users, Forms, Channels")]
    I --> TS["Turnstile-Prüfung"]
    I --> RL["Rate Limiter"]

    I -->|"enqueue (Payload nur transient)"| Q[["Cloudflare Queue"]]
    Q --> DSP["Worker: Dispatcher"]

    DSP --> M["E-Mail"]
    DSP --> T["Telegram"]
    DSP --> S["Slack"]
    DSP --> MS["Teams"]
    DSP --> DC["Discord"]
    DSP --> WH["Webhook (HMAC-signiert)"]

    DSP -->|"Fehler nach N Retries"| DLQ[["Dead-Letter-Queue"]]
    DSP --> AE[("Analytics Engine: Zähler, keine Inhalte")]

    ADM["Admin-Dashboard (Pages / Static Assets)"] --> API["Worker: Admin-API"] --> D1
```

### Ablauf einer Einsendung

1. **Ingest** (`POST /f/:formId`)
   - Form-Config aus **KV** laden (D1 nur bei Cache-Miss → schont das Lese-Limit)
   - Prüfungen, **günstigste zuerst**: Form aktiv? → Größe ≤ Limit → Origin erlaubt? → Honeypot leer? → Rate Limit → Turnstile-Token gültig?
   - Felder normalisieren und validieren (optional mit Schema pro Form)
   - Job in die **Queue** legen → sofort antworten (Redirect oder JSON) → **schnelle Antwort für den Besucher**
2. **Dispatcher** (Queue-Consumer)
   - Je Ziel-Kanal den passenden **Adapter** aufrufen
   - Bei Fehler: Retry mit Exponential Backoff (übernimmt die Queue), danach Dead-Letter-Queue und Fallback-Kanal
   - Zähler in **Analytics Engine** schreiben (keine D1-Schreibzugriffe, keine Inhalte)

> **Wichtig zum No-Storage-Prinzip:** Die Nachricht liegt nur **kurz in der Queue** (bis sie zugestellt ist bzw. die Retries ausgeschöpft sind), aber **nie in D1**. Optional verschlüsseln wir den Queue-Payload (AES-GCM, Schlüssel als Worker-Secret).
> **Fallback ohne Queue:** Für das allererste MVP kann der Ingest-Worker auch direkt mit `ctx.waitUntil()` zustellen. Das ist einfacher, bietet aber keine Retries.

---

## 3. Einbindung auf Webseiten (Developer Experience)

### 3.1 Reines HTML (funktioniert ohne JavaScript)

```html
<form action="https://forms.example.com/f/k3J9xQ2mP7aZ" method="POST">
  <input type="text"  name="name" required>
  <input type="email" name="email" required>
  <textarea name="message" required></textarea>

  <!-- optionale Steuerfelder -->
  <input type="hidden" name="_subject" value="Neue Anfrage von der Webseite">
  <input type="hidden" name="_next" value="https://meine-seite.de/danke">

  <!-- Honeypot: für Menschen unsichtbar -->
  <input type="text" name="_gotcha" style="display:none" tabindex="-1" autocomplete="off">

  <!-- Cloudflare Turnstile (optional, empfohlen) -->
  <div class="cf-turnstile" data-sitekey="0x4AAAA..."></div>
  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>

  <button type="submit">Senden</button>
</form>
```

### 3.2 AJAX / Fetch (JSON-Antwort)

```js
const res = await fetch("https://forms.example.com/f/k3J9xQ2mP7aZ", {
  method: "POST",
  headers: { "Accept": "application/json" },
  body: new FormData(formElement),
});
// → { ok: true, id: "sub_..." }  oder  { ok: false, error: "rate_limited" }
```

### 3.3 Drop-in-Snippet (`embed.js`)

```html
<script src="https://forms.example.com/embed.js" data-form="k3J9xQ2mP7aZ" defer></script>
<form data-cmf> ... </form>
```

Das Snippet übernimmt: AJAX-Versand, Ladezustand, Erfolgs- und Fehlermeldungen, Honeypot, Zeitprüfung und Turnstile automatisch.
**Ausbaustufe:** ein fertiges **Kontakt-Widget** (schwebender Button unten rechts mit Formular), das man komplett ohne eigenes HTML einbindet.

### 3.4 Reservierte Steuerfelder

| Feld | Zweck | Hinweis |
|---|---|---|
| `_subject` | Betreff bzw. Titel der Nachricht | CR/LF wird entfernt (Header-Injection) |
| `_replyto` / `email` | wird als `Reply-To` gesetzt | muss gültige Adresse sein |
| `_next` | Redirect nach Erfolg | nur Domains aus der Allowlist (sonst Open Redirect) |
| `_gotcha` | Honeypot | wenn ausgefüllt: still verwerfen, Antwort trotzdem „ok" |
| `_template` | Darstellungsvorlage (z. B. `table`, `plain`) | |
| `cf-turnstile-response` | Turnstile-Token | wird serverseitig geprüft |

> **Bewusst NICHT:** `_cc` / `_bcc` aus dem Formular übernehmen. Sonst kann jeder den Dienst als Spam-Schleuder missbrauchen. Weitere Empfänger werden nur im Dashboard konfiguriert.

---

## 4. Ausgabe-Kanäle (Adapter)

Jeder Kanal ist ein **Adapter** mit derselben Schnittstelle. Neue Kanäle kommen dazu, ohne den Kern anzufassen.

```ts
// packages/channels/src/types.ts
export interface Submission {
  id: string;
  formId: string;
  formName: string;
  fields: Record<string, string | string[]>;
  meta: { receivedAt: string; origin?: string; country?: string };
}

export interface DeliveryResult {
  ok: boolean;
  retryable?: boolean; // 5xx / 429 → true, 4xx-Konfigfehler → false
  error?: string;
}

export interface ChannelAdapter<Config> {
  type: "email" | "telegram" | "slack" | "teams" | "discord" | "webhook" | string;
  parseConfig(raw: unknown): Config;               // Zod-Validierung
  send(sub: Submission, cfg: Config, env: Env): Promise<DeliveryResult>;
}
```

```ts
// Beispiel: Telegram-Adapter
export const telegram: ChannelAdapter<{ chatId: string }> = {
  type: "telegram",
  parseConfig: (raw) => TelegramConfig.parse(raw),
  async send(sub, cfg, env) {
    const text = renderTelegramHtml(sub); // escaped <, >, & und kürzt auf 4096 Zeichen
    const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: cfg.chatId, text, parse_mode: "HTML" }),
    });
    return { ok: r.ok, retryable: r.status === 429 || r.status >= 500 };
  },
};
```

### 4.1 Kanal-Übersicht

| Kanal | Technik | Einrichtung für Nutzer | Sicherheits-Fallstricke | Prio |
|---|---|---|---|---|
| **E-Mail** | HTTP-API eines Providers (Resend, Postmark, Mailgun, Amazon SES, Brevo) **oder** Cloudflare Email Routing `send_email` (nur an verifizierte Adressen, passt gut für „an mich selbst") | Ziel-Adresse eintragen und per Klick bestätigen | `From` = eigene Domain (SPF/DKIM/DMARC!), Absender nur als `Reply-To`; Header-Injection | **MVP** |
| **Telegram** | Bot API `sendMessage` | **Ein gemeinsamer Bot** für den Dienst; Nutzer klickt Deep-Link `t.me/<Bot>?start=<token>` und der Chat ist automatisch verknüpft | HTML escapen, 4096-Zeichen-Limit | **MVP** |
| **Slack** | Incoming Webhook (später: Slack-App mit OAuth) | Webhook-URL einfügen | `<!channel>` / `@here`-Injection escapen | **MVP** |
| **Teams** | Workflows-Webhook (Power Automate) mit Adaptive Card | Webhook-URL aus „Workflows" einfügen | Alte O365-Connector-Webhooks sind abgekündigt, also direkt auf Workflows setzen | **MVP** |
| **Discord** | Webhook mit Embeds | Webhook-URL einfügen | `allowed_mentions: { parse: [] }` gegen `@everyone` | **MVP** |
| **Webhook (generisch)** | POST JSON, Header `X-Signature: sha256=…` (HMAC) | URL eintragen, Secret wird angezeigt | SSRF: keine privaten IPs/localhost; Timeout | **MVP** |
| Mattermost / Rocket.Chat | Slack-kompatible Webhooks | wie Slack | | später |
| ntfy / Gotify / Pushover | HTTP-Push | Topic bzw. Token | | später |
| Matrix | Client-Server-API (Bot-Account) | Raum-ID einladen | | später |
| Signal | über selbst gehosteten `signal-cli-rest-api` | eigener Server nötig | | Idee |
| WhatsApp | WhatsApp Business Cloud API | Meta-Business-Account, kostenpflichtig | Templates nötig | Idee |
| SMS | Twilio, MessageBird, seven.io | API-Key | kostet pro Nachricht | Idee |
| Google Sheets / Notion / Airtable | jeweilige API | OAuth bzw. API-Key | | später |
| n8n / Zapier / Make | über generischen Webhook | | | gratis dabei |

### 4.2 Routing & Regeln (das „modifizierte" an unserem Formspree)

- **Fan-out:** eine Einsendung geht an beliebig viele Kanäle (z. B. Mail + Telegram).
- **Bedingtes Routing:** `wenn Feld "abteilung" == "vertrieb" → Slack #sales, sonst → Mail an info@`
- **Fallback-Kette:** Telegram schlägt fehl → E-Mail.
- **Ruhezeiten:** nachts nur Mail, tagsüber zusätzlich Push.
- **Vorlagen pro Kanal:** kurze Variante für Chat, ausführliche Tabelle für Mail.
- **Autoresponder** an den Absender („Danke, wir melden uns"). ⚠️ Das ist ein Missbrauchsrisiko (siehe 5.3) und nur mit Turnstile-Pflicht und festem Text erlaubt.

---

## 5. Sicherheit & Spam-Schutz

### 5.1 Eingangsschutz (mehrstufig, günstigste Prüfung zuerst)

| # | Maßnahme | Kosten | Wirkung |
|---|---|---|---|
| 1 | **Größenlimit** (z. B. 64 KB ohne Dateien) und Feldanzahl-Limit | ~0 | gegen DoS und Müll |
| 2 | **Origin-/Referer-Allowlist** pro Form | ~0 | gegen Fremdnutzung der Form-ID (nicht fälschungssicher, filtert aber viele Bots) |
| 3 | **Honeypot-Feld** | ~0 | filtert einfache Bots |
| 4 | **Zeitprüfung** (signierter Zeitstempel von `embed.js`, Mindestdauer ~3 s) | ~0 | gegen sofort absendende Bots |
| 5 | **Rate Limiting** pro IP und pro Form (Workers Rate Limiting Binding) | gering | gegen Flooding |
| 6 | **Cloudflare Turnstile** (kostenlos, DSGVO-freundlicher als reCAPTCHA) | 1 Subrequest | starker Bot-Schutz |
| 7 | **Inhaltsfilter**: Link-Anzahl, Blocklist-Wörter, optional KI-Spam-Score (Workers AI) | mittel | gegen menschlichen bzw. KI-Spam |

Spam wird **still verworfen** (der Bot bekommt trotzdem „ok"), damit Bots nicht lernen, was sie verrät.

### 5.2 Ausgangsschutz

- **Escaping je Kanal** (HTML für Mail/Telegram, mrkdwn für Slack, Markdown für Discord). Nutzereingaben gelten **immer als unsicher**.
- **Mention-Injection** verhindern (`@everyone`, `<!channel>`).
- **Header-Injection** in E-Mail: keine Zeilenumbrüche in `Subject` und `Reply-To`.
- **SSRF-Schutz** für Webhooks: nur `https://`, keine privaten oder link-lokalen IP-Bereiche, kein Redirect-Following.
- **HMAC-Signatur** auf ausgehenden Webhooks, damit der Empfänger die Herkunft prüfen kann.
- **Open Redirect**: `_next` nur auf erlaubte Domains.

### 5.3 Missbrauch des Dienstes selbst verhindern

- **Ziele müssen verifiziert sein**: E-Mail per Bestätigungslink, Telegram per `/start`-Deep-Link, Webhooks durch den Account-Besitzer. So kann niemand über den Dienst **fremde Leute zuspammen**.
- **Form-ID statt E-Mail im HTML** (anders als FormSubmit): keine Adressen-Harvester.
- **Autoresponder** nur mit Turnstile, festem Text ohne Nutzereingaben und Limit pro Empfänger-Adresse.

### 5.4 Geheimnisse & Konten

- Kanal-Secrets (Webhook-URLs, Tokens) werden **in D1 verschlüsselt** gespeichert (AES-GCM, Master-Key als `wrangler secret`).
- **Dashboard-Login:** Am einfachsten und sichersten ist **Cloudflare Access** (Zero Trust, gratis bis 50 Nutzer) vor das Admin-Dashboard zu schalten. Dann gibt es kaum eigenen Auth-Code.
  Alternativ eigener Login: Passwort-Hash mit PBKDF2 über WebCrypto. ⚠️ Das **Free-Tier-CPU-Limit (10 ms)** beachten, bcrypt/argon2 sind dafür zu schwer. Optional Passkeys/WebAuthn.
- **API-Keys** für die REST-API: nur gehasht speichern (SHA-256), Präfix zur Anzeige (`cmf_live_ab12…`).

### 5.5 Datenschutz (DSGVO)

- **Standard: keine Speicherung** der Inhalte (siehe Spezifikation). Logs enthalten nur Metadaten (Zeit, Form, Kanal, Status).
- **IP-Adressen** nur gehasht und kurzlebig für das Rate Limiting.
- **EU-Jurisdiktion** für D1/R2 wählen, wo möglich.
- **Optional E2E-Modus („Zero-Knowledge")**: `embed.js` verschlüsselt die Felder im Browser mit dem **öffentlichen Schlüssel** des Form-Besitzers (OpenPGP oder age). Der Worker sieht nur Chiffretext und leitet ihn per Mail weiter.
  → Nur für E-Mail/Webhook sinnvoll; Chat-Kanäle bekommen dann nur „Neue verschlüsselte Nachricht eingegangen".
- Textbaustein für die **Datenschutzerklärung** der einbindenden Webseite im Dashboard bereitstellen.

---

## 6. Datenmodell (Erweiterung der bestehenden Spezifikation)

```sql
-- Ergänzt prj-miscs/database/schema.sql

-- Formulare: erweitert um Spam- und Origin-Einstellungen
ALTER TABLE forms ADD COLUMN name TEXT NOT NULL DEFAULT 'Unbenannt';
ALTER TABLE forms ADD COLUMN allowed_origins TEXT;          -- JSON-Array, z. B. ["https://meine-seite.de"]
ALTER TABLE forms ADD COLUMN turnstile_required INTEGER DEFAULT 0;
ALTER TABLE forms ADD COLUMN field_schema TEXT;             -- optionales JSON-Schema für Validierung
-- target_email wandert langfristig in channels (type = 'email')

-- Ausgabe-Kanäle eines Users (wiederverwendbar über mehrere Forms)
CREATE TABLE channels (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    type TEXT NOT NULL,                     -- email | telegram | slack | teams | discord | webhook ...
    label TEXT NOT NULL,                    -- z. B. "Telegram privat"
    config_encrypted TEXT NOT NULL,         -- AES-GCM-verschlüsseltes JSON
    verified_at DATETIME,                   -- NULL = noch nicht bestätigt, wird nicht beliefert
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Welche Form geht an welchen Kanal, unter welcher Bedingung
CREATE TABLE form_routes (
    id TEXT PRIMARY KEY,
    form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    condition TEXT,                         -- JSON-Regel, NULL = immer
    template TEXT,                          -- optionale Vorlage
    fallback_channel_id TEXT REFERENCES channels(id),
    position INTEGER DEFAULT 0
);

-- API-Keys für die REST-API
CREATE TABLE api_keys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    last_used_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

Statistiken (Eingänge, Spam, Fehler pro Kanal) landen in **Workers Analytics Engine** statt in D1. So bleiben die D1-Schreibzugriffe auch bei viel Traffic nahe null.

---

## 7. Admin-Dashboard: Funktionen

- **Formulare:** anlegen, aktivieren/deaktivieren, Origins, Turnstile, Redirect-URL
- **Embed-Code-Generator:** HTML / fetch / `embed.js` / Widget zum Kopieren
- **Kanäle verbinden:** Assistent je Kanal (Telegram per Deep-Link, Slack/Teams/Discord per URL, Mail mit Bestätigung)
- **„Test senden"-Button** pro Kanal und pro Form
- **Routing-Editor:** Regeln per Klick („wenn Feld X = Y → Kanal Z")
- **Statistiken:** Eingänge, Spam-Quote, Zustellfehler, Graph über Zeit
- **Dead-Letter-Ansicht:** fehlgeschlagene Zustellungen (nur Metadaten) mit „Erneut versuchen"
- **Benutzerverwaltung** (Admin) gemäß RBAC aus der Spezifikation
- **Versionsnummer im Footer** (laut Spezifikation Pflicht)

---

## 8. Tech-Stack (Vorschlag)

| Bereich | Wahl | Warum |
|---|---|---|
| Runtime | Cloudflare Workers | Edge, Free Tier, keine Server |
| HTTP-Framework | **Hono** | klein, schnell, für Workers gemacht |
| Validierung | **Zod** | Typen und Validierung in einem |
| DB | **D1** (+ optional Drizzle ORM) | SQL, migrationsfähig |
| Cache | **KV** | Form-Config ohne D1-Reads |
| Async / Retries | **Queues** (+ Dead-Letter-Queue) | Zuverlässige Zustellung |
| Dateien (später) | **R2** mit Auto-Löschung (Lifecycle) | Anhänge als zeitlich begrenzte, signierte Links |
| Bot-Schutz | **Turnstile** + Rate Limiting Binding | kostenlos, nativ |
| Statistik | **Analytics Engine** | billige Zähler, keine D1-Writes |
| Frontend | Vite + **Svelte** oder React, ausgeliefert über Workers Static Assets | |
| Auth Dashboard | **Cloudflare Access** (oder eigener Login) | |
| Lokal testen | `wrangler dev` + **Mailpit** (`prj-miscs/smtp-test-server/`) | |
| CI | GitHub Actions: `tsc --noEmit`, ESLint, `wrangler deploy --dry-run` | laut Spezifikation |

### Monorepo-Ergänzung

```
apps/
  backend/          # Hono-Worker: /f/:id (Ingest), /api/* (Admin), Queue-Consumer
  frontend/         # Dashboard
packages/
  channels/         # Ein Adapter pro Kanal + gemeinsame Escaping-/Render-Helfer
  shared/           # Typen, Zod-Schemas, Krypto-Helfer
  embed/            # embed.js und Widget (winzig, ohne Abhängigkeiten)
```

---

## 9. Roadmap (Vorschlag)

### `v0.2.0` – MVP „Es kommt an"
- [ ] Monorepo-Gerüst (pnpm workspaces, TS, ESLint, Wrangler)
- [ ] `POST /f/:formId` mit HTML-Redirect- und JSON-Antwort
- [ ] Prüfungen: Größe, Origin, Honeypot, Rate Limit, Turnstile
- [ ] Adapter: **E-Mail, Telegram, Slack, Teams, Discord, Webhook**
- [ ] Form-Config in KV, Kanäle verschlüsselt in D1
- [ ] Zustellung per `waitUntil`, ohne Queue
- [ ] Einrichtung zunächst per CLI/SQL-Seed, noch ohne Dashboard

### `v0.3.0` – Zuverlässig & bedienbar
- [ ] Queues mit Retries, Dead-Letter-Queue, Fallback-Kanal
- [ ] Admin-Dashboard (Forms, Kanäle, Test-Senden, Embed-Generator)
- [ ] Bestätigung der Ziele (Mail-Link, Telegram-Deep-Link)
- [ ] `embed.js` (AJAX, Zeitprüfung, Statusmeldungen)
- [ ] Statistiken über Analytics Engine

### `v0.4.0` – Komfort
- [ ] Routing-Regeln und Vorlagen pro Kanal
- [ ] Autoresponder (abgesichert)
- [ ] Datei-Uploads über R2 (signierte Links, Auto-Löschung nach X Tagen)
- [ ] Kontakt-Widget (schwebender Button)
- [ ] REST-API mit API-Keys

### Später / Ideen-Pool
- E2E-Verschlüsselung (OpenPGP/age) im Browser
- KI-Spam-Score und automatische Zusammenfassung/Kategorisierung (Workers AI)
- Weitere Kanäle: ntfy, Pushover, Matrix, Mattermost, Google Sheets, Notion, SMS, Signal
- Optionaler Posteingang im Dashboard (verschlüsselt, Opt-in, mit Aufbewahrungsfrist); bewusster Bruch mit No-Storage, daher nur pro Form einschaltbar
- Mehrsprachige Fehlermeldungen und Vorlagen (de/en)
- Mandantenfähigkeit (Teams/Organisationen), Kontingente pro Plan, ggf. Billing
- White-Label (eigene Domain pro Kunde, z. B. `forms.kunde.de`)
- WordPress-Plugin bzw. React/Vue-Komponenten als npm-Paket
- Double-Opt-in-Flows für Newsletter-Formulare

---

## 10. Offene Fragen (zu klären, bevor wir bauen)

1. **Nur für dich bzw. deine Kunden oder öffentlicher SaaS mit Registrierung?** Das entscheidet, wie viel Missbrauchsschutz und Billing wir brauchen.
2. **E-Mail-Versand:** Welchen Provider nehmen wir? Für „nur an mich selbst" reicht Cloudflare Email Routing; für Mails an beliebige verifizierte Adressen und Autoresponder brauchen wir einen Provider wie Resend, Postmark, SES oder Brevo.
3. **Domain:** Unter welcher Domain läuft der Dienst (`forms.<deine-domain>`)? Für SPF/DKIM nötig.
4. **Bleibt No-Storage strikt** oder soll es einen optionalen Posteingang geben?
5. **Dashboard-Login:** Cloudflare Access (schnell) oder eigener Login (flexibler, mehr Aufwand)?
6. **Frontend-Framework:** Svelte oder React?
