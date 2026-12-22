# SendSeal einrichten

Diese Anleitung bringt eine eigene SendSeal-Installation auf Cloudflare zum Laufen und beschreibt jeden Teil im Detail. Den kürzeren roten Faden für Kunden gibt es unter [Installation](installation.md). Am Beispiel von `sendseal.de` mit dem Formular-Endpunkt `f.sendseal.de`.

> Alles läuft im Cloudflare-Free-Tier. Es gibt keinen eigenen Server.

## 0. Voraussetzungen

- Cloudflare-Konto, die Domain (hier `sendseal.de`) liegt bei Cloudflare
- Node.js 22+ und pnpm (die passende Version steht in `package.json` und wird automatisch benutzt)
- Repository geklont, im Hauptordner:

```bash
pnpm install
```

```bash
pnpm --filter @sendseal/backend exec wrangler login
```

## 1. Installieren mit `pnpm cli setup`

Ein Befehl richtet alles im eigenen Cloudflare-Konto ein. Er lässt sich gefahrlos wiederholen:

```bash
pnpm cli setup
```

Ohne Flags fragt er nach Absender-Adresse, erstem Admin und eigener Domain. Dasselbe ohne Rückfragen:

```bash
pnpm cli setup --yes --mail-from formular@sendseal.de --admin du@sendseal.de --domain f.sendseal.de
```

Was passiert:

1. Prüft die Wrangler-Anmeldung.
2. Schreibt die Angaben in `apps/backend/wrangler.toml`: `MAIL_FROM`, `BOOTSTRAP_ADMIN_EMAIL`, die eigene Domain (`routes` und `PUBLIC_BASE_URL`), mit `--access-team`/`--access-aud` Cloudflare Access (Abschnitt 11), mit `--files` den R2-Block (Abschnitt 12).
3. Erzeugt `SECRETS_KEY`, aber nur, wenn der Worker noch keinen hat. Ein neuer Schlüssel würde alle gespeicherten Kanal-Ziele unlesbar machen. Der Schlüssel wird **einmal** angezeigt. Im Passwort-Manager sichern und für das CLI setzen (Abschnitt 2).
4. Ruft `pnpm --filter @sendseal/backend run deploy` auf. Das legt D1, KV und Queues automatisch an (Wrangler-Provisioning, die IDs stehen danach im Cloudflare-Konto, nicht in `wrangler.toml`), lädt den Worker samt Secret hoch und spielt die Datenbank-Migrationen ein.

`--dry-run` zeigt nur, was geändert würde. `--no-deploy` schreibt nur die Einstellungen. Die geänderte `wrangler.toml` im eigenen Fork einchecken: sie enthält keine Geheimnisse.

Danach fehlen nur noch die Schritte, die Cloudflare nicht per API erlaubt: Email Sending (Abschnitt 3) und Cloudflare Access (Abschnitt 11). Der Befehl zählt sie am Ende auf.

### Von Hand

Wer lieber jeden Schritt selbst macht: Datenbank und Cache müssen **nicht** von Hand angelegt werden, der erste Deploy erledigt das (Abschnitt 5). Wer vorhandene Ressourcen nutzen will, trägt `database_id` bzw. `id` unter `kv_namespaces` in `wrangler.toml` ein, z. B. nach:

```bash
pnpm --filter @sendseal/backend exec wrangler d1 create sendseal
```

Legt der Deploy die Queues nicht an, gibt es sie im Konto evtl. nicht. Dann von Hand anlegen:

```bash
pnpm --filter @sendseal/backend exec wrangler queues create sendseal-delivery
```

```bash
pnpm --filter @sendseal/backend exec wrangler queues create sendseal-delivery-dlq
```

> Stehen Queues im Konto nicht zur Verfügung, die drei `queues`-Blöcke in `wrangler.toml` auskommentieren. Dann wird direkt zugestellt (ein schneller Wiederholungsversuch, danach Ersatzkanal).

## 2. Secrets setzen

`pnpm cli setup` erledigt `SECRETS_KEY` selbst. Von Hand: einen Schlüssel für die Verschlüsselung der Kanal-Zugangsdaten erzeugen:

```bash
pnpm --silent cli secrets-key
```

Diesen Wert als Worker-Secret hinterlegen (die Eingabe wird abgefragt):

```bash
pnpm --filter @sendseal/backend exec wrangler secret put SECRETS_KEY
```

Für das CLI denselben Wert in der Shell setzen (nicht in Dateien speichern, die eingecheckt werden):

```bash
export SENDSEAL_SECRETS_KEY='<derselbe Wert>'
```

## 3. E-Mail über den Cloudflare Email Service

1. Cloudflare-Dashboard → **Compute** → **Email Service** → **Email Sending** → **Onboard Domain**: `sendseal.de` oder eine Subdomain wählen. Cloudflare setzt MX, SPF und DKIM nur unter `cf-bounce.<Domain>` und einen DMARC-Eintrag, falls noch keiner da ist.
2. Domain öffnen → **Settings** → **Enable email preview** ausschalten. Sonst speichert Cloudflare verschickte Mails rund sieben Tage.
3. *Email Routing* → **Destination Addresses**: die Adresse eintragen, an die Formulare gehen sollen, und den Bestätigungslink in der Mail klicken. Email Routing selbst muss dafür nicht aktiv sein.
4. In `wrangler.toml` steht `MAIL_FROM = "formular@sendseal.de"` (setzt `pnpm cli setup --mail-from`). Die Absender-Adresse muss auf der Domain aus Schritt 1 liegen.

> ⚠️ Verschickt über die Hauptdomain auch ein anderer Anbieter (Microsoft 365, Google …), eine **Subdomain** nehmen (z. B. `forms.kunde.de`): Der neue DMARC-Eintrag (`p=reject`) träfe sonst auch dessen Mails. **Email Routing** (Empfang) dort nicht einschalten, es braucht die MX-Einträge der Hauptdomain.
>
> Bestehende Installationen mit Email Routing verschicken weiter wie bisher. Cloudflare empfiehlt aber den Umstieg auf Email Sending.

## 4. Turnstile (empfohlen, bei E2E Pflicht)

1. Cloudflare-Dashboard → **Turnstile** → **Add widget**, Domain(s) der Webseite eintragen
2. Den **Secret Key** hinterlegen:

```bash
pnpm --filter @sendseal/backend exec wrangler secret put TURNSTILE_SECRET
```

3. Den **Site Key** auf der Webseite im Formular verwenden (siehe Abschnitt 8). Für fertige Formulare und die Formularseite zusätzlich als öffentliche Variable hinterlegen, dann muss er in keinem Code-Schnipsel stehen:

```toml
# apps/backend/wrangler.toml → [vars]
TURNSTILE_SITE_KEY = "0x4AAAA…"
```

   Die Domain der Formularseite (z. B. `f.sendseal.de`) muss dann ebenfalls im Turnstile-Widget eingetragen sein.

