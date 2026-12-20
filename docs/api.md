# Admin-API und REST-API

Zwei Zugänge zu denselben Funktionen, beide auf derselben Domain wie der Formular-Endpunkt:

- **`/api/*` – Admin-API** für das Dashboard, angemeldet über Cloudflare Access (dieser Text).
- **`/v1/*` – REST-API** für Skripte und Automationen, angemeldet mit API-Schlüssel (siehe [REST-API](#rest-api-v1)).

- **Anmeldung:** über [Cloudflare Access](setup.md#11-dashboard-und-admin-api-cloudflare-access). Jeder Request trägt das Access-JWT (`Cf-Access-Jwt-Assertion`), der Worker prüft Signatur, Aussteller, Audience und Ablauf selbst.
- **Rollen:** `admin` sieht und ändert alles, inklusive Benutzerverwaltung. `user` sieht nur die eigenen Formulare und Kanäle. Fremde Objekte liefern `404`.
- **Format:** Requests mit Body müssen `Content-Type: application/json` haben. Fremde `Origin` werden abgelehnt (CSRF-Schutz). Antworten sind immer JSON mit `Cache-Control: no-store`.
- **Fehler:** `{ "ok": false, "error": "<code>", "message": "<Text für Menschen>" }`

| Code | Status | Bedeutung |
|---|---|---|
| `unauthenticated` | 401 | kein oder ungültiges Access-Token |
| `unknown_user` | 403 | E-Mail ist in dieser Installation nicht eingetragen |
| `forbidden` | 403 | nur für Admins |
| `cross_origin` / `json_required` | 403 / 415 | CSRF-Schutz |
| `not_found` | 404 | gibt es nicht oder gehört jemand anderem |
| `invalid_input` / `invalid_json` / `invalid_config` | 400 | Eingabe fehlerhaft, `message` nennt das Feld |
| `invalid_key` / `private_key` | 400 | Schlüssel unlesbar bzw. privat |
| `route_exists` / `key_exists` / `user_exists` | 409 | gibt es schon |
| `e2e_needs_key` | 409 | E2E braucht mindestens einen aktiven Schlüssel |
| `admin_not_configured` | 503 | `ACCESS_TEAM_DOMAIN` / `ACCESS_AUD` fehlen |
| `key_expired` | 401 | API-Schlüssel abgelaufen (nur `/v1`) |
| `insufficient_scope` | 403 | Schlüssel darf nur lesen (nur `/v1`) |
| `too_many_keys` | 409 | höchstens 20 API-Schlüssel pro Benutzer |
| `rate_limited` | 429 | mehr als 120 Anfragen pro Minute und Schlüssel (nur `/v1`) |

## Allgemein

`GET /api/me`: angemeldeter Benutzer, Version und was eingerichtet ist. Ab v0.34 zusätzlich `schema`: der Stand der Datenbank-Migrationen, z. B. `{ "state": "behind", "current": "0005_form_ui.sql", "expected": "0007_form_spam.sql" }`. `state` ist `ok`, `behind` (Update ohne Migrationen deployt), `ahead` (ältere Version deployt) oder `unknown` (Tabelle `d1_migrations` fehlt). Das Dashboard zeigt Admins dann einen Hinweis.

```json
{ "ok": true, "user": { "id": "u_…", "email": "du@sendseal.de", "role": "admin" },
  "version": "0.17.0", "publicBaseUrl": "https://f.sendseal.de",
  "channelTypes": ["email", "telegram", "slack", "discord", "teams", "webhook"],
  "features": { "queue": true, "email": true, "mailFrom": "formular@sendseal.de", "telegram": false, "turnstile": true, "hpke": true } }
```

## Formulare

| Methode | Pfad | Body |
|---|---|---|
| `GET` | `/api/forms` | Admins: alle (Filter `?user=<id>`), sonst die eigenen |
| `POST` | `/api/forms` | `name`, optional `allowedOrigins[]`, `redirectUrl`, `turnstileRequired`, `userId` (nur Admins) |
| `GET` | `/api/forms/:id` | Formular mit `routes`, `keys`, `warnings` |
| `PATCH` | `/api/forms/:id` | beliebige von `name`, `isActive`, `redirectUrl`, `allowedOrigins[]`, `turnstileRequired`, `e2eMode` (`off`/`pgp`/`hpke`), `e2ePlainFields[]`, `files` (Datei-Uploads, siehe unten; `null` = aus), `ui` (Gestaltung, siehe unten), `filters[]` (siehe unten), `spam` (Spam-Score, siehe unten) |
| `DELETE` | `/api/forms/:id` | |

`warnings` zeigt, was für eine zuverlässige Zustellung fehlt: `no_routes`, `turnstile_secret_missing`, `mailer_missing`, `telegram_token_missing`, `all_origins_allowed`, `routes_may_miss` (alle Routen haben eine Bedingung), `condition_field_encrypted` (Bedingung oder Filter prüft ein bei E2E verschlüsseltes Feld und greift nicht), `files_bucket_missing` (Uploads an, aber kein R2-Bucket), `ui_file_without_uploads` (Gestaltung zeigt ein Datei-Feld, Uploads sind aus), `turnstile_site_key_missing` (Formularseite an, Turnstile verlangt, aber `TURNSTILE_SITE_KEY` fehlt).

### Datei-Uploads

`files` ist `null` (aus) oder `{ "maxFiles": 3, "maxFileMb": 5, "types": ["pdf", "jpg", …], "retentionDays": 7 }`. Grenzen: höchstens 5 Dateien, 10 MB pro Datei, 1–30 Tage. Ausführbare Dateien sowie HTML/SVG sind nie erlaubt. Einschalten geht nur mit R2-Bucket (`409 files_not_configured`), ungültige Werte liefern `400 invalid_files`. `GET /api/me` zeigt unter `features.files`, ob ein Bucket da ist.

Was die Kanäle bekommen: pro Datei einen signierten Download-Link `/files/<letzter Tag>/<form>/<submission>/<n>?s=…`, gültig bis einschließlich `expiresOn`. Danach antwortet der Link mit `410`, und der tägliche Cron löscht die Datei. Webhooks enthalten `submission.files: [{ name, size, url, expiresOn, encrypted }]`. Bei E2E ist `name` neutral (`anhang-1.bin` bzw. `anhang-1.pgp`), der echte Name steckt im Chiffretext.

Fehler beim Absenden: `too_many_files` (422), `file_too_large` (413), `file_type_not_allowed` (422), `e2e_required` (Klartext-Datei an einem E2E-Formular).

### Gestaltung (`ui`)

Für fertige Formulare (eingebettet, Pop-up, schwebender Button) und die Formularseite:

```json
{
  "title": "Schreib uns",
  "intro": "",
  "fields": ["name", "email", "message"],
  "submit": "Senden",
  "color": "#9f2a2a",
  "success": "",
  "privacyUrl": "",
  "hostedPage": false,
  "lang": "auto"
}
```

Fehlende Werte werden mit dem Standard aufgefüllt. `fields` aus `name`, `email`, `phone`, `subject`, `message`, `file`, mindestens `email` oder `message`. `color` als `#rrggbb`, `privacyUrl` leer oder mit `https://`. `lang`: `auto` (Sprache der Webseite bzw. des Browsers), `de` oder `en`; gilt für feste Texte, Status- und Fehlermeldungen und die Antwortseiten ohne JavaScript. Längen: Titel 100, Einleitung 1000, Button 40, Erfolgstext 300 Zeichen. Ungültig → `400 invalid_ui`.

`GET /f/:id/key` liefert die Gestaltung öffentlich mit aus (ohne `hostedPage`), dazu `turnstile`: den Site-Key aus `TURNSTILE_SITE_KEY`, wenn das Formular Turnstile braucht. `GET /api/me` zeigt ihn unter `features.turnstileSiteKey`.

`GET /f/:id` ist die Formularseite (nur mit `hostedPage: true` und aktivem Formular, sonst `405`), `GET /f/:id?embed=1` die Variante für iframes.

### Routen (Formular → Kanal)

| Methode | Pfad | Body |
|---|---|---|
| `POST` | `/api/forms/:id/routes` | `channelId`, optional `fallbackChannelId`, `condition` |
| `PATCH` | `/api/forms/:id/routes/:routeId` | `fallbackChannelId` (oder `null`), `position`, `condition` (oder `null` = immer), `template` (oder `null` = Standard) |
| `DELETE` | `/api/forms/:id/routes/:routeId` | |

**Bedingungen (Routing-Regeln):** Eine Route ohne `condition` bekommt jede Einsendung.

```json
{ "match": "all", "rules": [
    { "field": "thema", "op": "equals", "value": "Support" },
    { "field": "$country", "op": "not_equals", "value": "DE" } ] }
```

- `match`: `all` (alle Regeln) oder `any` (mindestens eine), höchstens 10 Regeln
- `op`:
  - `equals`, `not_equals`, `one_of` (Liste, ganzer Wert)
  - `contains`, `not_contains` (Teiltext)
  - `contains_word`, `not_contains_word` (ganze Wörter oder Wortfolgen, Liste möglich: `"rechnung, mahnung"` trifft „Rechnung!“, aber nicht „Rechnungsadresse“)
  - `starts_with`, `ends_with`, `matches` (Muster mit `*` und `?`, ganzer Wert, z. B. `/jobs/*`)
  - `empty`, `not_empty`
  
  Vergleiche ohne Groß-/Kleinschreibung, keine regulären Ausdrücke. Listen durch Komma oder Zeilenumbruch getrennt (bis 30 Einträge), Werte bis 500 Zeichen.
- `field`: Feldname aus dem Formular, dazu `$any` (irgendein Feld), `$page` (Pfad der Seite, siehe unten), `$origin` (Webseite), `$country` (Land, ISO-Code) und `$spam` (nicht leer, wenn ein Filter die Einsendung als Spam markiert hat)
- `{ "otherwise": true }`: nur, wenn keine Route mit Regel zugetroffen hat („sonst“)
- Die Antwort enthält `condition`, eine lesbare Form `conditionText` und `conditionHidden` (siehe E2E). Ungültige Regeln: `400 invalid_condition` mit Meldung.

**Seite (`$page`):** `embed.js` (ab v0.31) sendet den Pfad der Seite als Steuerfeld `_page`, nur den Pfad, ohne Query und `#`. Formulare ohne JavaScript können ihn selbst mitgeben: `<input type="hidden" name="_page" value="/jobs">`. Volle URLs kürzt der Server auf den Pfad.

**E2E:** Der Server sieht nur die unverschlüsselt freigegebenen Felder (`e2ePlainFields`) und die Meta-Felder. Bedingungen und Filter auf andere Felder lehnt die API ab (`400 condition_field_encrypted`). Werden Freigaben später zurückgenommen, bleiben bestehende Regeln gespeichert, greifen aber nicht mehr: `conditionHidden` bzw. `hiddenFields` nennt die betroffenen Felder, dazu der Hinweis `condition_field_encrypted`.

**Vorlagen:** `template: { "subject": "Anfrage von {{name}}", "body": "{{nachricht}}\n\n{{fields}}" }` (Betreff max. 200, Text max. 4000 Zeichen). Platzhalter: `{{feldname}}`, `{{form}}`, `{{subject}}` (Betreff des Absenders), `{{time}}`, `{{origin}}`, `{{page}}` (Pfad der Seite), `{{country}}`, `{{id}}`, `{{fields}}` (alle Felder). Vorlagen sind reiner Text, jeder Kanal escaped selbst. Bei E2E werden nicht freigegebene Felder zu „🔒“. Webhooks bekommen weiterhin alle Daten strukturiert. Ungültig: `400 invalid_template`.

Kanal und Ersatzkanal müssen dem Besitzer des Formulars gehören.

### Filter

Filter laufen vor den Routen und entscheiden über die ganze Einsendung. Die erste passende Regel gewinnt. Gesetzt über `PATCH /api/forms/:id` mit der vollständigen Liste (`[]` = keine), höchstens 10:

```json
{ "filters": [
    { "label": "Werbung", "action": "drop",
      "condition": { "match": "any", "rules": [{ "field": "$any", "op": "contains_word", "value": "casino, viagra" }] } },
    { "action": "spam",
      "condition": { "rules": [{ "field": "email", "op": "ends_with", "value": ".ru" }] } } ] }
```

- `drop`: still verwerfen. Der Absender bekommt die normale Erfolgsantwort, gespeichert und zugestellt wird nichts (auch keine Dateien). Gezählt als `filtered`.
- `spam`: zustellen, aber markiert: Titel bzw. Betreff mit „[Spam?]“, im Webhook `meta.spam: true`. Routen können mit `$spam` darauf reagieren, z. B. Spam nur per E-Mail statt in Telegram.
- Bedingungen wie bei Routen, aber ohne „sonst“. Ungültig: `400 invalid_filters`.
- Die Antwort enthält pro Filter zusätzlich `conditionText`, `actionText` und `hiddenFields`.

### Spam-Score

`{ "spam": { "mode": "mark", "threshold": 5 } }` mit `mode` `off` (Standard), `mark` (wie Filter-Aktion `spam`, im Webhook zusätzlich `meta.spamScore`) oder `drop` (still verwerfen, gezählt als `spam`). `threshold`: ganze Zahl von 1 bis 20. Ungültig: `400 invalid_spam`.

Der Score läuft nach den Filtern und nur, wenn kein Filter gegriffen hat. Punkte:

| Merkmal | Punkte |
|---|---|
| Links im Text | 1 Link +1, 2 Links +2, ab 3 Links +4 |
| Link-Markup (`[url=…]`, `<a href=…>`) | +3 |
| Längster Text ist fast nur ein Link | +2 |
| Spam-Wörter (z. B. „SEO services“, „backlinks“, „casino“, „crypto“), ganze Wörter | +2 je Wort, höchstens +6 |
| Wegwerf-Adresse (z. B. mailinator.com, yopmail.com) als Antwortadresse oder im Text | +3 |
| Mindestens 20 Buchstaben, davon über 70 % groß | +2 |
| Link im Namensfeld | +3 |

Bei E2E zählen nur die unverschlüsselten Felder und die Antwortadresse.

### Regeln ausprobieren

`POST /api/forms/:id/rules/test` mit `{ "fields": { "betreff": "Rechnung" }, "page": "/jobs/x", "origin": "https://example.com", "country": "DE" }` (alles optional). Nichts wird zugestellt. Antwort: `filter` (greifender Filter oder `null`), `spam`, `spamScore` (`score`, `threshold`, `mode`, `verdict`: `mark`/`drop`/`null`, `reasons[]` mit `code`, `text`, `points`, `detail`), `routes[]` mit `matched` und `delivered` (unbestätigte Kanäle werden nie beliefert) und `ignoredFields` (bei E2E verschlüsselte Felder, die der Server nicht sehen würde).

### Öffentliche Schlüssel (E2E)

| Methode | Pfad | Body |
|---|---|---|
| `POST` | `/api/forms/:id/keys` | `alg` (`pgp` oder `hpke-x25519-aes256gcm`, Standard `pgp`), `publicKey`, optional `label`, `enableE2e: true` (nur PGP) |
| `PATCH` | `/api/forms/:id/keys/:keyId` | `active`, `label` |
| `DELETE` | `/api/forms/:id/keys/:keyId` | |

Der Server berechnet den Fingerprint selbst und lehnt private Schlüssel ab. Die Antwort enthält `fingerprint` für `data-fingerprint` im HTML.

- **PGP:** `publicKey` ASCII-armored, Fingerprint nach OpenPGP v4 (SHA-1) bzw. v6 (SHA-256).
- **Web-Modus (HPKE):** `publicKey` sind 32 Byte X25519 als base64url (43 Zeichen). Fingerprint = SHA-256 des Schlüssels, 64 Hex-Zeichen. Das Dashboard erzeugt das Paar im Browser, der private Schlüssel kommt nie zum Server.

`e2eMode` eines Formulars verlangt einen aktiven Schlüssel der passenden Art. Der letzte aktive Schlüssel des eingeschalteten Modus lässt sich nicht deaktivieren oder löschen (`409 e2e_needs_key`). `GET /api/me` meldet unter `features.hpke`, ob der Server den Web-Modus schon annimmt.

## Kanäle

| Methode | Pfad | Body |
|---|---|---|
| `GET` | `/api/channels` | Admins: alle (Filter `?user=<id>`), sonst die eigenen |
| `POST` | `/api/channels` | `type`, `label`, `config` (siehe [setup.md](setup.md#kanäle-im-detail)), optional `userId` |
| `GET` | `/api/channels/:id` | |
| `PATCH` | `/api/channels/:id` | `label` und/oder `config` (komplett neu) |
| `DELETE` | `/api/channels/:id` | entfernt auch die Routen zu diesem Kanal |
| `POST` | `/api/channels/:id/test` | Testnachricht, Antwort `{ "result": { "delivered": true, "error": null } }` |

**Konfigurationen sind write-only.** Sie werden verschlüsselt gespeichert und nie wieder ausgeliefert. Stattdessen gibt es `hint` (z. B. `du…@sendseal.de`, `hooks.slack.com/…`) und `configOk` (`false`, wenn sie sich nicht mehr entschlüsseln lässt, etwa nach einem Wechsel von `SECRETS_KEY`).

Ab v0.42 zusätzlich `health`: `null`, solange der Kanal nie ausgefallen ist, sonst `{ failCount, lastError, lastFailedAt, lastOkAt, alertedAt }`. `failCount` zählt endgültige Fehlschläge in Folge. Eine erfolgreiche Zustellung (auch eine Testnachricht) setzt ihn auf 0.

## Fehlgeschlagene Zustellungen

| Methode | Pfad | Body |
|---|---|---|
| `GET` | `/api/failures` | optional `?formId=`; Admins sehen alle, sonst die der eigenen Formulare; neueste 200 |
| `POST` | `/api/failures/:id/resend` | aufbewahrte Nachricht erneut an den Kanal (mit der Vorlage der Route) → `{ result: { delivered, error }, failure }` |
| `DELETE` | `/api/failures/:id` | Eintrag samt aufbewahrter Nachricht löschen |

Ein Eintrag entsteht, wenn ein Kanal eine Nachricht auch nach allen Wiederholungen und dem Ersatzkanal nicht annimmt. Ohne Queue gibt es einen schnellen Wiederholungsversuch. Felder: `id`, `formId`, `formName`, `channel` (`id`, `type`, `label`; `id` ist `null`, wenn der Kanal gelöscht wurde), `submissionId`, `error`, `attempts`, `failedAt`, `resentAt`, `resendable`, `expiresAt`. Inhalte gibt die API nie heraus.

`resend` geht nur, solange die Nachricht aufbewahrt ist (siehe Einstellungen). Fehler: `410 payload_gone`, `409 already_resent`, `409 channel_gone`, `409 channel_unverified`. Nach erfolgreichem Senden wird die aufbewahrte Nachricht sofort gelöscht. Metadaten bleiben 30 Tage, dann löscht der tägliche Cron sie.

## Statistik

`GET /api/stats?days=30` (`7`, `30`, `90`, `365`; optional `&formId=`). Admins sehen alle Formulare, sonst die eigenen. Antwort:

```json
{ "stats": { "from": "2026-11-21", "to": "2026-12-20",
    "totals": { "received": 99, "delivered": 95, "failed": 4, "spam": 13, "filtered": 0, "rejected": 0, "unrouted": 0 },
    "days": [{ "day": "2026-11-21", "received": 4, "delivered": 4, … }],
    "forms": [{ "formId": "…", "formName": "Kontakt", "received": 99, … }] } }
```

`days` enthält jeden Tag des Zeitraums (UTC), auch leere. `delivered` und `failed` zählen pro Kanal. Ohne Migration 0009: `503 schema_behind`.

## Einstellungen (nur Admins)

| Methode | Pfad | Body |
|---|---|---|
| `GET` | `/api/settings` | → `{ settings: { alertChannelId, failureRetentionHours, alertThreshold, reportChannelId } }` |
| `PUT` | `/api/settings` | beliebige der Werte |
| `POST` | `/api/settings/alert-test` | Testalarm → `{ delivered }`; ohne Alarm-Kanal `409 no_alert_channel` |
| `POST` | `/api/settings/report-test` | Monatsbericht für den laufenden Monat → `{ delivered }`; ohne Berichts-Kanal `409 no_report_channel` |

- `alertChannelId`: bestätigter Kanal für Alarme oder `null`. Alarm geht raus, wenn ein Kanal `alertThreshold` (1–20, Standard 3) Fehlschläge in Folge hat, bei Konfigurationsfehlern (`config_invalid`, `config_decrypt_failed`, `not_configured`) sofort. Höchstens einmal pro Kanal und Tag. Inhalt: Kanalname, Fehler, Anzahl, Formular, Link zum Dashboard – nie die Nachricht selbst.
- `reportChannelId` (ab v0.43): bestätigter Kanal für den Monatsbericht am 1. jedes Monats oder `null`.
- `failureRetentionHours`: 0 (Standard, nichts aufbewahrt) bis 168. Fehlgeschlagene Nachrichten liegen so lange mit `SECRETS_KEY` verschlüsselt in D1, damit man sie erneut senden kann. `0` löscht sofort alle aufbewahrten Nachrichten.

## Konfiguration als Datei

Ab v0.44. Dieselbe Datei verarbeitet auch die CLI (`config:export`, `config:apply`, siehe [Einrichtung](setup.md#13-konfiguration-als-datei)).

| Methode | Pfad | Body / Antwort |
|---|---|---|
| `GET` | `/api/config/export?secrets=encrypted` | die Datei selbst (`Content-Disposition: attachment`); `secrets=none` ohne Zugangsdaten; Admins: `&user=<id>` |
| `POST` | `/api/config/import` | `{ file, dryRun?: true, userId? }` → `{ dryRun, applied, summary, missingConfig, warnings, statements }` |

```json
{ "sendseal": "config", "version": 1, "exportedAt": "…", "app": "0.44.0",
  "channels": [{ "id": "ch_…", "type": "email", "label": "Team", "configEncrypted": "…" }],
  "forms": [{ "id": "…", "name": "Kontakt", "isActive": true, "redirectUrl": null, "allowedOrigins": ["https://example.com"],
              "turnstileRequired": false, "e2eMode": "off", "e2ePlainFields": [], "files": null, "ui": null,
              "filters": [], "spam": null,
              "keys": [{ "id": "k_…", "alg": "pgp", "publicKey": "-----BEGIN PGP PUBLIC KEY BLOCK-----…", "label": null, "active": true }],
              "routes": [{ "channel": "ch_…", "fallback": null, "condition": null, "template": null }] }],
  "settings": { "alertChannelId": null, "reportChannelId": null, "failureRetentionHours": 0, "alertThreshold": 3 } }
```

- **Kanäle:** `config` (Klartext, wird geprüft und verschlüsselt), `configEncrypted` (nur mit demselben `SECRETS_KEY` lesbar) oder keins von beiden: dann bleibt die Konfiguration eines vorhandenen Kanals erhalten. Für neue Kanäle ohne lesbare Zugangsdaten (Export ohne Zugangsdaten oder mit einem anderen `SECRETS_KEY`) meldet der Probelauf `missingConfig: [{ id, type, label, reason: "none" | "other_key" }]`. Das Dashboard fragt sie dann ab und schickt sie als `config` mit. Ohne sie lehnt der echte Import ab. Die API exportiert nie Klartext, das kann nur die CLI.
- **Import = Upsert nach ID:** neue Objekte werden angelegt, vorhandene überschrieben, nichts anderes gelöscht. Routen und Schlüssel eines Formulars aus der Datei gelten danach genau so, wie sie in der Datei stehen. Schlüssel-IDs (= `kid`) bleiben erhalten, außer sie sind schon an ein anderes Formular vergeben.
- **Besitz:** Alles gehört danach dem angemeldeten Benutzer (Admins: `userId`). IDs eines anderen Benutzers → Fehler. `settings` übernimmt nur ein Admin.
- **Atomar:** ein D1-Batch, entweder alles oder nichts. Fehler: `400 invalid_config_file` mit Pfad, z. B. `forms[0] (abc…).routes[1]: Kanal ch_… nicht gefunden`. Höchstens 2 MB.
- **Free-Plan:** Ein Worker-Aufruf darf dort nur etwa 50 Datenbank-Abfragen machen. Große Importe (viele Formulare) besser mit der CLI einspielen, die läuft nicht durch den Worker.

## Update-Hinweis (nur Admins)

`GET /api/update` (ab v0.45) → `{ update: { current, latest, newer, changelogUrl, checkedAt, error } }` oder `{ update: null }`, wenn die Prüfung mit `UPDATE_CHECK = "off"` abgeschaltet ist. Das Ergebnis stammt aus KV (täglicher Cron, höchstens 12 Stunden alt). `error` ist z. B. `http_404` (privates Repository) oder `network_error`. Dann ist `newer` immer `false`.

Ab v0.49 enthält die Antwort zusätzlich `autoUpdate: { configured, invalid, enabled, last }` für automatische Updates per Deploy Hook ([setup.md, Abschnitt 14](setup.md#automatisch-installation-ohne-rechner)). `configured` heißt: Das Secret `UPDATE_DEPLOY_HOOK` ist eine Deploy-Hook-Adresse von Workers Builds. `invalid` heißt: Es ist gesetzt, aber keine solche Adresse. `enabled` heißt: Der Cron installiert nachts selbst, außer bei `AUTO_UPDATE = "off"`. `last` ist der letzte Versuch `{ version, at, by: "cron" | "admin", buildUuid, error }` oder `null`.

`POST /api/update/install` startet den Build für die neueste Version sofort → `{ attempt }`. Fehler: `409 already_current` (es läuft schon die neueste Version), `409 no_deploy_hook` (kein Deploy Hook hinterlegt), `502 deploy_hook_failed`.

## Telegram per Deep-Link

| Methode | Pfad | Body |
|---|---|---|
| `POST` | `/api/telegram/links` | optional `label`, `userId` (nur Admins) → `{ token, url, groupUrl, botUsername, expiresAt, webhook }` |
| `GET` | `/api/telegram/links/:token` | `{ status: "pending" \| "linked" \| "expired", channelId }` |

Der Link ist 15 Minuten gültig und nur einmal benutzbar. Tippt jemand im Bot-Chat auf „Start“, schickt Telegram `/start <token>` an `POST /telegram/webhook` (geschützt mit `X-Telegram-Bot-Api-Secret-Token`, abgeleitet aus `SECRETS_KEY`). Daraufhin wird ein Telegram-Kanal mit dieser Chat-ID angelegt. Fehler: `telegram_not_configured` (503), `telegram_needs_https` (400), `telegram_unavailable` (502).

## Benutzer (nur Admins)

| Methode | Pfad | Body |
|---|---|---|
| `GET` | `/api/users` | |
| `POST` | `/api/users` | `email`, optional `role` (`admin`/`user`) |
| `PATCH` | `/api/users/:id` | `role` |
| `DELETE` | `/api/users/:id` | löscht auch Formulare, Kanäle und Schlüssel des Benutzers |

Sich selbst löschen oder herabstufen geht nicht, damit man sich nicht aussperrt.

## API-Schlüssel

Verwaltet nur über die Admin-API bzw. im Dashboard unter **API-Schlüssel** – immer die eigenen. Ein API-Schlüssel kann keine Schlüssel anlegen.

| Methode | Pfad | Body |
|---|---|---|
| `GET` | `/api/keys` | → `{ keys: [{ id, name, prefix, scope, expiresAt, lastUsedAt, createdAt, expired }] }` |
| `POST` | `/api/keys` | `name`, `scope` (`read`/`write`), `expiresInDays` (1–3650 oder `null` = unbegrenzt) → `{ key, apiKey }` |
| `DELETE` | `/api/keys/:id` | widerruft sofort |

`key` (Format `ssk_` + 32 Zeichen) steht **nur** in der Antwort auf `POST`. Gespeichert wird nur der SHA-256-Hash, angezeigt danach nur die ersten 12 Zeichen (`prefix`).

## REST-API (`/v1`)

Für n8n, Zapier-Ersatz, CI oder eigene Skripte. Der Server prüft den Schlüssel selbst, Cloudflare Access braucht es dafür nicht. **Wichtig:** Liegt eine Access-Application auf der ganzen Domain, `/v1` dort ausnehmen (Access schützt nur die Pfade `api` und `admin`, siehe [Setup](setup.md#11-dashboard-und-admin-api-cloudflare-access)).

- **Anmeldung:** `Authorization: Bearer ssk_…`
- **Rechte:** wie der Benutzer, dem der Schlüssel gehört (Admin oder Benutzer, fremde Objekte → `404`). Zusätzlich `read` = nur `GET`, `write` = alles.
- **Format:** wie oben, ändernde Requests brauchen `Content-Type: application/json`. Keine Origin-Prüfung und keine CORS-Header: gedacht für Server, nicht für Browser – den Schlüssel nie in eine Webseite einbauen.
- **Grenze:** 120 Anfragen pro Minute und Schlüssel (Binding `RL_API`).
- **Nachrichten** lassen sich nicht abrufen – SendSeal speichert keine.

| Pfad | entspricht |
|---|---|
| `GET /v1/me` | Benutzer, `scope` des Schlüssels, Version |
| `/v1/forms…` | [Formulare](#formulare) inkl. `/routes` und `/keys` |
| `/v1/channels…` | [Kanäle](#kanäle) inkl. `POST /:id/test` |

Benutzer, Telegram-Links und API-Schlüssel gibt es unter `/v1` bewusst nicht.

```bash
export SENDSEAL_API_KEY=ssk_…
```

```bash
curl -s https://f.sendseal.de/v1/forms -H "authorization: Bearer $SENDSEAL_API_KEY"
```

```bash
curl -s -X POST https://f.sendseal.de/v1/forms \
  -H "authorization: Bearer $SENDSEAL_API_KEY" -H 'content-type: application/json' \
  -d '{"name":"Kontakt","allowedOrigins":["https://example.com"]}'
```

```bash
curl -s -X POST https://f.sendseal.de/v1/channels/<kanal-id>/test -H "authorization: Bearer $SENDSEAL_API_KEY"
```

## Lokal ausprobieren

In `apps/backend/.dev.vars` `DEV_ADMIN_EMAIL` auf einen vorhandenen Benutzer setzen. Das ersetzt Access, aber nur bei `ENVIRONMENT=development`. Mit dem Header `X-SendSeal-Dev-User: andere@adresse` lässt sich ein anderer Benutzer simulieren.

```bash
curl -s localhost:8787/api/me
```

```bash
curl -s -X POST localhost:8787/api/forms -H 'content-type: application/json' -d '{"name":"Kontakt","allowedOrigins":["https://example.com"]}'
```
