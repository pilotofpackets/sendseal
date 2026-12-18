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
| **E-Mail** | Phase 1: Cloudflare Email Routing `send_email` (nur an verifizierte Adressen, passt für „an mich selbst"). Später: **eigener Mailserver** (siehe 4.3) | Ziel-Adresse eintragen und per Klick bestätigen | `From` = eigene Domain (SPF/DKIM/DMARC!), Absender nur als `Reply-To`; Header-Injection | **MVP** |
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

### 4.3 E-Mail-Versand: austauschbare „Transports"

**Entscheidung:** Phase 1 nutzt Cloudflare Email Routing. Später kommt **ggf. ein eigener Mailserver**. Damit der Wechsel nur eine Konfigurationsänderung ist, bekommt der E-Mail-Adapter austauschbare Transports:

| Transport | Wann | Technik |
|---|---|---|
| `cloudflare` | Phase 1 (nur an eigene, verifizierte Adressen) | `send_email`-Binding im Worker |
| `smtp` | eigener Mailserver | SMTP-Submission auf **Port 587 (STARTTLS) oder 465** mit Login, über `connect()` aus `cloudflare:sockets` |
| `http` | eigener Mailserver mit API, oder doch ein Provider | HTTP-API (z. B. Postal, Stalwart, Resend) |

```ts
interface MailTransport {
  send(mail: { to: string; replyTo?: string; subject: string; text: string; html?: string }): Promise<DeliveryResult>;
}
```

**Wichtig beim eigenen Mailserver:**
- ⚠️ **Cloudflare blockiert ausgehenden Port 25 aus Workers.** Der Worker liefert also nicht selbst aus, sondern gibt die Mail per 587/465 bzw. HTTP an den Mailserver ab, und der stellt zu.
- Der Mailserver braucht eine eigene Maschine (VPS). Das ist die einzige Ausnahme vom „kein Server"-Prinzip der Spezifikation.
- **Zustellbarkeit** ist der schwierige Teil: saubere IP mit gutem Ruf, Reverse-DNS (PTR), SPF, DKIM, DMARC, ggf. MTA-STS. Viele VPS-Anbieter sperren Port 25 standardmäßig, und Privat-IPs landen fast immer im Spam.
- Passende Open-Source-Mailserver:
  - **Postal**: für automatisch erzeugte Mails gebaut (Transaktionsmails), mit HTTP-API und Zustell-Logs
  - **Stalwart**: modern, in Rust geschrieben, alles in einem, mit SMTP und JMAP
  - **mailcow** / **docker-mailserver**: klassische Komplettpakete
- Für den Notfall kann ein externer Provider als **Fallback-Transport** eingetragen bleiben.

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
- **E2E-Modus („Zero-Knowledge")** pro Form einschaltbar, Details in [Abschnitt 6](#6-ende-zu-ende-verschlüsselung-e2e).
- Textbaustein für die **Datenschutzerklärung** der einbindenden Webseite im Dashboard bereitstellen.

---

## 6. Ende-zu-Ende-Verschlüsselung (E2E)

**Idee:** Die Nachricht wird **schon im Browser des Besuchers** verschlüsselt, und zwar mit dem **öffentlichen Schlüssel** des Form-Besitzers. Der Worker, die Queue, der Mail-Provider und Telegram/Slack sehen nur Chiffretext. Entschlüsseln kann nur, wer den **privaten Schlüssel** hat, und der verlässt nie das Gerät des Empfängers.

Das ist ein echtes Alleinstellungsmerkmal: Formspree, FormSubmit und Web3Forms können das alle nicht.

### 6.1 Ablauf

```mermaid
sequenceDiagram
    participant B as Browser (Besucher)
    participant W as Worker
    participant K as Kanal (Mail / Telegram / ...)
    participant E as Empfänger (Gerät mit privatem Schlüssel)

    Note over B: embed.js kennt den öffentlichen Schlüssel<br/>(im HTML fest hinterlegt + Fingerprint)
    B->>B: Felder verschlüsseln
    B->>W: POST {honeypot, turnstile, envelope: {v, alg, kid, ct}}
    W->>W: Turnstile, Rate Limit, Größe prüfen<br/>(Inhalt NICHT lesbar)
    W->>K: Chiffretext bzw. Hinweis mit Link
    K->>E: verschlüsselte Nachricht
    E->>E: lokal entschlüsseln
```

### 6.2 Zwei Varianten (ergänzen sich)

| | **A) PGP-Modus** | **B) Web-Modus (Entschlüsseln im Dashboard)** |
|---|---|---|
| Verfahren | OpenPGP (`openpgp.js`) | HPKE (RFC 9180): X25519 + HKDF + AES-256-GCM, z. B. `hpke-js` oder WebCrypto |
| Schlüssel | eigener PGP-Schlüssel (vorhanden oder neu) | wird im Dashboard **im Browser** erzeugt, privater Schlüssel bleibt lokal (passwortgeschütztes Backup zum Download) |
| Entschlüsseln mit | Thunderbird (eingebaut), Proton Mail, GnuPG, Mailvelope, OpenKeychain (Android), Gpg4win | eigener Entschlüsselungsseite im Dashboard (läuft komplett im Browser) |
| E-Mail | kommt als PGP-verschlüsselte Mail an | Mail mit Hinweis und Link „Nachricht öffnen" |
| Telegram / Slack / Teams / Discord | Hinweis „Neue verschlüsselte Nachricht", optional `.asc`-Datei (Telegram `sendDocument`) | Hinweis mit Link „Nachricht öffnen" |
| Größe `embed.js` | groß (openpgp.js), wird **nur bei E2E-Forms nachgeladen** | sehr klein |
| Für wen | Technik-affine Nutzer, Mail-Fokus | alle, auch Kunden ohne PGP-Kenntnisse |