## 5. Deployen, eigene Domain, Updates

```bash
pnpm --filter @sendseal/backend run deploy
```

Das Skript (`apps/backend/scripts/deploy.mjs`) baut die statischen Dateien und hält die Reihenfolge ein:

- **Erstinstallation** (D1 gibt es noch nicht): erst deployen (legt D1, KV und Queues an), dann Migrationen.
- **Update**: erst Migrationen, dann der neue Code. Migrationen sind rein additiv (neue Tabellen und Spalten), der noch laufende alte Code stört sich nicht daran.

Ein Update ist damit:

```bash
git pull && pnpm install && pnpm --filter @sendseal/backend run deploy
```

Wurde doch einmal nur `wrangler deploy` ausgeführt, zeigt das Dashboard Admins oben einen Hinweis „Datenbank-Update fehlt" mit dem Befehl zum Nachholen. Offene Migrationen zeigt auch:

```bash
pnpm --silent cli status --remote
```

Vor größeren Updates lohnt sich eine Sicherung der Datenbank (zusätzlich kann D1 per Time Travel auf einen früheren Stand zurück, im Free-Plan 7 Tage):

```bash
pnpm --filter @sendseal/backend exec wrangler d1 export DB --remote --output sendseal-backup.sql
```

Die Sicherung enthält nur Konfiguration (Formulare, verschlüsselte Kanal-Ziele, öffentliche Schlüssel), keine Nachrichten.

Eigene Domain: `pnpm cli setup --domain f.sendseal.de` (oder in `wrangler.toml` die Zeile `routes = [{ pattern = "f.sendseal.de", custom_domain = true }]` ganz oben einkommentieren und `PUBLIC_BASE_URL` setzen), dann erneut deployen. Test:

```bash
curl https://f.sendseal.de/health
```

### Ohne Rechner: Deploy-Button und Workers Builds

Für Installationen ohne eigenen Rechner gibt es den Button in der README. Die Schritt-für-Schritt-Anleitung steht in der [Installation](installation.md). So funktioniert es:

- Der Button kopiert den Ordner [`deploy/`](../deploy) als neues Repository in das GitHub-Konto des Kunden und verbindet es mit **Workers Builds**. Das Repository enthält nur die Einstellungen (`wrangler.jsonc`) und ein kleines Startskript (`sendseal.mjs`), keinen Code.
- Bei jedem Build lädt `sendseal.mjs` die neueste SendSeal-Version aus diesem Repository: das Archiv des Tags `v<Version>`, oder den Hauptzweig, falls der Tag noch fehlt. Dann übergibt es an `apps/backend/scripts/cloud-deploy.mjs`. Das Skript installiert die Abhängigkeiten, baut die Assets und erzeugt `wrangler.cloud.toml` aus `apps/backend/wrangler.toml` und den Einstellungen des Kunden (`scripts/cloud-config.mjs`). Danach deployt es wie `pnpm run deploy`, Migrationen eingeschlossen.
- So bekommt eine Installation mit jedem Update auch neue Bindings und Datenbank-Änderungen, ohne dass sich im Repository des Kunden etwas ändert.
- **Einstellungen** (Absender, Admin, Access, Domain) stehen in `wrangler.jsonc` im Repository des Kunden. Leere Werte gelten als nicht gesetzt. Wegen `keep_vars = true` bleiben Variablen aus dem Cloudflare-Dashboard bei Deploys erhalten.
- **Secrets** (`SECRETS_KEY`, Impressum) fragt die Einrichtung über `deploy/.dev.vars.example` ab. Weitere Secrets kommen später ins Dashboard. Der `SECRETS_KEY` darf hier ein zufälliges Passwort mit mindestens 32 Zeichen sein, z. B. aus dem Passwort-Manager. Der Schlüssel wird daraus abgeleitet.
- **Ressourcen:** D1, KV und Queues legt der erste Build an. Die Namen folgen dem Worker-Namen (`sendseal`, `sendseal-delivery` …). Spätere Builds übernehmen die vorhandenen Ressourcen.
- **Eigene Domain:** im Dashboard beim Worker unter *Einstellungen → Domains & Routen* hinzufügen. Ohne `routes` in `wrangler.jsonc` lässt der Deploy sie unverändert.
- Optionale Build-Variablen (*Einstellungen → Build*): `SENDSEAL_REPO` (eigener, geprüfter Fork) und `SENDSEAL_VERSION` (feste Version).
- **Voraussetzung:** Das Repository, aus dem installiert wird, muss **öffentlich** sein. `pilotofpackets/sendseal` ist es; ein eigener Fork muss es auch sein.

### Impressum

Unter `/impressum` (Deutsch) und `/imprint` (Englisch, mit Hinweis auf die maßgebliche deutsche Fassung) zeigt der Worker ein Impressum. Die Formularseite `/f/<id>` verlinkt es in der Fußzeile.

Die Angaben gehören **jeder Installation selbst** und stehen deshalb nicht im Repository, sondern als Worker-Secrets im eigenen Cloudflare-Konto. `pnpm cli setup` fragt sie ab (Name oder Firma, Anschrift und E-Mail sind Pflicht). Ändern geht jederzeit, auch ohne neuen Deploy:

```bash
pnpm cli imprint
```

Ohne Terminal, z. B. in einem Skript:

```bash
pnpm cli imprint --imprint-name "Firma GmbH" --imprint-address "Musterweg 1|12345 Musterstadt" --imprint-email kontakt@example.de
```

Optional: `--imprint-country` (Standard `DE`), `--imprint-email-en`, `--imprint-phone`, `--imprint-fax`. Ein Feld, das jetzt leer bleibt, wird auch online entfernt.

**Der Deploy bricht ohne Impressum ab.** Wer bewusst keins braucht (z. B. weil nur das eigene Formular auf der eigenen Webseite läuft, die ein Impressum hat, und SendSeal keine eigenen Seiten zeigt), schaltet es ab. Dann gibt es keine Impressumsseite:

```bash
pnpm cli imprint --off
```

Das trägt `IMPRINT = "off"` in `wrangler.toml` ein. Beim Setup geht dasselbe mit `--no-imprint`.

Die Datenschutzerklärung verlinken `PRIVACY_URL` und `PRIVACY_URL_EN` in `wrangler.toml` (optional, `https://…`). Für die lokale Entwicklung stehen die Impressums-Felder in `.dev.vars` (Vorlage: `.dev.vars.example`).

## 6. Formular und Kanäle einrichten (CLI)