**Empfehlung:** **Zuerst A (PGP → E-Mail)**, weil es ohne eigene Entschlüsselungsseite auskommt und mit vorhandenen Programmen funktioniert. Dann **B** für Chat-Kanäle und für Kunden.

**Wo liegt der Chiffretext bei Variante B?** Damit der Link „Nachricht öffnen" etwas anzeigen kann, gibt es zwei Möglichkeiten:
1. **Im Link selbst** (`https://forms.example.com/open#<chiffretext>`). Der Teil nach `#` wird nie an den Server geschickt, es bleibt also bei „keine Speicherung". Das geht nur bei kurzen Nachrichten (Längenlimits der Chat-Dienste).
2. **Kurzzeitig in R2** mit automatischer Löschung (z. B. nach 7 Tagen, per Lifecycle-Regel) oder sofort nach dem Löschen im Dashboard. Das ist eine bewusste Ausnahme vom No-Storage-Prinzip, aber gespeichert wird **nur Chiffretext**, den der Server nicht lesen kann.

→ Vorschlag: automatisch 1, wenn die Nachricht klein genug ist, sonst 2.

### 6.3 Verschlüsselungs-Umschlag (Envelope)

```json
{
  "v": 1,
  "alg": "pgp" ,
  "kid": "A1B2C3D4E5F6",
  "ct": "-----BEGIN PGP MESSAGE----- ...",
  "plain": { "kategorie": "vertrieb" }
}
```

- `alg`: `pgp` oder `hpke-x25519-aes256gcm`
- `kid`: Schlüssel-ID. Damit klappt der **Schlüsselwechsel**: Alte Schlüssel bleiben zum Entschlüsseln gültig, neue Nachrichten nutzen den neuen.
- `plain`: **optional** unverschlüsselte Felder, nur wenn im Dashboard ausdrücklich erlaubt (z. B. für Routing-Regeln oder `Reply-To`). Standard: leer.
- Datei-Anhänge (später) werden ebenfalls im Browser verschlüsselt.

### 6.4 Wovor E2E schützt, und wovor nicht (ehrlich)

**Schützt vor:** Mitlesen durch Cloudflare, den Mail-Provider und Telegram/Slack/Microsoft, Datenlecks aus Logs/Queue/Datenbank, neugierigen Admins des Dienstes und falsch konfigurierten Kanälen.

**Schützt NICHT vor:**
- **Manipuliertem JavaScript.** Wer `embed.js` ausliefert, könnte theoretisch eine Version unterschieben, die den Klartext abgreift. Gegenmaßnahmen:
  - `embed.js` versioniert und mit **Subresource Integrity** (`integrity="sha384-…"`) einbinden oder gleich **auf der eigenen Webseite hosten**
  - öffentlichen Schlüssel und **Fingerprint im HTML festlegen** (`data-pubkey`, `data-fingerprint`), damit der Server ihn nicht austauschen kann
- einer kompromittierten Webseite, auf der das Formular eingebunden ist
- **Metadaten**: Zeitpunkt, Form-ID, Größe und IP (nur für das Rate Limit) bleiben sichtbar.

### 6.5 Was sich durch E2E ändert

| Thema | Auswirkung | Lösung |
|---|---|---|
| **Spam-Schutz** | Inhaltsfilter (Links, Wortlisten, KI) gehen nicht | Turnstile bei E2E-Forms **Pflicht**, dazu Honeypot (außerhalb der Verschlüsselung), Rate Limit und Größenlimit |
| **Ohne JavaScript** | reines HTML kann nicht verschlüsseln | E2E-Forms **lehnen unverschlüsselte Einsendungen ab**; `<noscript>`-Hinweis |
| **Routing-Regeln** | Server sieht die Felder nicht | Regeln nur auf freigegebene `plain`-Felder |
| **Reply-To** | Absender-Mail ist verschlüsselt | Antworten nach dem Entschlüsseln, oder E-Mail-Feld bewusst als `plain` freigeben |
| **Autoresponder** | Server kennt die Adresse nicht | nur mit freigegebenem `plain`-E-Mail-Feld |
| **Schlüssel verloren** | Nachrichten sind **unwiderruflich** unlesbar | deutliche Warnung, Backup-Pflicht beim Einrichten, mehrere Schlüssel pro Form möglich (z. B. Laptop + Handy) |

---

## 7. Datenmodell (Erweiterung der bestehenden Spezifikation)

```sql
-- Ergänzt prj-miscs/database/schema.sql

-- Formulare: erweitert um Spam- und Origin-Einstellungen
ALTER TABLE forms ADD COLUMN name TEXT NOT NULL DEFAULT 'Unbenannt';
ALTER TABLE forms ADD COLUMN allowed_origins TEXT;          -- JSON-Array, z. B. ["https://meine-seite.de"]
ALTER TABLE forms ADD COLUMN turnstile_required INTEGER DEFAULT 0;
ALTER TABLE forms ADD COLUMN field_schema TEXT;             -- optionales JSON-Schema für Validierung
ALTER TABLE forms ADD COLUMN e2e_mode TEXT DEFAULT 'off';   -- off | pgp | hpke
ALTER TABLE forms ADD COLUMN e2e_plain_fields TEXT;         -- JSON-Array erlaubter Klartext-Felder, Standard: keine
-- target_email wandert langfristig in channels (type = 'email')

-- Öffentliche Schlüssel für E2E (mehrere pro Form, für Rotation und mehrere Geräte)
CREATE TABLE form_keys (
    id TEXT PRIMARY KEY,                    -- = kid im Envelope
    form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    alg TEXT NOT NULL,                      -- pgp | hpke-x25519-aes256gcm
    public_key TEXT NOT NULL,               -- nur der ÖFFENTLICHE Schlüssel, nie der private
    fingerprint TEXT NOT NULL,
    label TEXT,                             -- z. B. "Laptop", "Handy"
    active INTEGER DEFAULT 1,               -- 0 = nur noch zum Entschlüsseln alter Nachrichten
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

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

## 8. Admin-Dashboard: Funktionen

- **Formulare:** anlegen, aktivieren/deaktivieren, Origins, Turnstile, Redirect-URL
- **Embed-Code-Generator:** HTML / fetch / `embed.js` / Widget zum Kopieren
- **Kanäle verbinden:** Assistent je Kanal (Telegram per Deep-Link, Slack/Teams/Discord per URL, Mail mit Bestätigung)
- **„Test senden"-Button** pro Kanal und pro Form
- **E2E-Schlüssel:** PGP-Schlüssel hochladen oder Schlüsselpaar im Browser erzeugen, Backup-Download (passwortgeschützt), Fingerprint anzeigen, Schlüssel rotieren
- **Entschlüsselungsseite** (Variante B): öffnet Nachrichten lokal im Browser, der Server sieht den Klartext nie
- **Routing-Editor:** Regeln per Klick („wenn Feld X = Y → Kanal Z")
- **Statistiken:** Eingänge, Spam-Quote, Zustellfehler, Graph über Zeit
- **Dead-Letter-Ansicht:** fehlgeschlagene Zustellungen (nur Metadaten) mit „Erneut versuchen"
- **Benutzerverwaltung** (Admin) gemäß RBAC aus der Spezifikation
- **Versionsnummer im Footer** (laut Spezifikation Pflicht)

---

## 9. Tech-Stack (Vorschlag)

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
| E2E-Krypto | **openpgp.js** (PGP-Modus), **HPKE** über `hpke-js` bzw. WebCrypto (Web-Modus) | Standardverfahren statt Eigenbau |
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
  crypto/           # E2E: Envelope-Format, PGP- und HPKE-Verschlüsselung (Browser + Dashboard)
```