> 💡 **Bequemer im Dashboard:** Ist Cloudflare Access eingerichtet ([Abschnitt 11](#11-dashboard-und-admin-api-cloudflare-access)), geht alles aus diesem und dem nächsten Abschnitt auch unter `https://f.sendseal.de/admin/`: Formulare, Kanäle samt Test-Senden, Ersatzkanäle, PGP-Schlüssel, E2E und Benutzer. Das CLI bleibt für die Ersteinrichtung und zum Skripten.

Alle Befehle ohne `--remote` arbeiten mit der lokalen Datenbank (`wrangler dev`), mit `--remote` mit der echten D1.

```bash
pnpm --silent cli user:add --email du@sendseal.de --admin --remote
```

```bash
pnpm --silent cli form:add --user du@sendseal.de --name "Kontakt" --origins https://meine-seite.de --turnstile --remote
```

```bash
pnpm --silent cli channel:add --user du@sendseal.de --type email --label "Postfach" --config '{"to":"du@sendseal.de"}' --remote
```

```bash
pnpm --silent cli route:add --form <FORM_ID> --channel <KANAL_ID> --remote
```

```bash
pnpm --silent cli snippet --form <FORM_ID>
```

Übersicht und alle Befehle:

```bash
pnpm --silent cli list --remote
```

```bash
pnpm --silent cli help
```

### Kanäle im Detail

| Kanal | Was du brauchst | `--config` |
|---|---|---|
| E-Mail | in Cloudflare bestätigte Destination Address, für jede Adresse | `{"to":"du@sendseal.de"}` oder `{"to":["du@sendseal.de","team@sendseal.de"],"cc":["chef@sendseal.de"]}` |
| Telegram | Bot bei **@BotFather** anlegen und Token speichern (`wrangler secret put TELEGRAM_BOT_TOKEN`). **Am einfachsten im Dashboard:** Neuer Kanal → Telegram → *Per Link verbinden* (siehe unten). Ohne Dashboard: dem Bot schreiben, dann Chat-ID mit `TELEGRAM_BOT_TOKEN=… pnpm --silent cli telegram:chat-id` holen | `{"chatId":"123456789"}` |
| Slack | Slack-App → **Incoming Webhooks** → Webhook für einen Kanal | `{"webhookUrl":"https://hooks.slack.com/services/…"}` |
| Teams | Kanal → **Workflows** → Vorlage „Post to a channel when a webhook request is received" → URL kopieren | `{"webhookUrl":"https://….logic.azure.com/…"}` |
| Discord | Kanal-Einstellungen → **Integrationen** → **Webhooks** → URL kopieren | `{"webhookUrl":"https://discord.com/api/webhooks/…"}` |
| Webhook | eigene https-URL (z. B. n8n), Secret mit mind. 16 Zeichen | `{"url":"https://…","secret":"…"}` |
| E-Mail (SMTP) | optional: eigener Mailserver statt Cloudflare (siehe unten) | `{"host":"smtp.example.com","security":"starttls","username":"…","password":"…","from":"formular@example.com","to":"du@example.com"}` |
| ntfy | ntfy-App auf dem Handy, Thema abonnieren (ntfy.sh oder eigener Server) | `{"topic":"sendseal-k7Qp2x…","priority":4}` (optional `"server"`, `"token"`) |
| Signal | eigene signal-cli-rest-api mit eigener Rufnummer (siehe unten) | `{"apiUrl":"https://signal.example.com","number":"+49151…","recipients":["+49170…"]}` |

**E-Mail über einen eigenen Mailserver (SMTP, optional):** Standard bleibt der Cloudflare Email Service (keine Zugangsdaten, keine Abhängigkeit). Wer trotzdem über das eigene Postfach senden will, z. B. an Empfänger, die nicht in Email Routing bestätigt sind, legt einen Kanal „E-Mail (SMTP)“ an:

- `security`: `starttls` (Port 587, Standard) oder `tls` (Port 465). Unverschlüsselt geht nicht, Port 25 sperrt Cloudflare für ausgehende Verbindungen.
- Am besten ein **App-Passwort** nur für SendSeal anlegen. Zugangsdaten werden wie jede Kanal-Konfiguration mit `SECRETS_KEY` verschlüsselt gespeichert und nie wieder angezeigt.
- `from` muss der Server für das Konto erlauben, und die Domain braucht passende SPF/DKIM-Einträge, sonst landet die Mail im Spam.
- Fehler wie falsches Passwort oder abgelehnter Empfänger werden nicht wiederholt, vorübergehende (4xx, Netzwerk) schon.
- Zum lokalen Testen akzeptiert der Kanal `"security":"none"` nur mit `"host":"localhost"`, und zustellen tut er das nur mit `ENVIRONMENT=development`.

**Push aufs Handy mit ntfy:** In der [ntfy-App](https://ntfy.sh) ein Thema abonnieren und denselben Namen im Kanal eintragen. Bei ntfy.sh kann jeder ein Thema lesen, der den Namen kennt: einen langen, zufälligen Namen wählen, ein Access-Token verwenden oder einen eigenen ntfy-Server (`"server"`) betreiben. Mit Ende-zu-Ende-Verschlüsselung kommt nur der Hinweis samt Link „Nachricht öffnen“ an. Ein Tipp auf die Benachrichtigung öffnet ihn direkt.

**Signal:** Signal bietet keine offizielle Bot-Schnittstelle. Der Kanal spricht die REST-API von [signal-cli-rest-api](https://github.com/bbernhard/signal-cli-rest-api) an, die auf einem eigenen Server (Docker) mit einer eigenen Rufnummer läuft:

1. signal-cli-rest-api starten und eine Rufnummer registrieren oder als verknüpftes Gerät hinzufügen (Anleitung im Projekt).
2. Die API **nur per HTTPS und mit Zugangsschutz** erreichbar machen, sonst kann jeder über sie Nachrichten verschicken. Am einfachsten: Cloudflare Tunnel und eine Access-Anwendung mit **Service Token**. Client-ID und Secret kommen in den Kanal (`accessClientId`, `accessClientSecret`). Alternativ ein Reverse-Proxy, der ein Bearer-Token prüft (`token`).
3. Im Kanal die Rufnummer der Brücke (`number`) und die Empfänger eintragen: Rufnummern im Format `+49…` oder Gruppen-IDs (`group.…`, liefert `GET /v1/groups/<nummer>` der Brücke).

**Mehrere Empfänger und CC** (E-Mail und SMTP): `to` und `cc` nehmen bis zu 10 Adressen, als Liste oder mit Komma getrennt. Alle stehen sichtbar im Kopf der Mail. Über Cloudflare geht die Nachricht an jede Adresse einzeln, also muss jede bestätigt sein. Klappt es nur bei einem Teil, wird nicht wiederholt (sonst bekämen die anderen sie doppelt), der Fehler heißt dann `email_partial`. Bei SMTP lehnt der Server die ganze Nachricht ab, sobald er einen Empfänger nicht annimmt.

Ein Kanal kann mehreren Formularen zugeordnet werden. Ein Formular kann an mehrere Kanäle gehen. Mit `route:add … --fallback <KANAL_ID>` springt ein Ersatzkanal ein, wenn die Zustellung fehlschlägt.

**Routing-Regeln** (Dashboard → Formular → Kanäle → Spalte „Wann“): Pro Kanal *immer*, *nur wenn …* oder *sonst*. Beispiele: `betreff` enthält das Wort „Rechnung, Mahnung“ → Buchhaltung; Seite passt auf `/jobs/*` → Bewerbungen; sonst → E-Mail. Regeln prüfen Formularfelder, irgendein Feld (`$any`), die Seite (`$page`), die Webseite (`$origin`), das Land (`$country`) und die Spam-Markierung (`$spam`).

**Regelwerk** (Dashboard → Formular → Regelwerk): **Filter** laufen vor den Kanälen und können eine Einsendung *verwerfen* oder *als Spam markieren* (z. B. „irgendein Feld enthält das Wort casino“). Danach der **Spam-Score**: Punkte für typische Merkmale (mehrere Links, Spam-Wörter, Wegwerf-Adressen, Großbuchstaben, Link im Namen). Ab dem Schwellwert markiert oder verwirft er die Nachricht. Zum Start „markieren“ mit 5 Punkten empfohlen; die Tabelle der Punkte steht in [api.md](api.md#spam-score). Darunter die Übersicht aller Regeln in Auswertungsreihenfolge und ein **Probelauf**, der zeigt, welcher Filter und welche Kanäle bei Beispielwerten greifen, ohne etwas zuzustellen.

**Bei E2E** sieht der Server nur die unverschlüsselt freigegebenen Felder (*Ende-zu-Ende → Klartext-Felder*), dazu Seite, Webseite und Land. Der Editor bietet nur diese an, die API lehnt Regeln auf verschlüsselte Felder ab. Nimmt man eine Freigabe später zurück, sind betroffene Regeln mit „greift nicht“ markiert. Jedes freigegebene Feld steht im Klartext in der Nachricht an den Server, also nur Unkritisches freigeben (z. B. ein Auswahlfeld „Thema“).

**Vorlagen** (Dashboard → Formular → Kanäle → *Vorlage*): eigener Betreff und Text pro Kanal, z. B. Betreff `Anfrage von {{name}}` und Text `{{nachricht}}`. `{{fields}}` setzt alle Felder ein. Die Vorschau zeigt das Ergebnis mit Beispieldaten.

### Telegram per Link verbinden

Im Dashboard unter *Neuer Kanal → Telegram → Per Link verbinden* erzeugt SendSeal einen Einmal-Link (15 Minuten gültig), z. B. `https://t.me/DeinBot?start=…`. Öffnen, „Start“ tippen, fertig: Der Bot legt den Kanal mit der richtigen Chat-ID an und bestätigt im Chat. Mit *Zu Gruppe hinzufügen* geht das auch für Gruppen, inklusive Thema bei Gruppen mit Themen.

- Beim ersten Link registriert SendSeal automatisch `https://<deine-domain>/telegram/webhook` beim Bot. Das braucht eine öffentliche https-Adresse (`PUBLIC_BASE_URL` setzen).
- Danach liefert `pnpm cli telegram:chat-id` keine Chats mehr, denn Telegram erlaubt Webhook *oder* Abruf. Zurück geht es mit `https://api.telegram.org/bot<TOKEN>/deleteWebhook`.
- Optional `TELEGRAM_BOT_USERNAME` als Variable setzen, dann entfällt die Abfrage des Bot-Namens.
- Der Bot speichert keine Nachrichten. Er reagiert nur auf `/start <token>`, alles andere wird ignoriert.

### Webhook-Signatur prüfen (Beispiel Node.js)

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function verify(req, rawBody, secret) {
  const ts = req.headers["x-sendseal-timestamp"];
  const sig = req.headers["x-sendseal-signature"] ?? "";
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false; // älter als 5 Minuten
  const expected = "sha256=" + createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
  return sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
```

## 7. Ende-zu-Ende-Verschlüsselung

Zwei Modi, pro Formular wählbar. In beiden verschlüsselt schon der Browser des Absenders. SendSeal, Cloudflare, Mail- und Chat-Dienste sehen nur Chiffretext. Turnstile ist bei E2E Pflicht.

| | **Web-Modus** (empfohlen) | **PGP** |
|---|---|---|
| Schlüssel | im Dashboard per Klick erzeugt | eigener PGP-Schlüssel (Thunderbird, GnuPG …) |
| Lesen | Link „Nachricht öffnen“ in Mail **und** Chats → `/open/` im Browser | verschlüsselte Mail, Mailprogramm entschlüsselt |
| Chats (Telegram, Slack …) | Link zum Öffnen | nur Hinweis |
| Verfahren | HPKE (RFC 9180): X25519, AES-256-GCM | OpenPGP |

### 7a. Web-Modus

1. Dashboard → Formular → **Ende-zu-Ende-Verschlüsselung → Einrichten**.
2. Passwort vergeben (mind. 12 Zeichen). Das Schlüsselpaar entsteht im Browser. Der private Schlüssel wird mit dem Passwort verschlüsselt und als Datei `sendseal-schluessel-….json` heruntergeladen. Diese Datei sicher ablegen, z. B. im Passwort-Manager.
3. Bestätigen → **Hinterlegen und einschalten**. Zum Server geht nur der öffentliche Schlüssel.
4. Den Einbinde-Code neu kopieren (Abschnitt 8). Er enthält `data-fingerprint`.

Jede Mail und jede Chat-Nachricht enthält dann einen Link **„Nachricht öffnen“**. Er führt auf `https://f.sendseal.de/open/`. Dort Schlüsseldatei wählen (oder einmal „auf diesem Gerät merken“) und Passwort eingeben, dann wird im Browser entschlüsselt.

- Der Chiffretext steht im Link hinter `#`. Diesen Teil schicken Browser nie an einen Server, auch nicht an SendSeal.
- `/open/` liegt bewusst **nicht** hinter Cloudflare Access (beim Login-Redirect ginge der `#`-Teil verloren) und baut keine Verbindung auf, außer zu den verschlüsselten Anhängen unter `/files/` dieser Domain (CSP `connect-src <origin>/files/`, gesetzt vom Worker).
- `PUBLIC_BASE_URL` setzen, damit die Links auf die richtige Domain zeigen. Gemerkte Schlüssel gelten pro Domain.
- Ist eine Nachricht für einen Chat-Link zu lang (Telegram, Slack, Discord haben Zeichenlimits), steht dort ein Hinweis. Mail und Webhook enthalten den Link immer.
- Webhooks bekommen den Umschlag und zusätzlich `openUrl`.

> ⚠️ Ohne Schlüsseldatei **und** Passwort sind die Nachrichten unwiederbringlich unlesbar. SendSeal kann nichts wiederherstellen.

### 7b. PGP

Du brauchst ein PGP-Schlüsselpaar. Der **öffentliche** Schlüssel kommt zu SendSeal, der **private** bleibt nur bei dir.

**Variante A: mit Thunderbird (empfohlen, wenn du Thunderbird nutzt)**
1. Thunderbird → Konten-Einstellungen → **Ende-zu-Ende-Verschlüsselung** → **Schlüssel hinzufügen** → **Neuen OpenPGP-Schlüssel erzeugen**
2. Danach in der OpenPGP-Schlüsselverwaltung den Schlüssel auswählen → **Datei** → **Öffentliche(n) Schlüssel in Datei exportieren** → `public.asc`
3. Thunderbird entschlüsselt eingehende SendSeal-Mails dann automatisch.

**Variante B: mit dem SendSeal-CLI**

```bash
pnpm --silent cli keygen --name "Dein Name" --email du@sendseal.de --out ./keys
```

`keys/private.asc` danach in Thunderbird (oder Proton Mail, Mailvelope, GnuPG) importieren, sicher sichern und aus dem Ordner löschen.

**Öffentlichen Schlüssel hinterlegen und E2E einschalten** (oder im Dashboard: Formular → Ende-zu-Ende-Verschlüsselung → Schlüssel hinterlegen; ein versehentlich eingefügter privater Schlüssel wird dort schon im Browser erkannt und nicht gesendet):

```bash
pnpm --silent cli key:add --form <FORM_ID> --file ./keys/public.asc --label "Laptop" --enable --remote
```

Optional Felder unverschlüsselt erlauben, z. B. damit „Antworten" direkt an den Absender geht:

```bash
pnpm --silent cli form:set --form <FORM_ID> --plain email --remote
```

> ⚠️ Geht der private Schlüssel verloren, sind alle verschlüsselten Nachrichten **unwiederbringlich** unlesbar.

## 8. Auf der Webseite einbinden

Es gibt sieben Wege, je nach Einsatz. Den fertigen Code mit dem richtigen SRI-Hash, Fingerprint und Site-Key zeigt das Dashboard unter *Formular → Einbinden*.

| Variante | Wofür | Code |
|---|---|---|
| Eigenes Formular | volle Kontrolle über HTML und CSS | `<form data-sendseal="FORM_ID">` |
| Eingebettet | fertiges Formular an einer Stelle der Seite | `<div data-sendseal-form="FORM_ID"></div>` |
| Pop-up | beliebiger Button oder Link öffnet einen Dialog | `<button data-sendseal-open="FORM_ID">Kontakt</button>` |
| Schwebender Button | Kontakt-Widget unten rechts auf jeder Seite | `<script … data-widget="FORM_ID">` |
| Formularseite | Link, QR-Code, Mail-Signatur, Social-Media-Profil | `https://f.sendseal.de/f/FORM_ID` |
| iframe | Baukästen und Tools, die keine Skripte erlauben | `<iframe src="…/f/FORM_ID?embed=1">` |
| Ohne JavaScript | klassischer POST mit Weiterleitung | `<form action="…/f/FORM_ID" method="POST">` |

Alle Varianten außer „Ohne JavaScript“ können E2E. „Eingebettet“, „Pop-up“, „Schwebender Button“, „Formularseite“ und „iframe“ nutzen die **Gestaltung** aus dem Dashboard (Überschrift, Einleitung, Felder, Button-Text, Akzentfarbe, Text nach dem Absenden, Datenschutz-Häkchen). Änderungen dort gelten sofort überall, ohne dass jemand den Code auf der Webseite neu kopieren muss.

### Eigenes Formular (embed.js)

AJAX, Spam-Schutz und E2E automatisch:

```html
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
<script src="https://f.sendseal.de/v/0.30.0/embed.js"
        integrity="sha384-…" crossorigin="anonymous" defer></script>

<form data-sendseal="FORM_ID" data-fingerprint="5825 A9F4 2B86 …" method="dialog">
  <input type="text" name="name" required>
  <input type="email" name="email" required>
  <textarea name="message" required></textarea>
  <div class="cf-turnstile" data-sitekey="DEIN_SITE_KEY"></div>
  <button type="submit">Senden</button>
</form>
```

- Den Code liefern auch `pnpm --silent cli snippet --form <FORM_ID>`.
- `integrity` (Subresource Integrity): Der Browser führt `embed.js` nur aus, wenn es exakt der veröffentlichten Version entspricht. `embed.js` lädt Krypto-Bibliothek und Formular-Baukasten seinerseits nur mit festem Hash. Wer die Dateien auf dem Server austauscht, kann die Verschlüsselung also nicht aushebeln. Versionierte Dateien unter `/v/` ändern sich nie. Neue Funktionen gibt es, wenn man den neuen Code kopiert.
- Ohne Pinning geht weiterhin `<script src="https://f.sendseal.de/embed.js" defer></script>` (immer die neueste Version). Für E2E-Formulare ist die gepinnte Variante dringend empfohlen.
- `data-fingerprint` nur bei E2E-Formularen. Den Wert zeigt das Dashboard, bei PGP auch `key:add`. Er schützt davor, dass jemand den Schlüssel austauscht. `embed.js` rechnet den Fingerprint vor dem Verschlüsseln selbst nach. Mit `data-fingerprint` sendet das Formular nur noch verschlüsselt, auch wenn der Server „E2E aus“ meldet. Wer E2E ausschaltet, muss deshalb den Einbinde-Code ersetzen.
- `method="dialog"` nur bei E2E-Formularen: Lädt `embed.js` nicht (JavaScript aus, blockiert, Netzfehler), schickt der Browser das Formular nirgendwohin. Ohne `method` hängt er die Eingaben im Klartext an die Adresse der eigenen Seite, sie stünden dann im Server-Log und im Verlauf.
- Ist der Schlüssel nicht abrufbar, zeigt `embed.js` ab v0.52.0 einen Fehler und sendet nichts. Ältere festgeschriebene Versionen (`/v/0.51.0/` und früher) senden dann Klartext, den der Server ablehnt. **E2E-Formulare deshalb auf den neuen Einbinde-Code umstellen.**
- `data-success-message`, `data-redirect` und `data-keep-values` passen das Verhalten an.
- Sprache der Statusmeldungen („Wird gesendet …“, Fehler): `data-lang="en"` am Formular oder Skript-Tag. Ohne Angabe gilt `lang` der Seite (`<html lang="en">`), sonst die Browsersprache. Unterstützt: Deutsch und Englisch, alles andere fällt auf Deutsch zurück.

### Fertige Formulare: eingebettet, Pop-up, schwebender Button

Ein `<script>`-Tag (wie oben, ohne Turnstile-Skript) und ein Element:

```html
<!-- an dieser Stelle der Seite -->
<div data-sendseal-form="FORM_ID"></div>

<!-- als Dialog; jedes Element geht, auch ein Link im Menü -->
<a href="#kontakt" data-sendseal-open="FORM_ID">Kontakt</a>

<!-- schwebender Button: Attribute direkt am Skript-Tag -->
<script src="https://f.sendseal.de/v/0.30.0/embed.js" integrity="sha384-…" crossorigin="anonymous" defer
        data-widget="FORM_ID" data-widget-button="Kontakt"></script>
```

- Mehrere Varianten auf einer Seite sind kein Problem (z. B. eingebettet auf der Kontaktseite und Pop-up im Menü).
- Einzelne Werte der Gestaltung lassen sich am Element überschreiben: `data-title`, `data-intro`, `data-submit`, `data-color`, `data-success-message`, `data-privacy-url`, `data-fields="name,email,phone,subject,message,file"`. Am Skript-Tag dieselben mit Präfix `data-widget-…`, dazu `data-widget-position="left"`.
- Sprache: im Dashboard unter Gestaltung (Automatisch, Deutsch, Englisch), auf der Seite überschreibbar mit `data-lang="en"` (bzw. `data-widget-lang`). „Automatisch“ nimmt `<html lang>` der Seite, sonst die Browsersprache. Übersetzt werden Feldbeschriftungen, Datenschutz-Satz, Status- und Fehlermeldungen sowie Überschrift und Button, solange sie noch auf dem Standard stehen. Eigene Texte bleiben, wie sie sind. Die Formularseite richtet sich bei „Automatisch“ nach der Browsersprache (Accept-Language), ebenso die Danke- und Fehlerseiten ohne JavaScript.
- E2E: `data-fingerprint` (bzw. `data-widget-fingerprint`) wie oben.
- Turnstile lädt das Formular selbst. Den Site-Key nimmt es aus `TURNSTILE_SITE_KEY` (Abschnitt 4) oder aus `data-turnstile`.
- Feldnamen in der Nachricht: `name`, `email`, `telefon`, `betreff`, `nachricht`, `anhang`, mit Datenschutz-Link zusätzlich `datenschutz`.
- CSS: Standardmäßig bringt das Formular sein CSS als `<style>` mit (Klassen mit Präfix `ssw-`). Das braucht `style-src 'unsafe-inline'`.
- Seiten mit strenger Content-Security-Policy setzen am Skript-Tag `data-css="link"`. Dann lädt das Formular eine unveränderliche CSS-Datei (`/v/widget-<hash>.css`, mit SRI-Hash) von der SendSeal-Domain, und `style-src https://f.sendseal.de` genügt. Im Dashboard unter Einbinden per Häkchen, in der CLI mit `snippet --strict-csp`.
- Wer auch das nicht will: `data-css="none"` und die Datei `https://f.sendseal.de/widget.css` herunterladen und selbst hosten (`style-src 'self'`). Nach Updates neu herunterladen.
- Die Akzentfarbe setzt das Formular per CSSOM, das erlaubt jede CSP. `script-src` und `connect-src` müssen die SendSeal-Domain erlauben, bei Turnstile auch `https://challenges.cloudflare.com` (`script-src`, `frame-src`). Beispiel für eine strenge Richtlinie:

  ```
  Content-Security-Policy: default-src 'self'; script-src 'self' https://f.sendseal.de https://challenges.cloudflare.com; connect-src 'self' https://f.sendseal.de; style-src 'self' https://f.sendseal.de; frame-src https://challenges.cloudflare.com
  ```
- Der Pop-up-Dialog ist ein natives `<dialog>`: Escape oder ein Klick daneben schließt, der Fokus springt danach zum Auslöser zurück.

### Formularseite und iframe

Unter *Gestaltung → Eigene Formularseite* einschalten. Dann gibt es

- `https://f.sendseal.de/f/FORM_ID` als eigenständige Seite, zum Verlinken oder als QR-Code (das Dashboard erzeugt ihn als SVG, im Browser, ohne externen Dienst),
- `https://f.sendseal.de/f/FORM_ID?embed=1` für iframes (transparenter Hintergrund, ohne Rahmen).

```html
<iframe id="sendseal-FORM_ID" src="https://f.sendseal.de/f/FORM_ID?embed=1" title="Kontakt"
        style="width:100%;height:520px;border:0" loading="lazy"></iframe>
<script>
  addEventListener("message", (e) => {
    const f = document.getElementById("sendseal-FORM_ID");
    if (e.origin !== "https://f.sendseal.de" || e.source !== f?.contentWindow || e.data?.sendseal !== "resize") return;
    f.style.height = e.data.height + "px";
  });
</script>
```

- Das kleine Skript passt die Höhe an. Die Seite meldet dafür nur ihre Höhe, keine Inhalte. Ohne Skript bleibt die feste Höhe.
- Einbetten erlaubt die Seite nur auf den eingetragenen Origins (`frame-ancestors`). Ohne Origins geht es überall. Die Seite selbst darf immer an ihr Formular senden.
- Inhalte der Seite kommen ausschließlich aus der gespeicherten Gestaltung, nie aus der URL.
- Ist das Formular pausiert oder die Seite aus, antwortet die Adresse wie bisher mit dem Hinweis „Nur für Formulare“.

### Ohne JavaScript

Siehe `pnpm --silent cli snippet --form <FORM_ID>`. Formulare mit E2E funktionieren nur mit JavaScript.

### Mit Dateien

Wenn das Formular Uploads erlaubt (siehe Abschnitt 12): im eigenen Formular einfach ein Datei-Feld ergänzen, in fertigen Formularen das Feld „Datei-Anhang“ unter *Gestaltung* einschalten. Im eigenen Formular ist der Name des Feldes frei wählbar. `embed.js` prüft Anzahl, Größe und Typ schon vor dem Upload und verschlüsselt bei E2E jede Datei im Browser. Ohne JavaScript braucht das `<form>` zusätzlich `enctype="multipart/form-data"`.

```html
<input type="file" name="anhang" multiple accept=".pdf,.jpg,.png">
```

## 9. Lokal entwickeln

```bash
cp apps/backend/.dev.vars.example apps/backend/.dev.vars
```

In `.dev.vars` einen `SECRETS_KEY` eintragen (siehe Schritt 2), `ENVIRONMENT=development` einkommentieren und für Turnstile den Testschlüssel `1x0000000000000000000000000000000AA` eintragen. Die lokalen Abkürzungen (Dev-Login, Turnstile-Testschlüssel) wirken nur bei Aufrufen über `localhost`. Dann:

```bash
pnpm --filter @sendseal/backend db:migrate:local
```

```bash
pnpm dev
```

Der Worker läuft unter `http://localhost:8787` mit lokaler D1 und lokalem KV, das Dashboard unter `http://localhost:8787/admin/` (dafür `DEV_ADMIN_EMAIL` setzen, siehe Abschnitt 11). Gesendete Mails landen als `.eml`-Dateien unter `apps/backend/.wrangler/tmp/email/`.

Am Dashboard selbst arbeiten (mit Hot Reload, `/api` geht an den laufenden Worker):

```bash
pnpm --filter @sendseal/dashboard dev
```

Dann `http://localhost:5173/admin/` öffnen.

Nach jedem Versionssprung die neue `embed.js` unveränderlich ablegen (`packages/embed/releases/`, wird eingecheckt; Deploy bricht sonst ab):

```bash
pnpm --filter @sendseal/embed release
```

Vor jedem Commit:

```bash
pnpm verify
```

## 10. Statistik

Zähler (eingegangen, Spam, gefiltert, abgelehnt, zugestellt, fehlgeschlagen, nicht zugeordnet) ohne Inhalte:

- **Dashboard → Statistik** (ab v0.43): Summen, Eingänge pro Tag und eine Tabelle pro Formular für 7, 30, 90 oder 365 Tage. Grundlage sind Tageszähler in D1 (`daily_stats`), die 400 Tage aufbewahrt werden.
- **Monatsbericht:** Unter Zustellung → Einstellungen einen Berichts-Kanal wählen. Am 1. jedes Monats (täglicher Cron) kommen dann pro Formular die Zahlen des Vormonats. „Bericht jetzt senden“ schickt den laufenden Monat zum Ausprobieren.
- Zusätzlich, mit Detail (z. B. Fehlercode, Spam-Grund): Workers Analytics Engine (`sendseal_events`), Abfrage über die Analytics-Engine-SQL-API, Beispiel in `apps/backend/src/analytics.ts`.

### Fehlgeschlagene Zustellungen und Alarm

Dashboard → **Zustellung** listet Nachrichten, die ein Kanal auch nach allen Wiederholungen (Queue: 10 s bis 30 min, insgesamt etwa 45 Minuten) und dem Ersatzkanal nicht angenommen hat. Kanäle mit Fehlschlägen in Folge sind unter **Kanäle** markiert.

Admins stellen darunter ein:

- **Alarm-Kanal:** z. B. ein eigener Telegram- oder ntfy-Kanal. Er meldet, wenn ein Kanal ausfällt (ab 3 Fehlschlägen in Folge, bei Konfigurationsfehlern sofort), höchstens einmal pro Tag und Kanal. Mit „Testalarm senden“ ausprobieren.
- **Aufbewahrung:** Standard ist No-Storage, dann sieht man nur, *dass* etwas fehlgeschlagen ist. Mit 24 Stunden bis 7 Tagen bleibt die Nachricht verschlüsselt in der Datenbank und lässt sich mit „Erneut senden“ zustellen, sobald der Kanal repariert ist. Danach bzw. nach Ablauf wird sie gelöscht. Für die Datenschutzerklärung: [datenschutz.md](datenschutz.md).

## 11. Dashboard und Admin-API (Cloudflare Access)

Das Dashboard unter `/admin/` und die Admin-API unter `/api/*` werden durch **Cloudflare Access** geschützt. Access übernimmt den Login, z. B. per Einmal-Code an die eigene E-Mail-Adresse. Im Free-Plan sind bis zu 50 Benutzer kostenlos. Der Worker prüft das Access-Token zusätzlich selbst, damit die API auch über die `workers.dev`-Adresse nicht offen ist.

1. Im Cloudflare-Dashboard **Zero Trust → Access → Applications → Add an application → Self-hosted**.
2. Domain `f.sendseal.de`, Pfad `api`. Eine zweite Domain-Zeile mit Pfad `admin` hinzufügen. Bekommt man im Browser `401 unauthenticated`, greift Access auf dem Pfad nicht – dann die Pfade prüfen.
3. Policy *Allow* mit *Emails*: die eigene Adresse (später die der Kunden-Benutzer).
4. Nach dem Speichern unter **Overview** das **Application Audience (AUD) Tag** kopieren. Die Team-Domain steht in den Zero-Trust-Einstellungen (*Team domain*, z. B. `meinteam.cloudflareaccess.com`).
5. In `apps/backend/wrangler.toml` unter `[vars]` eintragen:

```toml
ACCESS_TEAM_DOMAIN = "meinteam.cloudflareaccess.com"
ACCESS_AUD = "<AUD-Tag>"
BOOTSTRAP_ADMIN_EMAIL = "du@sendseal.de"
```

`BOOTSTRAP_ADMIN_EMAIL` wird beim ersten Login automatisch als Admin angelegt. Alternativ vorher per CLI anlegen: `pnpm cli user:add --email du@sendseal.de --admin --remote`. Weitere Benutzer legen Admins über die API an (siehe [API](api.md)). Wichtig: Sie müssen zusätzlich in der Access-Policy stehen.

Ohne `ACCESS_TEAM_DOMAIN`/`ACCESS_AUD` antwortet `/api/*` mit `503 admin_not_configured`. Die Formular-Endpunkte funktionieren davon unabhängig.

Lokal ersetzt `DEV_ADMIN_EMAIL` in `.dev.vars` den Access-Login (nur bei `ENVIRONMENT=development` und Aufrufen über `localhost`).

**REST-API:** `/v1/*` gehört nicht in die Access-Application – dort meldet man sich mit einem API-Schlüssel an (Dashboard → API-Schlüssel, Details in der [API-Doku](api.md#rest-api-v1)).

Das Dashboard selbst ist eine statische Seite ohne Daten (mit strenger Content-Security-Policy). Alle Daten kommen über `/api`, und das prüft der Worker bei jedem Request.

## 12. Datei-Uploads (optional, R2)

Formulare können Anhänge annehmen. Das ist eine bewusste Ausnahme vom No-Storage-Prinzip, aber eng begrenzt:

- Dateien liegen in **R2**, immer **verschlüsselt** (AES-256-GCM mit `SECRETS_KEY`, auch der Dateiname). Bei E2E-Formularen verschlüsselt schon der Browser, SendSeal sieht weder Inhalt noch Namen.
- Die Kanäle bekommen nur **signierte Links**, die nach der eingestellten Zeit (1–30 Tage) ablaufen. Ein täglicher Cron löscht abgelaufene Dateien.
- Heruntergeladen wird immer als Datei (`Content-Disposition: attachment`), nie im Browser angezeigt. HTML, SVG und Ausführbares werden gar nicht angenommen.
- Im Web-Modus lädt `/open/` die Anhänge und entschlüsselt sie lokal. Die Seite darf per CSP nur `<eigene Domain>/files/` abrufen, sonst nichts.

Einrichten (R2 muss im Cloudflare-Konto einmal aktiviert sein; der Free-Plan enthält 10 GB):

```bash
pnpm --filter @sendseal/backend exec wrangler r2 bucket create sendseal-files --location weur
```

Zweite Sicherung, falls der Cron einmal ausfällt: eine Lifecycle-Regel, die alles nach 31 Tagen löscht.

```bash
pnpm --filter @sendseal/backend exec wrangler r2 bucket lifecycle add sendseal-files sendseal-ablauf files/ --expire-days 31
```

Dann in `apps/backend/wrangler.toml` den Block `[[r2_buckets]]` (Binding `FILES`) einkommentieren (oder `pnpm cli setup --files`) und deployen. Die Migration `0004_file_uploads.sql` spielt der Deploy mit ein (Abschnitt 5). Danach im Dashboard unter *Formular → Datei-Uploads* einschalten: Anzahl, Größe, Dateitypen und Aufbewahrung pro Formular. Per API: `PATCH /api/forms/:id` bzw. `/v1/forms/:id` mit `files` (siehe [API](api.md#datei-uploads)).

Datenschutz: Anhänge sind personenbezogene Daten. Die Aufbewahrungsdauer gehört in die Datenschutzerklärung ([Textbausteine](datenschutz.md#baustein-6-datei-anhänge)).

## 13. Konfiguration als Datei

Ab v0.44 lassen sich Formulare, Kanäle, Routen, Filter, Gestaltung, öffentliche Schlüssel und die Systemeinstellungen als JSON-Datei sichern und wieder einspielen. Die IDs bleiben dabei erhalten, eingebundene Formulare laufen nach einem Umzug also unverändert weiter. Einsendungen stehen nie in der Datei.

**Im Dashboard:** *Sicherung* → Exportieren (Zugangsdaten der Kanäle verschlüsselt oder ohne) bzw. Importieren mit Probelauf. Fehlen in der Datei Zugangsdaten für neue Kanäle, etwa nach einem Export ohne Zugangsdaten oder beim Umzug auf eine Installation mit anderem `SECRETS_KEY`, fragt der Probelauf sie pro Kanal ab.

**Mit der CLI:**

```bash
pnpm cli config:export --user du@example.de --out sendseal.json
```

```bash
pnpm cli config:apply --user du@example.de --file sendseal.json --dry-run
```

```bash
pnpm cli config:apply --user du@example.de --file sendseal.json --remote
```

| `--secrets` | Kanal-Zugangsdaten in der Datei | Wofür |
|---|---|---|
| `encrypted` (Standard) | mit `SECRETS_KEY` verschlüsselt | Sicherung derselben Installation |
| `none` | keine | Konfiguration in Git verwalten: beim Einspielen bleiben die Zugangsdaten vorhandener Kanäle erhalten |
| `plain` | Klartext (Datei mit Rechten 600) | Umzug auf eine Installation mit anderem `SECRETS_KEY`; braucht `SENDSEAL_SECRETS_KEY`. Datei danach löschen. |

Regeln beim Einspielen:

- Neue Objekte werden angelegt, vorhandene (gleiche ID) überschrieben. Was nicht in der Datei steht, bleibt unverändert.
- Bei Formularen aus der Datei gelten Routen und Schlüssel danach genau wie in der Datei.
- Klartext-Zugangsdaten werden wie im Dashboard geprüft und verschlüsselt. Für `configEncrypted` muss `SENDSEAL_SECRETS_KEY` zum Schlüssel passen, mit dem exportiert wurde.
- `--dry-run` zeigt nur, was sich ändern würde. Ohne `SENDSEAL_SECRETS_KEY` prüft der Probelauf Klartext-Zugangsdaten trotzdem.
- Im Dashboard läuft der Import als ein Datenbank-Batch. Auf dem Workers-Free-Plan sind dort pro Aufruf nur etwa 50 Abfragen erlaubt, große Dateien daher besser mit der CLI einspielen.

Format und API: [api.md → Konfiguration als Datei](api.md#konfiguration-als-datei).

## 14. Updates

Admins sehen im Dashboard einen Hinweis, sobald eine neuere SendSeal-Version erschienen ist (ab v0.45). `pnpm cli status` zeigt dasselbe.

### Automatisch (Installation ohne Rechner)

Ab v0.49 installiert SendSeal neue Versionen selbst, wenn es über den Deploy-Button eingerichtet wurde (Workers Builds) und einen **Deploy Hook** kennt:

1. Cloudflare-Dashboard → *Workers & Pages* → den Worker auswählen → *Einstellungen* → *Build* → *Deploy Hooks*. Einen Hook anlegen, z. B. mit dem Namen `sendseal-update` und dem Zweig `main`, und die Adresse kopieren.
2. Beim selben Worker unter *Einstellungen* → *Variablen und Geheimnisse* ein **Secret** `UPDATE_DEPLOY_HOOK` mit dieser Adresse anlegen. Die Adresse startet Builds ohne weitere Anmeldung, deshalb gehört sie nicht ins Repository.

Danach prüft der tägliche Cron (03:17 UTC) auf neue Versionen und startet bei Bedarf einen Build. Der Build holt die neue Version und spielt die Datenbank-Migrationen ein. Je Version gibt es höchstens alle 20 Stunden einen Versuch. Im Dashboard zeigt der Update-Hinweis den Stand und bietet **Jetzt installieren** an.

`AUTO_UPDATE = "off"` (in `wrangler.jsonc` oder als Variable im Dashboard) schaltet das nächtliche Update ab. Der Knopf im Dashboard funktioniert weiter. Ohne Deploy Hook startet man einen Build im Cloudflare-Dashboard beim Worker von Hand.

Automatische Updates heißen: Neuer Code aus dem Repository läuft ohne Prüfung im eigenen Konto. Wer vorher prüfen will, lässt `AUTO_UPDATE = "off"` oder nutzt einen eigenen, geprüften Fork (`UPDATE_CHECK` und Build-Variable `SENDSEAL_REPO`).

### Mit Rechner



```bash
git pull && pnpm install && pnpm --filter @sendseal/backend run deploy
```

Der Deploy spielt neue Datenbank-Migrationen automatisch ein. Was sich geändert hat, steht im `CHANGELOG.md`, Hinweise zum Update dort jeweils unter „Update-Hinweis“.

So funktioniert die Prüfung: Der tägliche Cron lädt `packages/embed/releases/manifest.json` aus dem Hauptzweig des Repositorys (über `raw.githubusercontent.com`, ohne Token) und merkt sich die Versionsnummer in KV. Dabei wird nichts über die Installation übertragen außer der Anfrage selbst (Cloudflare-IP, User-Agent mit der laufenden Version). Ist das Repository privat oder nicht erreichbar, bleibt der Hinweis einfach aus.

Einstellen über die Variable `UPDATE_CHECK` in `apps/backend/wrangler.toml` (ohne Rechner: in `wrangler.jsonc` im eigenen Repository):

| Wert | Wirkung |
|---|---|
| (nicht gesetzt) | das SendSeal-Repository |
| `"owner/repo"` | eigener Fork auf GitHub |
| `"https://…/manifest.json"` | eigene Quelle, JSON mit `{ "latest": "x.y.z" }` |
| `"off"` | keine Prüfung |