---

## 10. Betriebsmodell: erst für mich, später für Kunden

**Entscheidung:** Der Dienst läuft zunächst **nur für dich selbst** (Phase 1). Später sollen **Kunden** dazukommen (Phase 2).

**Phase 1 – nur für mich**
- Keine öffentliche Registrierung. Du bist der einzige Admin, dein Account wird per Seed bzw. CLI angelegt.
- Dashboard-Login über **Cloudflare Access**, damit gibt es praktisch keinen eigenen Auth-Code.
- **E-Mail an dich selbst** über Cloudflare Email Routing (`send_email`). Ein bezahlter Mail-Provider ist noch nicht nötig.
- Missbrauchsschutz reicht in schlanker Form: Turnstile, Rate Limit, Origin-Allowlist. Kein Autoresponder.

**Trotzdem von Anfang an „kundenfähig" bauen**, damit Phase 2 kein Umbau wird:
- Alle Tabellen hängen schon an `user_id`, und jede Abfrage filtert danach.
- Die RBAC aus der Spezifikation (Admin/User) wird gleich mit umgesetzt.
- Ziele werden auch in Phase 1 bestätigt (kostet wenig und ist später Pflicht).
- Limits pro Form und pro User sind konfigurierbar statt fest im Code.

**Phase 2 – Kunden**
- Kunden-Accounts (zunächst von dir angelegt, später ggf. Selbst-Registrierung)
- Eigener Login (Passkeys oder E-Mail-Link) statt bzw. zusätzlich zu Cloudflare Access
- **Eigener Mailserver** (oder Provider als Fallback) für beliebige verifizierte Adressen und Autoresponder, siehe 4.3
- Kontingente pro Kunde, Statistiken pro Kunde, ggf. Billing
- E2E-Web-Modus (Variante B), weil Kunden meist kein PGP nutzen
- Rechtliches: AV-Vertrag (Auftragsverarbeitung) mit den Kunden, Impressum, Datenschutzerklärung

---

## 11. Roadmap (Vorschlag)

### `v0.2.0` – MVP „Es kommt an" (Phase 1, nur für mich)
- [ ] Monorepo-Gerüst (pnpm workspaces, TS, ESLint, Wrangler)
- [ ] `POST /f/:formId` mit HTML-Redirect- und JSON-Antwort
- [ ] Prüfungen: Größe, Origin, Honeypot, Rate Limit, Turnstile
- [ ] Adapter: **E-Mail (Cloudflare Email Routing), Telegram, Slack, Teams, Discord, Webhook**
- [ ] Form-Config in KV, Kanäle verschlüsselt in D1
- [ ] Zustellung per `waitUntil`, ohne Queue
- [ ] Minimales `embed.js` (AJAX, Statusmeldungen)
- [ ] **E2E Stufe 1: PGP-Modus → verschlüsselte E-Mail**, Chat-Kanäle bekommen einen Hinweis
- [ ] Einrichtung zunächst per CLI/SQL-Seed, noch ohne Dashboard

### `v0.3.0` – Zuverlässig & bedienbar
- [ ] Queues mit Retries, Dead-Letter-Queue, Fallback-Kanal
- [ ] Admin-Dashboard hinter Cloudflare Access (Forms, Kanäle, Test-Senden, Embed-Generator, PGP-Schlüssel hinterlegen)
- [ ] Bestätigung der Ziele (Mail-Link, Telegram-Deep-Link)
- [ ] `embed.js` ausbauen (Zeitprüfung, SRI-Hashes, versionierte Builds)
- [ ] **E2E Stufe 2: Web-Modus (HPKE)** mit Schlüsselerzeugung und Entschlüsselungsseite im Dashboard, Links in Telegram/Slack/Teams/Discord
- [ ] Statistiken über Analytics Engine

### `v0.4.0` – Komfort
- [ ] Routing-Regeln und Vorlagen pro Kanal
- [ ] Autoresponder (abgesichert)
- [ ] Datei-Uploads über R2 (signierte Links, Auto-Löschung nach X Tagen), bei E2E im Browser verschlüsselt
- [ ] Kontakt-Widget (schwebender Button)
- [ ] REST-API mit API-Keys

### `v1.x` – Kunden (Phase 2)
- [ ] Kunden-Accounts und eigener Login (Passkeys / E-Mail-Link)
- [ ] Eigener Mailserver (SMTP- bzw. HTTP-Transport) für beliebige verifizierte Adressen
- [ ] Kontingente, Statistiken und ggf. Billing pro Kunde
- [ ] Rechtliches (AV-Vertrag, Datenschutz-Textbausteine)

### Später / Ideen-Pool
- KI-Spam-Score und automatische Zusammenfassung/Kategorisierung (Workers AI)
- Weitere Kanäle: ntfy, Pushover, Matrix, Mattermost, Google Sheets, Notion, SMS, Signal
- Optionaler Posteingang im Dashboard (verschlüsselt, Opt-in, mit Aufbewahrungsfrist); bewusster Bruch mit No-Storage, daher nur pro Form einschaltbar
- Mehrsprachige Fehlermeldungen und Vorlagen (de/en)
- Mandantenfähigkeit (Teams/Organisationen), Kontingente pro Plan, ggf. Billing
- White-Label (eigene Domain pro Kunde, z. B. `forms.kunde.de`)
- WordPress-Plugin bzw. React/Vue-Komponenten als npm-Paket
- Double-Opt-in-Flows für Newsletter-Formulare

---

## 12. Entscheidungen & offene Fragen

### Entschieden
- ✅ **E2E-Verschlüsselung** ist fester Bestandteil (PGP in v0.2, Web-Modus in v0.3).
- ✅ **Erst nur für mich, später für Kunden** (siehe Abschnitt 10).
- ✅ **E-Mail:** Phase 1 über Cloudflare Email Routing, später ggf. **eigener Mailserver** (siehe 4.3).
- ✅ **Cloudflare + No-Storage** aus der vorhandenen Spezifikation bleiben, das Konzept passt insgesamt.

### Offen
1. **Projektname**, danach die **Domain** dazu. Die Domain sollte bei Cloudflare liegen (für Email Routing, SPF/DKIM).
   Vorschläge mit Domain-Status (Registry-Abfrage am 18.12.2026, .eu war nicht erreichbar):

   | Name | Idee | .de | .com | .dev | .io |
   |---|---|---|---|---|---|
   | **Tresorpost** | „Post aus dem Tresor", passt zu E2E | frei | frei | frei | frei |
   | **Siegelpost** | versiegelte Post | vergeben | frei | frei | frei |
   | **Formsiegel** | versiegeltes Formular | vergeben | frei | frei | frei |
   | **SendSeal** | englisch, international | frei | vergeben | frei | ? |
   | **Sealpost** | englisch | frei | vergeben | vergeben | vergeben |
   | Formbote, Formkurier, Postfuchs, Kuvert, Formfunk | | vergeben | vergeben | (teils frei) | |

   „Frei" heißt nur „aktuell nicht registriert". Vor der Entscheidung noch **Markenrecht prüfen** (DPMA / EUIPO).
2. **Hast du schon einen PGP-Schlüssel** bzw. nutzt du Thunderbird/Proton? Davon hängt ab, ob der PGP-Modus für dich direkt passt.
3. **Optionaler Posteingang** im Dashboard ja/nein? (Mit E2E wäre er unkritischer, weil dort nur Chiffretext läge.)
4. **Frontend-Framework:** Svelte oder React?
