# Changelog

Alle Änderungen pro Version. Format angelehnt an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung laut [Spezifikation](docs/anforderungen.md#-6-release---versionierungs-regeln).

## [0.52.2] – 2026-12-22

### Hinzugefügt

- **Lizenz:** SendSeal steht unter der GNU AGPL, Version 3 (`AGPL-3.0-only`).
- Anleitung für die Installation mit einem vorhandenen Repository, ohne dass der Deploy-Button ein neues anlegt.

### Behoben

- **Anleitung zum E-Mail-Versand:** Email Routing lässt sich nicht nur für eine Subdomain einschalten, es gilt immer für die Hauptdomain. Die Anleitung nutzt jetzt **Email Sending**, das für eine einzelne Subdomain eingerichtet wird und das normale Postfach nicht berührt. Bestehende Installationen mit Email Routing verschicken weiter wie bisher.
- **Mail-Vorschau:** Cloudflare speichert bei neuen Versand-Domains verschickte Mails rund sieben Tage. Die Anleitung sagt jetzt, wo man das ausschaltet.

### Geändert

- Lehnt Cloudflare eine Mail ab, nennt das Dashboard den Grund: Absender-Domain nicht eingerichtet, Empfänger nicht bestätigt oder Adresse gesperrt. Solche Fehler werden nicht mehr wiederholt.

## [0.52.1] – 2026-12-22

### Geändert

- Das Repository heißt jetzt `pilotofpackets/sendseal` und ist öffentlich. Deploy-Button, Update-Quelle, Bootstrap und Anleitung zeigen auf den neuen Namen. Alte Adressen leitet GitHub weiter.

## [0.52.0] – 2026-12-22

**Bitte den Einbinde-Code von E2E-Formularen neu kopieren** (Dashboard → Formular → Einbinden). Wer eine festgeschriebene Version einbindet (`/v/0.51.0/embed.js` und älter), bekommt die ersten beiden Korrekturen sonst nicht.

### Sicherheit

- **E2E-Formulare senden nie mehr Klartext.** Bisher schickte `embed.js` alle Eingaben unverschlüsselt ab, wenn der Schlüssel nicht abrufbar war (z. B. Netzfehler). Der Server lehnte die Nachricht ab, der Klartext war aber schon übertragen. Jetzt gibt es einen zweiten Versuch, danach eine Fehlermeldung, und die Eingaben bleiben stehen. Mit `data-fingerprint` wird auch dann nichts gesendet, wenn der Server „E2E aus“ meldet.
- Einbinde-Code für E2E-Formulare mit `method="dialog"`. Konnte `embed.js` nicht laden, hängte der Browser die Eingaben bisher im Klartext an die Adresse der Webseite an.
- Rate Limit: Ein einzelner Absender kann das Kontingent eines Formulars nicht mehr aufbrauchen. IPv6 zählt pro Anschluss (/64) statt pro Adresse.
- Kanäle: Interne Adressen sind jetzt auch bei Slack-kompatiblen Webhooks gesperrt, und zwar in jeder Schreibweise (`127.1`, `::7f00:1`, NAT64, 6to4).
- Spam-Score: Eine lange Nachricht ohne `@` kostete fast eine Sekunde Rechenzeit.
- Dateinamen: Zeichen für die Schreibrichtung werden entfernt, weil sie eine andere Dateiendung vortäuschen können.
- Strengere Header für Antwortseiten, `embed.js` und das Versionsverzeichnis.

### Behoben

- `pnpm cli keygen` überschrieb einen vorhandenen privaten Schlüssel ohne Rückfrage. Jetzt bricht es ab.
- `pnpm cli config:export --secrets plain` setzt die Dateirechte auch dann auf „nur Besitzer“, wenn die Datei schon existiert.
- Gehostete Formularseite mit Origin-Liste und Turnstile (also auch jedes E2E-Formular) wurde immer abgelehnt.
- Download von Anhängen mit sehr langem Namen und Emoji an der Schnittstelle schlug fehl.

### Geändert

- Einbinde-Code ohne E2E enthält `action` und `method="POST"` und funktioniert damit auch ohne JavaScript.
- Deaktivierte Formulare melden sich bei der Schlüsselabfrage als deaktiviert statt als nicht vorhanden.

## [0.51.0] – 2026-12-22

### Sicherheit

- **pnpm 12.30.1** statt 10.28.0. Für die alte Version sind 23 Sicherheitslücken bekannt, etwa die Hälfte davon schwer. `pnpm audit` meldet sie nicht, weil es den Paketmanager selbst nicht prüft. pnpm läuft auch im Build jeder Installation ohne Rechner.
- Hono 5.0.5 mit mehreren Sicherheitskorrekturen. Die betroffenen Teile (signierte Cookies, Method-Override, JSX) nutzt SendSeal nicht.
- Pakete dürfen beim Installieren keinen eigenen Code mehr ausführen, neue Versionen werden erst nach einem Tag übernommen, Unterabhängigkeiten kommen nur aus der Registry (`pnpm-workspace.yaml`).
- Installation ohne Rechner: Installations- und Build-Schritt sehen die Cloudflare-Zugangsdaten nicht mehr, nur der Deploy selbst. Der Ersatzweg über `npx` nutzt die festgelegte pnpm-Version statt der jeweils neuesten.
- CI: Actions auf aktuelle Versionen gebracht und auf Commits festgelegt, nur Leserechte. Tests und `pnpm audit` laufen mit. Der Start bleibt manuell.
- `.gitignore`: private Schlüssel, Schlüssel-Sicherungen und Konfigurations-Exporte.

### Geändert

- Svelte 5.63, Vite 8.4.5, Kompatibilitätsdatum `2026-12-15`, Node.js 24 als empfohlene Version (22 geht weiterhin).
- TypeScript bleibt bei 6.0.3: `typescript-eslint` unterstützt TypeScript 7 noch nicht.

## [0.50.1] – 2026-12-20

### Geändert

- `IMPRESSUM.md` ist jetzt eine Vorlage mit Platzhaltern, ohne persönliche Angaben. Das Impressum einer Installation wird bei der Installation gesetzt (Einrichtungsseite des Deploy-Buttons oder `pnpm cli setup`).

## [0.50.0] – 2026-12-20

### Dokumentation

- [Installation](docs/installation.md) neu: **ohne Rechner, ganz im Browser**, in neun Schritten. Konten und Domain, Email Routing, Deploy-Button mit den Feldern der Einrichtungsseite, eigene Domain, Access, automatische Updates, Turnstile, erstes Formular, Livegang. Dazu eine Übersicht, was wo steht (`wrangler.jsonc` im Repository oder Secrets in Cloudflare), Hinweise für Dienstleister (eigener, geprüfter Fork) und Fehler beim Build. Der Weg mit Terminal steht als Alternative darunter.
- README: Installation zuerst ohne Rechner.

### Neu

- Dashboard: Admins sehen einen Hinweis, wenn der `SECRETS_KEY` fehlt oder ungültig ist oder kein Impressum hinterlegt ist. In der Cloud bricht der Deploy daran nicht ab. `GET /api/me` liefert dafür `setup`.

## [0.49.0] – 2026-12-20

### Neu

- **Automatische Updates** für Installationen ohne Rechner. Ist ein Deploy Hook von Workers Builds als Secret `UPDATE_DEPLOY_HOOK` hinterlegt, startet der tägliche Cron bei einer neuen Version einen Build. Der installiert sie samt Datenbank-Migrationen. Je Version gibt es höchstens alle 20 Stunden einen Versuch. `AUTO_UPDATE = "off"` schaltet das ab.
- Dashboard: Der Update-Hinweis zeigt den Stand (automatisch geplant, läuft, fehlgeschlagen, ausgeschaltet) und hat den Knopf **Jetzt installieren**.
- Admin-API: `GET /api/update` liefert zusätzlich `autoUpdate`, neu ist `POST /api/update/install`.

### Update-Hinweis

- Ohne Rechner: Deploy Hook anlegen und als Secret `UPDATE_DEPLOY_HOOK` eintragen ([setup.md, Abschnitt 14](docs/setup.md#automatisch-installation-ohne-rechner)).

## [0.48.0] – 2026-12-20

### Neu

- **Installation ohne Rechner.** Der Deploy-Button kopiert den neuen Ordner `deploy/` als Repository ins GitHub-Konto des Kunden. Cloudflare Workers Builds deployt dann bei jedem Build die neueste SendSeal-Version. Im Repository des Kunden stehen nur seine Einstellungen (`wrangler.jsonc`) und ein kleines Startskript, kein Code. Ein Update ändert dort deshalb nichts.
- `apps/backend/scripts/cloud-deploy.mjs` installiert, baut und deployt im Build und spielt die Migrationen ein. `cloud-config.mjs` erzeugt die Wrangler-Konfiguration aus der Vorlage und den Einstellungen: Ressourcennamen nach dem Worker-Namen, `keep_vars`, eigene Domains bleiben im Dashboard.
- `SECRETS_KEY` darf ein zufälliges Passwort mit mindestens 32 Zeichen sein, z. B. aus dem Passwort-Manager. Der Schlüssel wird per HKDF abgeleitet. Bisherige Schlüssel (32 Byte base64url) funktionieren unverändert.

### Geändert

- Impressum: Die Anschrift darf auch mit `|` getrennt werden, für einzeilige Eingabefelder.
- `deploy.mjs`: neue Umgebungsvariablen `SENDSEAL_WRANGLER_CONFIG` und `SENDSEAL_CLOUD`. In der Cloud führt ein fehlendes Impressum nur zu einer Warnung, damit Updates nie daran scheitern.

## [0.47.1] – 2026-12-20

### Dokumentation

- [Installation](docs/installation.md) neu: von Grund auf, also vom leeren Rechner und ohne Cloudflare-Konto bis zum Livegang. Mit Werkzeugen (Node, pnpm), Domain zu Cloudflare umziehen, workers.dev-Subdomain, Impressum im Setup, Livegang-Checkliste, Betrieb (Updates, Sicherung) und einem Abschnitt zur Übergabe an Kunden. Die Fehlertabelle ist erweitert.

### Geändert

- `pnpm cli setup` schlägt beim erneuten Aufruf die bereits eingetragene eigene Domain vor, statt „leer: nur workers.dev“ anzuzeigen.

## [0.47.0] – 2026-12-20

### Geändert
- **Impressum gehört der Installation:** In der Vorlage `wrangler.toml` ist kein Impressum mehr vorbelegt. Die Angaben liegen als Worker-Secrets im eigenen Cloudflare-Konto und stehen nie im Repository.
- **`pnpm cli setup`** fragt Name oder Firma, Anschrift und E-Mail als Pflichtangaben ab (Land, englische E-Mail, Telefon und Fax optional) und lädt sie mit dem Deploy hoch. Ohne Terminal: `--imprint-name`, `--imprint-address`, `--imprint-email` usw., oder `--no-imprint`.
- **Der Deploy bricht ohne Impressum ab.** Wer bewusst keins braucht, setzt `IMPRINT = "off"`. Dann zeigt SendSeal auch keine Impressumsseite.

### Hinzugefügt
- **`pnpm cli imprint`:** Impressum ändern, ohne neu zu deployen. Leer gelassene optionale Felder werden auch online entfernt. `--off` schaltet das Impressum bewusst ab.

### Update-Hinweis
- Wer die Impressums-Angaben bisher in `wrangler.toml` stehen hatte: einmal `pnpm cli setup` ausführen. Die Werte werden als Vorschlag übernommen, als Secrets gespeichert und aus `wrangler.toml` entfernt. Variable und Secret mit gleichem Namen vertragen sich nicht.

## [0.46.0] – 2026-12-20

### Hinzugefügt
- **Import fragt nach fehlenden Zugangsdaten:** Stammt die Datei aus einem Export ohne Zugangsdaten oder aus einer Installation mit anderem `SECRETS_KEY`, zeigt der Probelauf für jeden neuen Kanal die passenden Felder, also dieselben wie beim Anlegen eines Kanals. Erst wenn alles ausgefüllt ist, wird übernommen. API: `missingConfig` in der Antwort des Probelaufs.

### Geändert
- **Dateiauswahl im Dashboard:** Statt des nativen „Datei auswählen“-Knopfs gibt es eine Fläche zum Hineinziehen oder Klicken. Sie gilt für den Import unter *Sicherung* und den PGP-Schlüssel-Upload.
- Vorhandene Kanäle mit Zugangsdaten, die zu einem anderen `SECRETS_KEY` gehören, behalten beim Import ihre bisherigen Zugangsdaten (mit Hinweis), statt den Import abzubrechen.

## [0.45.0] – 2026-12-20

### Hinzugefügt
- **Update-Hinweis im Dashboard:** Admins sehen, wenn eine neuere SendSeal-Version erschienen ist, mit Link zum Changelog und dem Befehl zum Aktualisieren. „Später“ blendet den Hinweis bis zur nächsten Version aus. API: `GET /api/update`.
- **`pnpm cli status`** zeigt ebenfalls, ob es eine neuere Version gibt.
- **Variable `UPDATE_CHECK`:** `off`, ein eigener Fork (`owner/repo`) oder eine eigene https-Quelle mit `{ "latest": "x.y.z" }`.

### Geändert
- Der tägliche Cron fragt die neueste Version ab und legt sie in KV ab, das Dashboard liest nur von dort. Quelle ist `manifest.json` im Hauptzweig über `raw.githubusercontent.com`, nicht die GitHub-API: deren Limit ohne Token gilt pro IP, und Worker teilen sich IPs. Fehler wie ein privates Repository oder keine Verbindung bleiben still.

## [0.44.0] – 2026-12-20

### Hinzugefügt
- **Konfiguration als Datei:** Formulare (mit Routen, Filtern, Spam-Score, Gestaltung und öffentlichen Schlüsseln), Kanäle und Systemeinstellungen als JSON exportieren und wieder einspielen. Die IDs bleiben erhalten, eingebundene Formulare laufen nach einem Umzug weiter. Einsendungen stehen nie in der Datei.
- **Dashboard → Sicherung:** Export mit verschlüsselten Zugangsdaten (gleicher `SECRETS_KEY`) oder ganz ohne (z. B. für Git). Import mit Probelauf: zuerst wird angezeigt, was neu angelegt und was überschrieben wird.
- **CLI:** `config:export --user E [--secrets encrypted|plain|none] [--out datei]` und `config:apply --user E --file datei [--dry-run] [--remote]`. Klartext-Export (für einen Umzug mit neuem Schlüssel) gibt es nur hier, die Datei bekommt die Rechte 600.
- **API:** `GET /api/config/export`, `POST /api/config/import` (`dryRun`). Der Import läuft als ein D1-Batch: entweder alles oder nichts. Fehler nennen den Pfad in der Datei.

### Geändert
- Die Prüfung öffentlicher Schlüssel (PGP und Web) liegt jetzt in `@sendseal/shared`, damit Worker und CLI dieselbe nutzen.

### Hinweis
- Import-Regel: Upsert nach ID, es wird nichts gelöscht, was nicht in der Datei steht. Für Formulare aus der Datei gelten Routen und Schlüssel danach genau wie in der Datei.
- Auf dem Workers-Free-Plan erlaubt ein Aufruf nur etwa 50 Datenbank-Abfragen. Große Importe daher mit der CLI einspielen.

## [0.43.0] – 2026-12-20

### Hinzugefügt
- **Statistik im Dashboard:** Summen, Eingänge pro Tag (Säulen mit Tooltip, auch als Tabelle) und eine Tabelle pro Formular für 7, 30, 90 oder 365 Tage. API: `GET /api/stats`.
- **Tageszähler in D1** (`daily_stats`): pro Formular, Tag und Ereignis, ohne Inhalte. Sie werden im Hintergrund geschrieben (`waitUntil`) und verzögern keine Antwort. Aufbewahrung 400 Tage, Zähler gelöschter Formulare entfernt der Cron.
- **Monatsbericht:** Am 1. jedes Monats geht an einen einstellbaren Berichts-Kanal pro Formular, was im Vormonat eingegangen, zugestellt, fehlgeschlagen und Spam war. Offene Fehlschläge stehen dabei. Er wird höchstens einmal pro Monat verschickt. „Bericht jetzt senden“ schickt den laufenden Monat; API `POST /api/settings/report-test`, Einstellung `reportChannelId`.

### Geändert
- Der tägliche Cron räumt jetzt auch Fehlschläge und Zähler auf und protokolliert seinen Lauf (`cron`).

### Update-Hinweis
- **Migration `0009_daily_stats.sql`**. `pnpm --filter @sendseal/backend run deploy` spielt sie automatisch ein. Die Zählung beginnt mit dem Update; ältere Zahlen gibt es nur in Analytics Engine.

## [0.42.0] – 2026-12-20

### Hinzugefügt
- **Fehlgeschlagene Zustellungen** (Dashboard → Zustellung, API `/api/failures`): Nachrichten, die ein Kanal nach allen Wiederholungen und dem Ersatzkanal nicht angenommen hat. Angezeigt werden Formular, Kanal, Fehler, Versuche und Zeitpunkt, nie Inhalte. Einträge lassen sich entfernen.
- **Erneut senden:** Nur wenn ein Admin die Aufbewahrung einschaltet (24 Stunden bis 7 Tage, Standard aus). Die Nachricht liegt dann mit `SECRETS_KEY` verschlüsselt in D1 und wird nach dem erneuten Senden bzw. nach Ablauf gelöscht (täglicher Cron).
- **Kanal-Alarm:** Ein Alarm-Kanal meldet, wenn ein Kanal ausfällt. Das passiert ab einer einstellbaren Zahl von Fehlschlägen in Folge (Standard 3), bei Konfigurationsfehlern sofort, höchstens einmal pro Tag und Kanal. Der Alarm enthält nur Metadaten. Dazu gibt es einen „Testalarm senden“.
- **Kanal-Zustand:** `health` in `/api/channels`. Die Kanal-Liste zeigt Fehlschläge in Folge und ob ein Alarm verschickt wurde. Eine erfolgreiche Zustellung oder ein Test setzt den Zustand zurück.
- Einstellungen für Admins: `GET/PUT /api/settings`, `POST /api/settings/alert-test`.

### Geändert
- Endgültig fehlgeschlagene Jobs gehen nicht mehr in die Dead-Letter-Queue, sondern werden festgehalten. Die DLQ bleibt für unerwartete Abbrüche und hält diese ebenfalls fest.

### Update-Hinweis
- **Migration `0008_delivery_failures.sql`** (Tabellen `delivery_failures`, `channel_health`, `settings`). `pnpm --filter @sendseal/backend run deploy` spielt sie automatisch ein.
- Ohne Einstellungen ändert sich für Besucher nichts. Aufbewahrung ist aus, Alarm ebenfalls.
- Wer die Aufbewahrung einschaltet, ergänzt die Datenschutzerklärung (Baustein in `docs/datenschutz.md`).

## [0.41.0] – 2026-12-20

### Hinzugefügt
- **Spam-Score pro Formular** (Dashboard → Regelwerk): Punkte für typische Spam-Merkmale. Dazu zählen mehrere Links, Link-Markup, eine Nachricht, die fast nur aus einem Link besteht, Spam-Wörter, Wegwerf-Adressen, Text fast nur in Großbuchstaben und Links im Namensfeld.
- Ab dem Schwellwert (1–20, Standard 5) wird die Nachricht als Spam markiert („[Spam?]“ im Betreff, Score in der Fußzeile, `meta.spamScore` im Webhook) oder still verworfen.
- Läuft nach den Filtern, ohne externe Dienste und ohne gespeicherte Daten. Bei E2E zählen nur die unverschlüsselten Felder.
- Der Probelauf im Regelwerk zeigt Score, Gründe und Ergebnis. API: `spam` in `PATCH /api/forms/:id`, `spamScore` im Ergebnis von `rules/test`.

### Update-Hinweis
- **Migration `0007_form_spam.sql`** (neue Spalte `forms.spam_settings`). `pnpm --filter @sendseal/backend run deploy` spielt sie automatisch ein; ohne sie zeigt das Dashboard den Hinweis „Datenbank nicht aktuell“.
- Vorhandene Formulare: Spam-Score aus, Verhalten unverändert.

## [0.40.0] – 2026-12-20

### Hinzugefügt
- **Fertige Formulare unter strenger Content-Security-Policy:** `data-css="link"` am Skript-Tag lädt das CSS als unveränderliche Datei `/v/widget-<hash>.css` mit SRI-Hash statt als `<style>`. Die Seite braucht dann kein `style-src 'unsafe-inline'` mehr, nur `style-src <SendSeal-Domain>`.
- `data-css="none"`: kein CSS einfügen, die Seite bindet `widget.css` selbst ein (zum Herunterladen unter `/widget.css`).
- Dashboard → Einbinden: Häkchen „Seite mit strenger Content-Security-Policy“ für Eingebettet, Pop-up und schwebenden Button. CLI: `snippet --strict-csp`.
- `embed-manifest.json` führt die CSS-Datei mit `integrity`.

### Behoben
- Das versteckte Honeypot-Feld von `embed.js` wurde per `style`-Attribut versteckt, das eine strenge CSP blockiert (das Feld war dann sichtbar). Jetzt per CSSOM, das CSP nicht einschränkt.

### Geändert
- Das CSS der fertigen Formulare liegt in `packages/embed/src/widget.css` und wird beim Bauen minifiziert.

### Update-Hinweis
- Keine Migration nötig. Ohne `data-css` verhält sich alles wie bisher. Für die neuen Optionen den Einbinde-Code neu kopieren (gepinnte Versionen ab v0.40.0).

## [0.39.0] – 2026-12-20

### Hinzugefügt
- **Mehrsprachige Formulare (Deutsch/Englisch):** neue Einstellung `ui.lang` (`auto`, `de`, `en`) unter Gestaltung im Dashboard, auf der Webseite überschreibbar mit `data-lang` bzw. `data-widget-lang`.
- „Automatisch“ richtet sich nach `<html lang>` der Webseite, sonst nach der Browsersprache. Die Formularseite und die Danke- und Fehlerseiten ohne JavaScript folgen der Accept-Language.
- Übersetzt werden Feldbeschriftungen, Datenschutz-Satz, Status- und Fehlermeldungen, Hinweis im Fuß und die Links zu Impressum und Datenschutz. Überschrift und Button nur, solange sie auf dem Standard stehen; eigene Texte bleiben unverändert.
- Auch beim eigenen Formular mit `embed.js` erscheinen Status- und Fehlermeldungen auf Englisch, wenn die Seite `lang="en"` hat.

### Geändert
- Texte für Besucher liegen gemeinsam in `@sendseal/shared` (`TEXTS`, `ERROR_TEXTS`). Nachrichten an Empfänger bleiben deutsch.
- Cache-Schlüssel der Formular-Konfiguration auf `form:v4:` angehoben.

### Update-Hinweis
- Keine Migration nötig. Vorhandene Formulare stehen auf „Automatisch“. Wer eine rein deutsche Seite mit englischsprachigen Besuchern hat und das nicht möchte, stellt „Deutsch“ ein.

## [0.38.0] – 2026-12-20

### Hinzugefügt
- **Mehrere Empfänger und CC** für die Kanäle E-Mail und E-Mail (SMTP): `to` und `cc` nehmen je bis zu 10 Adressen, im Dashboard mit Komma getrennt. Alle stehen sichtbar im Kopf der Mail.
- Über Email Routing geht die Nachricht an jede Adresse einzeln (jede muss bestätigt sein). Klappt es nur bei einem Teil, meldet der Kanal `email_partial` und wiederholt nicht, damit niemand sie doppelt bekommt.
- SMTP: ein `RCPT TO` pro Adresse

### Update-Hinweis
- Keine Migration nötig. Vorhandene Kanäle mit einer Adresse funktionieren unverändert.

## [0.37.0] – 2026-12-20

### Hinzugefügt
- **Kanal ntfy**: Push-Nachricht aufs Handy über ntfy.sh oder einen eigenen ntfy-Server. Titel, Markdown, Priorität (minimal bis dringend), optional Access-Token für geschützte Themen. Bei E2E-Formularen öffnet ein Tipp auf die Benachrichtigung den Link „Nachricht öffnen“.
- **Kanal Signal** über eine eigene [signal-cli-rest-api](https://github.com/bbernhard/signal-cli-rest-api): bis zu 10 Empfänger (Rufnummern oder Gruppen), optional mit Bearer-Token oder Cloudflare Access Service Token vor der Brücke. Anleitung in `docs/setup.md`.
- Unit-Tests für beide Kanäle, Datenschutz-Bausteine ergänzt

### Behoben
- Passwortfelder im Kanal-Editor (SMTP) hatten kein Styling

### Sicherheit
- Beide Kanäle nur über https und nicht an interne Hosts (SSRF-Schutz). Token und Secrets liegen wie jede Kanal-Konfiguration verschlüsselt in D1.

### Update-Hinweis
- Keine Migration nötig.

## [0.36.0] – 2026-12-20

### Hinzugefügt
- **Impressum** unter `/impressum` (Deutsch, maßgeblich) und `/imprint` (Englisch, mit Übersetzungshinweis). Angaben aus `IMPRINT_NAME`, `IMPRINT_ADDRESS`, `IMPRINT_COUNTRY`, `IMPRINT_EMAIL` (`IMPRINT_EMAIL_EN`), `IMPRINT_PHONE`, `IMPRINT_FAX` in `wrangler.toml`. Texte zu Haftung, Links, Urheberrecht und KI-Nutzung, Rechtsgrundlagen auf das DDG aktualisiert.
- Die Formularseite `/f/<id>` verlinkt Impressum und optional die Datenschutzerklärung (`PRIVACY_URL`, `PRIVACY_URL_EN`) in der Fußzeile, die Startseite `/` nennt beide Adressen.
- `pnpm cli setup` fragt die Impressumsangaben ab (`--imprint-name`, `--imprint-address`, `--imprint-email`, `--imprint-phone`).
- `IMPRESSUM.md` im Repository, Deutsch und Englisch.

### Update-Hinweis
- Keine Migration nötig. **Eigene Installationen** (Forks) ersetzen die `IMPRINT_*`-Angaben in `wrangler.toml` durch die eigenen oder entfernen `IMPRINT_NAME`.

## [0.35.0] – 2026-12-19

### Hinzugefügt
- **Installations-Anleitung** für Kunden (`docs/installation.md`): Cloudflare-Konto, Email Routing **nur auf einer Subdomain** (das normale Postfach bei Microsoft 365, Google & Co. bleibt unberührt), `pnpm cli setup`, Login über Cloudflare Access, erstes Formular, Checkliste vor dem Livegang, Updates und eine Tabelle zur Fehlerbehebung
- **Datenschutz-Textbausteine** (`docs/datenschutz.md`, keine Rechtsberatung): Übersicht, welche Daten wo und wie lange anfallen, dazu Bausteine für Kontaktformular, Cloudflare als Auftragsverarbeiter, Turnstile, Zustellwege je Kanal, Ende-zu-Ende-Verschlüsselung, Datei-Anhänge, den Kurzhinweis am Formular und Hinweise für Dienstleister
- `pnpm cli setup` verweist am Ende auf die Installations-Anleitung

### Geändert
- Meilenstein 4 (Auslieferung an Kunden) ist abgeschlossen. Offen bleibt nur die optionale Konfiguration per Datei.

### Update-Hinweis
- Keine Migration nötig.

## [0.34.0] – 2026-12-19

### Hinzugefügt
- **Hinweis im Dashboard**, wenn ein Update ohne Datenbank-Migrationen deployt wurde („Datenbank-Update fehlt", mit dem Befehl zum Nachholen). Ebenso, wenn die Datenbank neuer ist als der Server oder der Schema-Stand unbekannt ist. Nur für Admins.
- `GET /api/me` liefert `schema` (`state`, `current`, `expected`). Der Server kennt die neueste Migration, die er braucht, und vergleicht sie mit `d1_migrations`.
- **`pnpm cli status`** zeigt Version und offene Migrationen (lokal oder mit `--remote` auf Cloudflare)
- Anleitung: Update-Befehl, Sicherung mit `wrangler d1 export` vor größeren Updates, Time Travel
- Test: `EXPECTED_MIGRATION` muss zur neuesten Migrationsdatei passen, sonst schlägt `pnpm test` fehl

### Update-Hinweis
- Keine Migration nötig. Updates laufen ab jetzt mit `git pull && pnpm install && pnpm --filter @sendseal/backend run deploy` (Migrationen inklusive, seit v0.33).

## [0.33.0] – 2026-12-19

### Hinzugefügt
- **`pnpm cli setup`**: Installation im eigenen Cloudflare-Konto mit einem Befehl, gefahrlos wiederholbar. Prüft die Wrangler-Anmeldung, schreibt Absender, ersten Admin, eigene Domain, Cloudflare Access und optional R2 in `wrangler.toml` (Kommentare bleiben erhalten), erzeugt `SECRETS_KEY` nur, wenn der Worker noch keinen hat, und deployt. Ohne Flags fragt er nach; `--dry-run`, `--no-deploy`, `--yes`.
- **Automatische Ressourcen**: `wrangler.toml` enthält keine Platzhalter-IDs mehr, der erste Deploy legt D1, KV und Queues selbst an.
- **Deploy mit Migrationen** (`apps/backend/scripts/deploy.mjs`, `pnpm run deploy`): bei Updates erst Migrationen, dann Code; bei der Erstinstallation umgekehrt. Ein Update ist damit `git pull && pnpm install && pnpm --filter @sendseal/backend run deploy`.
- **„Deploy to Cloudflare"-Button** in der README (experimentell, braucht ein öffentliches Repository) mit den nötigen Build-Einstellungen in `docs/setup.md`
- `smtp` in der CLI-Hilfe, Tests für die `wrangler.toml`-Helfer

### Behoben
- Das CLI löschte nach Änderungen noch den alten Cache-Schlüssel `form:v1:`; Änderungen über das CLI wirkten dadurch erst nach Ablauf der Cache-TTL.
- Die `routes`-Vorlage stand am Ende von `wrangler.toml` und wäre einkommentiert zu `[observability]` gezählt worden.

### Sicherheit
- Dev-Login (`DEV_ADMIN_EMAIL`) und Turnstile-Testschlüssel wirken nur noch mit `ENVIRONMENT=development` **und** bei Aufrufen über `localhost`.
- Der neue `SECRETS_KEY` wird einmal angezeigt und nur über eine temporäre Datei (Rechte 0600) an Wrangler übergeben, die danach sofort gelöscht wird. Ein vorhandener Schlüssel wird nie überschrieben.
- `.dev.vars.example` enthält nur noch echte Secrets; die lokalen Schalter sind auskommentiert, damit Einrichtungs-Assistenten sie nicht als Secret anlegen.

### Update-Hinweis
- Keine Migration nötig. Wer `database_id` und die KV-`id` schon in `wrangler.toml` eingetragen hat, lässt sie stehen.
- Lokal: Ohne `database_id` legt Wrangler eine neue lokale Datenbank an. Einmal `pnpm --filter @sendseal/backend db:migrate:local` ausführen (die alten Daten liegen weiter unter `apps/backend/.wrangler/state/`). In `.dev.vars` muss `ENVIRONMENT=development` stehen.

## [0.32.0] – 2026-12-19

### Hinzugefügt
- **Kanal „E-Mail (SMTP)“** für einen eigenen Mailserver, optional und nicht Standard (Cloudflare Email Routing bleibt die Empfehlung). Versand über `cloudflare:sockets` mit **STARTTLS** (587) oder **TLS** (465), Anmeldung per AUTH PLAIN oder LOGIN, beliebige Empfänger ohne Bestätigung in Email Routing, eigener Absender. Gleiche Nachricht wie beim E-Mail-Kanal (Text und HTML, PGP-Block, Anhang-Links, Reply-To).
- Eigener **SMTP-Client ohne Abhängigkeiten** (`packages/channels/src/smtp.ts`) mit Dot-Stuffing, mehrzeiligen Antworten und Zeitlimit
- Dashboard: neuer Kanal-Typ mit Auswahl der Verschlüsselung und Passwortfeld; verständliche Fehlertexte (Anmeldung fehlgeschlagen, Empfänger abgelehnt, kein STARTTLS …)
- Unit-Tests für `@sendseal/channels` (SMTP-Ablauf, Fehlerfälle, Konfiguration)

### Sicherheit
- Nur verschlüsselte Verbindungen; Port 25 und interne Hosts werden abgelehnt (SSRF-Schutz). Unverschlüsselt nur gegen `localhost` und nur mit `ENVIRONMENT=development`.
- Zugangsdaten liegen wie jede Kanal-Konfiguration verschlüsselt in D1 und werden nie wieder ausgeliefert. Adressen mit Zeilenumbrüchen oder spitzen Klammern werden abgelehnt (keine SMTP-Befehls-Injection).
- Endgültige Fehler (5xx, falsches Passwort) werden nicht wiederholt, vorübergehende (4xx, Netzwerk, Zeitüberschreitung) laufen über die Queue-Retries.

### Update-Hinweis
- Keine Migration nötig.

## [0.31.0] – 2026-12-19

### Hinzugefügt
- **Regelwerk** (Dashboard-Karte *Regelwerk*): **Filter** pro Formular laufen vor den Kanälen und können eine Einsendung **verwerfen** (der Absender sieht „Danke“, nichts wird gespeichert oder zugestellt) oder **als Spam markieren** („[Spam?]“ im Titel, `meta.spam` im Webhook). Der erste passende Filter entscheidet, Reihenfolge per ↑/↓. API: `filters` an `PATCH /api/forms/:id`, Migration `0006_form_filters.sql`.
- Neue Vergleiche: **enthält das Wort** (ganze Wörter und Wortfolgen, Liste möglich), **ist eines von**, **passt auf** (Muster mit `*` und `?`, z. B. `/jobs/*`), dazu jeweils die Verneinung.
- Neue Felder für Regeln: **`$any`** (irgendein Feld), **`$page`** (Pfad der Seite mit dem Formular), **`$spam`** (von einem Filter markiert). Platzhalter `{{page}}` in Vorlagen, die Seite steht auch in der Fußzeile der Nachrichten.
- `embed.js` sendet den Pfad der Seite als Steuerfeld `_page` (nur der Pfad, ohne Query und `#`). Formulare ohne JavaScript können ihn als verstecktes Feld setzen.
- **Probelauf**: Beispielwerte eingeben und sehen, welcher Filter und welche Kanäle greifen, ohne Zustellung (`POST /api/forms/:id/rules/test`). Übersicht aller Regeln in Auswertungsreihenfolge.
- Statistik-Ereignis `filtered` (mit Filter-Nummer und Aktion)

### Geändert
- **E2E und Regeln:** Der Editor bietet bei E2E-Formularen nur noch sichtbare Felder an (Klartext-Freigaben und Meta-Felder). Die API lehnt Bedingungen und Filter auf verschlüsselte Felder mit `400 condition_field_encrypted` ab. Bestehende Regeln, deren Feld nicht mehr freigegeben ist, sind mit **„greift nicht“** markiert (`conditionHidden`, `hiddenFields`).
- Regel-Editor für Kanäle und Filter vereinheitlicht; Werte bis 500 Zeichen, Listen bis 30 Einträge.

### Sicherheit
- Muster und Wortsuche ohne reguläre Ausdrücke aus Nutzereingaben, Mustervergleich in linearer Zeit (kein ReDoS im Worker).
- Verworfene Einsendungen speichern auch keine Dateien in R2.

### Intern
- Formular-Cache-Schlüssel `form:v3:` (neues Feld `filters`)
- Tests der Shared-Pakete laufen mit einem kleinen Resolve-Hook direkt auf den TS-Quellen

### Update-Hinweis
- Migration `0006_form_filters.sql` anwenden. Für `$page` den neuen Einbinde-Code (embed.js v0.31.0) kopieren.

## [0.30.0] – 2026-12-19

### Hinzugefügt
- **Sieben Wege zum Einbinden**, im Dashboard unter *Formular → Einbinden*: eigenes Formular, **eingebettet** (`<div data-sendseal-form>`), **Pop-up** an einem beliebigen Button oder Link (`data-sendseal-open`, natives `<dialog>`), schwebender Button, **eigene Formularseite** `/f/<id>` mit **QR-Code** (SVG, im Browser erzeugt), **iframe** mit automatischer Höhe (`?embed=1`) und ohne JavaScript.
- **Gestaltung pro Formular** (Dashboard-Karte, API-Feld `ui`, Migration `0005_form_ui.sql`): Überschrift, Einleitung, Felder (Name, E-Mail, Telefon, Betreff, Nachricht, Datei-Anhang), Button-Text, Akzentfarbe, Text nach dem Absenden und optionaler Link zur Datenschutzerklärung mit Pflicht-Häkchen. Gilt für alle fertigen Formulare sofort, ohne den Code neu zu kopieren; einzelne Werte lassen sich per `data-*` überschreiben.
- `TURNSTILE_SITE_KEY` (öffentliche Variable): fertige Formulare und die Formularseite laden Turnstile damit selbst, der Site-Key muss in keinem Schnipsel mehr stehen. `GET /f/:id/key` liefert Gestaltung und Site-Key, `/api/me` zeigt `features.turnstileSiteKey`.
- Neue Hinweise `ui_file_without_uploads` und `turnstile_site_key_missing`

### Geändert
- `embed.js` erkennt fertige Formulare selbst und lädt den Formular-Baukasten (vorher nur Kontakt-Widget) nur bei Bedarf und mit festem SRI-Hash nach. Mehrere Varianten auf einer Seite sind möglich.

### Behoben
- Nach einem Update konnten zwischengespeicherte Formular-Konfigurationen ohne neue Felder aus KV gelesen werden. Der Cache-Schlüssel trägt jetzt eine Schemaversion (`form:v2:`), alte Einträge laufen über ihre TTL aus.

### Sicherheit
- Die Formularseite zeigt ausschließlich die gespeicherte Gestaltung, nie Inhalte aus der URL. Strenge CSP, iframe-Einbettung nur auf den erlaubten Origins (`frame-ancestors`), sonst gar nicht. Die Seite meldet dem einbettenden Fenster nur ihre Höhe.
- Datenschutz-Links nur mit `https://`, Farben nur als `#rrggbb`; alle Texte werden als Text gesetzt, nie als HTML.

### Update-Hinweis
- Migration `0005_form_ui.sql` anwenden. Optional `TURNSTILE_SITE_KEY` in `[vars]` setzen (docs/setup.md, Abschnitt 4).

## [0.29.0] – 2026-12-19

### Hinzugefügt
- **Datei-Uploads** (optional, R2-Binding `FILES`): pro Formular einschaltbar mit Anzahl (bis 5), Größe (bis 10 MB), erlaubten Dateiendungen und Aufbewahrung (1–30 Tage). Dashboard-Karte *Datei-Uploads*, API-Feld `files`, `features.files` in `/api/me`.
- Dateien liegen **verschlüsselt** in R2 (AES-256-GCM mit `SECRETS_KEY`, auch der Dateiname). Die Kanäle bekommen **signierte Links**, die am Ablauftag enden (danach `410`). Ein **täglicher Cron** löscht abgelaufene Dateien; dazu eine Lifecycle-Regel als zweite Sicherung (docs/setup.md, Abschnitt 12).
- **E2E-Anhänge:** Im Web-Modus verschlüsselt `embed.js` jede Datei mit eigenem Schlüssel, Schlüssel und Originalname stehen im HPKE-Chiffretext. `/open/` lädt und entschlüsselt die Anhänge lokal. Im PGP-Modus wird jede Datei binär an den öffentlichen Schlüssel verschlüsselt (`anhang-1.pgp`).
- `embed.js` prüft Anzahl, Größe und Typ schon vor dem Upload. Neue Fehlertexte: `too_many_files`, `file_too_large`, `file_type_not_allowed`, `files_not_allowed`.
- Alle Kanäle zeigen Anhänge: E-Mail (Liste mit Links), Telegram/Slack/Discord (Links, bei Platzmangel eine Zusammenfassung), Teams, Webhook (`submission.files`)
- Snippets im Dashboard enthalten das Datei-Feld (ohne JavaScript mit `enctype="multipart/form-data"`)

### Sicherheit
- Downloads immer als `application/octet-stream` mit `Content-Disposition: attachment`, `nosniff` und `sandbox`-CSP. HTML, SVG und Ausführbares werden nie angenommen.
- `/open/` wird jetzt über den Worker ausgeliefert: CSP `connect-src <origin>/files/` statt `'none'`. Die Seite kann verschlüsselte Anhänge laden, aber weder fremde Server noch Admin-API oder Formular-Endpunkte erreichen.
- Leere Datei-Felder (nichts ausgewählt) werden ignoriert und erscheinen nicht mehr als „[Datei ignoriert]“.

### Update-Hinweis
- Migration `0004_file_uploads.sql` anwenden. `wrangler.toml` hat neu `binding = "ASSETS"`, `run_worker_first` für `/open/` und einen Cron-Trigger – die eigene `wrangler.toml` entsprechend ergänzen.

## [0.28.0] – 2026-12-18

### Hinzugefügt
- **REST-API unter `/v1`** für Skripte und Automationen (n8n, CI, eigene Tools): Formulare inkl. Routen und Schlüssel, Kanäle inkl. Testnachricht, `GET /v1/me`. Gleiche Felder und Rechte wie die Admin-API, aber ohne Cloudflare Access.
- **API-Schlüssel** (`ssk_…`, 192 Bit): Recht *Lesen* (nur `GET`) oder *Schreiben*, Ablauf nach 7 Tagen bis unbegrenzt, „zuletzt benutzt“. Gespeichert wird nur der SHA-256-Hash, der Schlüssel wird genau einmal angezeigt.
- Dashboard: neue Seite **API-Schlüssel** (erstellen, kopieren, widerrufen); Admin-API `/api/keys`
- Rate-Limit-Binding `RL_API`: 120 Anfragen pro Minute und Schlüssel

### Sicherheit
- Ein Schlüssel handelt mit den Rechten seines Benutzers (Benutzer sehen nur eigene Objekte), kann keine Benutzer, Telegram-Links oder weitere Schlüssel verwalten und wird beim Löschen des Benutzers mit entfernt.
- Keine CORS-Header unter `/v1`: die REST-API ist für Server gedacht, nicht für Browser.

### Update-Hinweis
- Migration `0003_api_keys.sql` anwenden (`pnpm --filter @sendseal/backend db:migrate:remote`).

## [0.27.0] – 2026-12-18

### Hinzugefügt
- **Kontakt-Widget:** schwebender Button mit fertigem Formular (Name, E-Mail, Nachricht), eingebunden mit einer Zeile: `data-widget="FORM_ID"` am `embed.js`-Skript-Tag
- Optionen: Überschrift, Button-Text, Akzentfarbe, Position links/rechts, Fingerprint für E2E, Turnstile-Site-Key (Turnstile wird dann automatisch geladen)
- Das Widget-Skript (`/v/widget-<hash>.js`, 5 KB) wird nur bei Bedarf nachgeladen und nur mit festem SRI-Hash ausgeführt. `embed.js` wächst um 0,7 KB.
- Funktioniert mit E2E (PGP und Web-Modus), hell und dunkel, mit Tastatur bedienbar (Fokus ins Formular, Escape schließt, Fokus zurück zum Button) und berücksichtigt `prefers-reduced-motion`
- Dashboard: Reiter „Kontakt-Widget“ unter *Einbinden*, CLI `snippet` zeigt die Widget-Variante

## [0.26.0] – 2026-12-18

### Hinzugefügt
- **Vorlagen pro Kanal:** eigener Betreff bzw. Überschrift und eigener Text mit Platzhaltern (`{{feldname}}`, `{{form}}`, `{{subject}}`, `{{time}}`, `{{origin}}`, `{{country}}`, `{{id}}`, `{{fields}}`)
- Gilt für E-Mail (Betreff, Text und HTML), Telegram, Slack, Discord und Teams. Webhooks bekommen weiterhin alle Daten strukturiert.
- Vorlagen sind reiner Text: Jeder Kanal escaped das Ergebnis selbst, Eingaben können also kein Markup einschleusen. Zeilenumbrüche im Betreff werden entfernt.
- Bei E2E sind nur unverschlüsselt erlaubte Felder lesbar, andere Platzhalter werden zu „🔒“. Bei PGP-Mails gilt nur der Betreff.
- Dashboard: Button „Vorlage“ pro Kanal, Editor mit Platzhalter-Knöpfen und Live-Vorschau, Zurücksetzen auf Standard
- Admin-API: `template` an Routen, Fehler `invalid_template`
- Die Vorlage wird erst bei der Zustellung angewendet. Änderungen gelten also auch für Wiederholungen aus der Queue.

### Geändert
- Chat-Nachrichten kürzen auch Vorlagen-Text sicher vor dem Escapen

## [0.25.0] – 2026-12-18

### Hinzugefügt
- **Routing-Regeln** pro Kanal: *immer*, *nur wenn …* (alle oder eine von bis zu 10 Regeln) oder *sonst* (nur wenn keine andere Regel zutrifft)
- Vergleiche: ist, ist nicht, enthält, enthält nicht, beginnt mit, endet mit, ist leer, ist ausgefüllt. Ohne Groß-/Kleinschreibung und bewusst ohne reguläre Ausdrücke (keine ReDoS-Gefahr im Worker).
- Regeln prüfen Formularfelder, die Webseite (`$origin`) und das Land (`$country`). Bei E2E nur unverschlüsselt erlaubte Felder.
- Dashboard: Spalte „Wann“ in der Kanal-Tabelle mit Regel-Editor und Vorschau
- Admin-API: `condition` an Routen (`POST`/`PATCH`), Antwort mit `conditionText`, Fehler `invalid_condition`
- Neue Hinweise: `routes_may_miss` (alle Kanäle haben eine Bedingung) und `condition_field_encrypted`
- Statistik-Ereignis `unrouted`, wenn keine Regel passt
- Tests für die Regel-Auswertung (`packages/shared`)
- Plan für Meilenstein 3 und 4 in Versionen aufgeteilt

## [0.24.0] – 2026-12-18

### Hinzugefügt
- **E2E-Web-Modus, Teil 2: einsatzbereit.** `embed.js` verschlüsselt bei Web-Modus-Formularen im Browser per HPKE. Die Krypto-Bibliothek (`/v/hpke-<hash>.js`, 27 KB) wird nur dann nachgeladen und nur mit festem SRI-Hash ausgeführt.
- `embed.js` rechnet den Fingerprint vor dem Verschlüsseln selbst nach (gegen `data-fingerprint` **und** die Angabe des Servers), jetzt auch bei PGP
- Server nimmt HPKE-Umschläge an: nur die vom Formular verlangte Art, nur für aktive Schlüssel, Form des Chiffretexts geprüft
- **Link „Nachricht öffnen“** in allen Kanälen: E-Mail (Text und Button), Telegram, Slack, Discord, Teams (Button `Action.OpenUrl`), Webhook (`openUrl`). Der Chiffretext steht im `#`-Teil und erreicht nie einen Server. Ist der Link für ein Chat-Limit zu lang, erscheint ein Hinweis statt eines abgeschnittenen Links.
- Web-Modus im Dashboard und per API einschaltbar (`e2eMode: "hpke"`, `features.hpke: true`), Einrichten mit „Hinterlegen und einschalten“ in einem Schritt
- Nachrichten im Web-Modus kommen strukturiert an (Felder in Formular-Reihenfolge) und erscheinen auf `/open/` als Tabelle, mit „Antworten an …“
- CLI: `form:set --e2e hpke`
- Doku: Einrichtung Web-Modus vs. PGP (docs/setup.md, Abschnitt 7)

### Geändert
- Einbinde-Code im Dashboard nimmt den Fingerprint des Schlüssels, der zum eingeschalteten Modus passt

## [0.23.0] – 2026-12-18

### Hinzugefügt
- **E2E-Web-Modus, Teil 1:** neues Paket `@sendseal/hpke` mit HPKE nach RFC 9180 (DHKEM X25519, HKDF-SHA256, AES-256-GCM) auf Basis von `@hpke/core`. Der Chiffretext ist an Formular und Schlüssel gebunden (`info = sendseal/v1/<form>/<kid>`).
- **Schlüssel im Browser erzeugen:** Im Dashboard unter „Schlüssel hinzufügen → Im Browser erzeugen“. Der private Schlüssel wird mit einem Passwort (PBKDF2-SHA256, 600 000 Runden, AES-256-GCM) verschlüsselt und als Datei heruntergeladen. Hochgeladen wird erst, wenn das bestätigt ist, und nur der öffentliche Teil. Optional bleibt das verschlüsselte Backup in diesem Browser gespeichert.
- **Entschlüsselungsseite `/open/`** (eigene kleine App `apps/open`): öffnet Links „Nachricht öffnen“ lokal mit Schlüsseldatei und Passwort. Sie liegt nicht hinter Cloudflare Access, damit der `#`-Teil beim Login nicht verloren geht. Die CSP verbietet jede Verbindung (`connect-src 'none'`), der Klartext kann die Seite also nicht verlassen.
- Admin-API: `POST /api/forms/:id/keys` nimmt mit `alg: "hpke-x25519-aes256gcm"` Web-Schlüssel an (32 Byte X25519, base64url). Den Fingerprint (SHA-256) berechnet der Server selbst.
- `GET /api/me` meldet `features.hpke`. Der Web-Modus lässt sich erst einschalten, wenn der Server ihn annimmt (v0.24.0).
- Dashboard: E2E-Karte mit Schlüsselart (PGP/Web), Hinweis „auf diesem Gerät“ und getrennten Schaltern für beide Modi
- `pnpm test`, ist jetzt Teil von `pnpm check` (Tests mit dem RFC-9180-Testvektor, Roundtrip, Manipulation, Backup)

### Geändert
- „Letzter aktiver Schlüssel“-Schutz gilt für den jeweils eingeschalteten Modus

## [0.22.0] – 2026-12-18

### Hinzugefügt
- **Versionierte `embed.js` mit Subresource Integrity (SRI):** `/v/<version>/embed.js` ändert sich nie und wird mit `integrity="sha384-…" crossorigin="anonymous"` eingebunden. Der Browser führt nur exakt diese Datei aus.
- `embed.js` lädt die PGP-Bibliothek nur noch **mit eingebautem SRI-Hash** (`/v/pgp-<hash>.js`). Die Kette Webseite → embed.js → Krypto-Code ist damit lückenlos festgeschrieben, und ein Austausch auf dem Server fällt auf.
- Releases liegen eingecheckt in `packages/embed/releases/` (nachprüfbar, bleiben nach jedem Deploy erreichbar), mit `manifest.json` als Übersicht aller Versionen und Hashes, ausgeliefert als `/embed-manifest.json`
- `pnpm --filter @sendseal/embed release`: legt die aktuelle Version ab und verweigert das Überschreiben einer veröffentlichten Version mit anderem Inhalt
- Dashboard und `pnpm cli snippet` liefern den gepinnten Code mit dem richtigen Hash
- CORS und lange Cache-Zeiten (`immutable`) für `/v/*`

### Geändert
- Der Build ist deterministisch (gleiche Quelle → gleicher Hash)
- Deploy bricht ab, wenn die aktuelle Version nicht als embed-Release vorliegt
- `/embed.js` (ohne Version) bleibt für einfache Einbindungen erhalten; `/embed-pgp.js` für ältere Einbindungen

## [0.21.0] – 2026-12-18

### Hinzugefügt
- **Telegram per Deep-Link verbinden:** Im Dashboard *Neuer Kanal → Telegram → Per Link verbinden*. SendSeal erzeugt einen Einmal-Link (`t.me/<bot>?start=…`, 15 Minuten gültig). Wer „Start“ tippt, bekommt den Kanal automatisch mit der richtigen Chat-ID angelegt. Die Chat-ID muss niemand mehr kennen.
  - Funktioniert auch für Gruppen (*Zu Gruppe hinzufügen*), inklusive Thema bei Gruppen mit Themen
  - Das Dashboard erkennt die Verknüpfung selbst und verbindet den Kanal direkt mit dem Formular, wenn er dort angelegt wurde
- `POST /telegram/webhook`: Updates des eigenen Bots, geschützt über `X-Telegram-Bot-Api-Secret-Token` (abgeleitet aus `SECRETS_KEY`, kein weiteres Secret). Er reagiert nur auf `/start <token>`, speichert und loggt keine Inhalte.
- Webhook wird beim ersten Link automatisch beim Bot registriert
- `/api/telegram/links` in der Admin-API
- Migration `0002_telegram_links.sql` (Einmal-Token)
- Optionale Variable `TELEGRAM_BOT_USERNAME`

### Geändert
- `pnpm cli telegram:chat-id` erklärt, wenn ein Webhook aktiv ist, statt „Token prüfen“ zu melden

## [0.20.0] – 2026-12-18

### Hinzugefügt
- **Dashboard: Ende-zu-Ende-Verschlüsselung im Formular**
  - Öffentlichen PGP-Schlüssel per Datei (.asc) oder Einfügen hinterlegen, Bezeichnung aus dem Dateinamen
  - **Private Schlüssel werden schon im Browser erkannt und nie gesendet**
  - E2E ein-/ausschalten (nur mit aktivem Schlüssel), Schlüssel aktivieren/deaktivieren/löschen, Fingerprint kopieren
  - Unverschlüsselt erlaubte Felder (z. B. `email` für „Antworten“)
  - Einbinde-Code enthält bei E2E automatisch `data-fingerprint` und Turnstile
- **Dashboard: Benutzer** (nur Admins): eintragen, Rolle ändern, löschen (mit Hinweis auf die Access-Policy). Die eigene Rolle ist gesperrt.
- Admins können Formulare und Kanäle **für andere Benutzer** anlegen (Besitzer-Auswahl). Neue Kanäle aus einem Formular gehören automatisch dessen Besitzer.

### Geändert
- Änderungen an Kanälen oder Schlüsseln verwerfen keine ungespeicherten Formular-Einstellungen mehr
- Turnstile-Häkchen wird bei E2E als „an“ angezeigt
- Setup und README verweisen auf das Dashboard

### Behoben
- Lokale Entwicklung: Nach erneutem Bauen der Assets lieferte `wrangler dev` teils alte Dateien (404). Das Skript leert jetzt nur noch den Inhalt von `.assets`.

## [0.19.0] – 2026-12-18

### Hinzugefügt
- **Dashboard: Kanäle** (neuer Menüpunkt): Liste mit gekürztem Ziel, Nutzung und Besitzer, anlegen, umbenennen, Ziel neu eintragen, löschen
  - Eingabefelder und Anleitung je Kanal-Typ, Webhook-Secret per Knopfdruck erzeugen
  - Hinweis, wenn auf dem Server etwas fehlt (Email Routing, `TELEGRAM_BOT_TOKEN`)
  - Kanäle, deren Konfiguration sich nicht mehr entschlüsseln lässt, sind markiert
- **Dashboard: Kanäle im Formular:** verbinden (vorhandener oder neuer Kanal), Ersatzkanal wählen, Reihenfolge ändern, trennen
- **Test senden** pro Kanal, mit verständlicher Fehlermeldung (z. B. „Ziel lehnt ab (HTTP 403) – URL oder Token prüfen“)

### Behoben
- Fehlte auf dem Server etwas, das ein Kanal braucht (z. B. `TELEGRAM_BOT_TOKEN`), wurde das als Netzwerkfehler gewertet und bis zu fünfmal wiederholt. Jetzt: `not_configured`, ohne Wiederholung, direkt zum Ersatzkanal.

## [0.18.0] – 2026-12-18

### Hinzugefügt
- **Dashboard** (Svelte 5 + Vite) unter `/admin/`, geschützt durch Cloudflare Access
  - Formulare: Liste (Admins sehen den Besitzer), anlegen, umbenennen, Origins, Weiterleitung, Turnstile, pausieren/aktivieren, löschen
  - Hinweise, wenn etwas für die Zustellung fehlt (z. B. kein Kanal, Turnstile-Secret fehlt)
  - Code zum Einbinden (mit embed.js oder ohne JavaScript) zum Kopieren, bei E2E mit `data-fingerprint`
  - **Versionsnummer im Footer** (laut Spezifikation), zusätzlich die Server-Version, falls sie abweicht
  - Hell und dunkel nach Systemeinstellung, ohne externe Schriften oder CDNs
  - Eigene Seiten für abgelaufene Anmeldung und nicht eingetragene Benutzer
- Strenge **Content-Security-Policy** und weitere Sicherheits-Header für `/admin/*` (über `_headers` der Static Assets)
- `pnpm --filter @sendseal/dashboard dev`: Dashboard mit Hot Reload gegen den lokalen Worker

### Geändert
- Static Assets werden nach `apps/backend/.assets` zusammengestellt (embed.js + Dashboard), `pnpm run assets` im Backend

## [0.17.0] – 2026-12-18

### Hinzugefügt
- **Admin-API** unter `/api/*` als Grundlage für das Dashboard ([Referenz](docs/api.md))
  - Formulare, Routen inkl. Ersatzkanal und Reihenfolge, öffentliche PGP-Schlüssel, Kanäle, Benutzer
  - `POST /api/channels/:id/test` schickt eine Testnachricht
  - `warnings` je Formular (z. B. keine Route, Turnstile-Secret fehlt, Email-Routing fehlt)
- **Anmeldung über Cloudflare Access:** Der Worker prüft das JWT selbst (RS256 gegen die Team-Schlüssel, Aussteller, Audience, Ablauf), ohne Abhängigkeiten
  - Nur eingetragene Benutzer kommen rein; `BOOTSTRAP_ADMIN_EMAIL` wird beim ersten Login Admin
  - Lokal ersetzt `DEV_ADMIN_EMAIL` den Login (nur bei `ENVIRONMENT=development`)
- **Rollen:** Admins sehen alles, Benutzer nur ihre eigenen Formulare und Kanäle (fremde Objekte → 404). Routen verbinden nur Kanäle desselben Besitzers.
- Kanal-Konfigurationen sind **write-only**: Sie werden verschlüsselt gespeichert, die API zeigt nur einen gekürzten Hinweis (`du…@sendseal.de`, `hooks.slack.com/…`)
- Eigener Leser für öffentliche PGP-Schlüssel (v4 und v6): Er berechnet den Fingerprint und lehnt private Schlüssel ab, ohne openpgp im Worker
- Schutz vor Cross-Site-Requests (fremde Origin, nur JSON), `Cache-Control: no-store`
- Setup-Abschnitt 11: Cloudflare Access einrichten

### Geändert
- Jede Änderung über die API leert den Cache der betroffenen Formulare sofort

## [0.16.0] – 2026-12-18

### Hinzugefügt
- **Zustellung über Cloudflare Queues** (`DELIVERY_QUEUE`, optional): ein Job pro Kanal, damit Wiederholungen nur den fehlgeschlagenen Kanal betreffen
- Backoff 10 s → 30 s → 2 min → 10 min → 30 min, danach Ersatzkanal, danach Dead-Letter-Queue (vorübergehende Fehler) bzw. Aufgabe (Konfigurationsfehler)
- Einsendung liegt nur AES-GCM-verschlüsselt in der Queue und wird nach Zustellung verworfen
- Dead-Letter-Queue wird nur protokolliert und gezählt, Inhalte werden nicht gespeichert
- Wurde eine Route inzwischen entfernt, wird der Job übersprungen
- Ohne Queue (oder wenn das Einreihen fehlschlägt) wird wie bisher direkt per `waitUntil` zugestellt

### Geändert
- Worker exportiert jetzt `fetch` und `queue`
- Umsetzungsplan: Meilenstein 2 in Versionen aufgeteilt

## [0.15.0] – 2026-12-18

### Hinzugefügt
- **CLI** (`pnpm --silent cli …`): Benutzer, Formulare, Kanäle (Konfiguration wird geprüft und verschlüsselt), Routen inkl. Ersatzkanal, PGP-Schlüssel (`keygen`, `key:add` mit Schutz vor versehentlich hochgeladenen privaten Schlüsseln), Telegram-Chat-ID ermitteln, Übersicht, HTML-Snippet; lokal oder `--remote`; leert den Form-Cache nach Änderungen
- **Setup-Anleitung** `docs/setup.md`: D1/KV, Secrets, Email Routing (inkl. MX-Hinweis), Turnstile, Deploy und eigene Domain, alle Kanäle, Webhook-Signatur prüfen, PGP mit Thunderbird oder CLI, Einbindung, lokale Entwicklung
- **Statistik** über Workers Analytics Engine (`ANALYTICS`, optional): eingegangen, Spam, abgelehnt, zugestellt, fehlgeschlagen – ohne Inhalte, ohne D1-Schreibzugriffe

### Meilenstein 1 abgeschlossen
- Alle MVP-Funktionen umgesetzt und lokal getestet; erstes Deployment auf Cloudflare steht noch aus

## [0.14.0] – 2026-12-18

### Hinzugefügt
- **E2E-Verschlüsselung Stufe 1 (PGP):** `embed.js` verschlüsselt alle Felder im Browser mit dem öffentlichen Schlüssel des Formulars; Server, Queue, Mail-Provider und Chat-Dienste sehen nur Chiffretext
- `embed-pgp.js` (openpgp.js) wird nur bei E2E-Formularen nachgeladen; `embed.js` bleibt klein
- Fingerprint-Pinning per `data-fingerprint`: Der Browser berechnet den Fingerprint selbst und bricht bei Abweichung mit `key_mismatch` ab
- Endpunkt `GET /f/:formId/key` mit öffentlichem Schlüssel, Fingerprint und freigegebenen Klartext-Feldern
- Serverseitige Prüfung des Umschlags (Version, Algorithmus, Schlüssel-ID, PGP-Format, Größe); Klartext-Felder nur, wenn ausdrücklich freigegeben; jeder andere Klartext wird abgelehnt
- E-Mail bei E2E: nur der PGP-Block als Text (direkt lesbar in Thunderbird, Proton Mail, GnuPG, Mailvelope); Chat-Kanäle bekommen einen Hinweis
- Reply-To bei E2E nur aus einem freigegebenen Klartext-Feld `email`
- Lokale Entwicklung: Turnstile-Testschlüssel ohne Netzwerkaufruf (nur bei `ENVIRONMENT=development`)

## [0.13.0] – 2026-12-18

### Hinzugefügt
- **`embed.js`** (ca. 4 KB, ohne Abhängigkeiten): AJAX-Versand, Statusmeldungen mit `aria-live`, Buttons während des Sendens gesperrt
- Fügt Honeypot und Zeitstempel (`_ts`) automatisch hinzu; setzt das Turnstile-Widget nach jedem Versuch zurück
- Form-ID per `data-form` am Script, `data-sendseal="ID"` am Formular oder über `action`
- Optionen `data-success-message`, `data-redirect`, `data-keep-values`; Ereignisse `sendseal:success` / `sendseal:error`
- Worker liefert `embed.js` als Static Asset aus (`[assets]`), Build läuft automatisch vor `dev`/`deploy`

### Geändert
- Fehlertexte liegen jetzt in `packages/shared` (gemeinsam für Worker und Browser)

## [0.12.0] – 2026-12-18

### Hinzugefügt
- **Kanal Webhook** (generisch, z. B. für n8n, Zapier, Make): JSON per POST, signiert mit HMAC-SHA256 über `timestamp.body` (`X-SendSeal-Signature`, `X-SendSeal-Timestamp`, `X-SendSeal-Event`)
- SSRF-Schutz: keine internen Hosts, keine privaten oder reservierten IPv4-/IPv6-Bereiche, keine Redirects
- Secret mit mindestens 16 Zeichen Pflicht
- Bei E2E-Einsendungen wird nur der verschlüsselte Umschlag übertragen

## [0.11.0] – 2026-12-18

### Hinzugefügt
- **Kanal Microsoft Teams** über Workflows-Webhooks (Power Automate) als Adaptive Card 1.4
- Kurze Felder als Faktenliste, lange bzw. mehrzeilige Felder als eigene Textblöcke
- Link-Syntax und Hervorhebungen aus Nutzereingaben werden entschärft (keine versteckten Links)
- Nur Webhook-Hosts von Microsoft werden akzeptiert (`*.logic.azure.com`, `*.powerplatform.com`, `*.webhook.office.com`)

## [0.10.0] – 2026-12-18

### Hinzugefügt
- **Kanal Slack** über Incoming Webhooks; Escaping verhindert `<!channel>`/`@here`, Nutzer-Erwähnungen und versteckte Links. Funktioniert auch mit Slack-kompatiblen Diensten (Mattermost, Rocket.Chat)
- **Kanal Discord** über Webhooks als Embed; `allowed_mentions` verhindert `@everyone`-Pings, Markdown wird entschärft; nur echte Discord-Webhook-URLs werden akzeptiert

## [0.9.0] – 2026-12-18

### Hinzugefügt
- **Kanal Telegram** über die Bot API (eigener Bot pro Installation, Secret `TELEGRAM_BOT_TOKEN`)
- Unterstützt Chats, Gruppen, Kanäle (`@name`) und Themen in Gruppen (`threadId`)
- Gemeinsamer Chat-Baukasten (`composeChatMessage`): kürzt Werte vor dem Escapen und hält das Zeichenlimit ein (Telegram: 4096)
- HTML-Escaping für Telegram, keine Link-Vorschau
- Fehler wie „Chat nicht gefunden" oder falsches Token werden nicht sinnlos wiederholt

## [0.8.0] – 2026-12-18

### Hinzugefügt
- **Kanal E-Mail** über Cloudflare Email Routing (`send_email`-Binding `MAILER`, Absender `MAIL_FROM`)
- Eigener MIME-Builder ohne Abhängigkeiten: UTF-8, RFC-2047-Header, base64-Bodies, Text- und HTML-Version
- Reply-To auf die Adresse des Absenders; alle Header gegen Injection bereinigt; HTML vollständig escaped
- Fehler „Empfänger nicht bestätigt" wird als Konfigurationsfehler erkannt (kein sinnloser Retry)

## [0.7.0] – 2026-12-18

### Hinzugefügt
- Paket `@sendseal/channels`: Adapter-Schnittstelle, Registry, HTTP-Helfer, Mini-Validierung (ohne Zod, um Abhängigkeiten zu sparen)
- Kanal-unabhängige Darstellung: Feldnamen lesbar machen, Titel, Fußzeile, Klartext-Version, E2E-Hinweis
- Dispatcher: Fan-out an alle bestätigten Kanäle, jeder Kanal höchstens einmal, ein Wiederholungsversuch bei vorübergehenden Fehlern, danach Ersatzkanal
- Kanal-Konfiguration wird erst beim Zustellen entschlüsselt
- Zustellung läuft im Hintergrund (`waitUntil`), der Besucher bekommt sofort eine Antwort
- Protokoll pro Einsendung nur mit Metadaten (Kanal, Erfolg, Fehlercode)
- Variable `PUBLIC_BASE_URL`

## [0.6.0] – 2026-12-18

### Hinzugefügt
- **Origin-Allowlist:** Formulare mit Allowlist nehmen nur Einsendungen von erlaubten Seiten an (Origin-Header, ersatzweise Referer)
- **Rate Limit** über Workers-Rate-Limiting-Bindings: `RL_IP` (5/min pro IP und Formular, IP nur gehasht) und `RL_FORM` (60/min pro Formular)
- **Honeypot** (`_gotcha`/`_honey`) und **Zeitprüfung** (`_ts`, mind. 2 s): Bots werden still verworfen und bekommen trotzdem „ok"
- **Cloudflare Turnstile:** serverseitige Prüfung inkl. Hostname-Abgleich mit der Allowlist; Pflicht bei `turnstile_required` und bei allen E2E-Formularen
- Secret `TURNSTILE_SECRET` (optional)

## [0.5.0] – 2026-12-18

### Hinzugefügt
- Endpunkt `POST /f/:formId`: liest urlencoded, multipart und JSON; Größe wird beim Lesen begrenzt (64 KB)
- Grenzen für Feldanzahl, Feldnamen und Feldlängen
- Steuerfelder `_subject`, `_replyto`, `_next`, `_gotcha`, `_template`, `_envelope`, `_ts` werden abgetrennt; Betreff und Reply-To ohne Zeilenumbrüche (gegen Header-Injection)
- Reply-To wird automatisch aus `email`/`_replyto` übernommen, wenn die Adresse gültig ist
- Antworten: JSON für AJAX, sonst Redirect (303) oder eigene Danke-/Fehlerseite
- `_next` nur auf erlaubte Seiten (kein Open Redirect)
- CORS inkl. Preflight (`OPTIONS`) passend zur Origin-Allowlist
- `GET /f/:formId` erklärt, dass nur POST angenommen wird

### Geändert
- CI startet nur noch manuell (Actions-Minuten aufgebraucht); lokal prüft `pnpm verify` dasselbe

### Hinweis
- Die Einsendung wird angenommen und geprüft, aber noch nicht zugestellt (kommt mit `v0.7.0`)
- E2E-Formulare werden bis `v0.14.0` mit `e2e_required` abgelehnt

## [0.4.0] – 2026-12-18

### Hinzugefügt
- Gemeinsame Typen (`FormConfig`, `Submission`, `Envelope`, `DeliveryResult`, Kanal-Typen) in `packages/shared`
- Laden der Form-Konfiguration mit drei Ebenen: Arbeitsspeicher → KV (`FORMS_CACHE`) → D1, alle Abfragen in einem D1-Batch
- Kanal-Secrets bleiben auch im Cache verschlüsselt
- Unbekannte Form-IDs werden nur im Arbeitsspeicher gemerkt (schont das KV-Schreib-Limit)
- Konfigurierbare Cache-Dauer `FORM_CACHE_TTL`

## [0.3.0] – 2026-12-18

### Hinzugefügt
- D1-Schema als Migration (`prj-miscs/database/migrations/0001_init.sql`): `roles`, `users`, `forms`, `channels`, `form_routes`, `form_keys`, `api_keys`
- Krypto-Helfer in `packages/shared` (WebCrypto, ohne Abhängigkeiten): AES-256-GCM mit Kontext-Bindung für Kanal-Secrets, SHA-256, HMAC-SHA256, Vergleich in konstanter Zeit, zufällige IDs
- Worker-Bindings `DB` (D1) und Secret `SECRETS_KEY`; `.dev.vars.example`
- Skripte `db:migrate:local` / `db:migrate:remote`

### Geändert
- `forms.target_email` aus der Spezifikation entfällt: Ziele liegen jetzt in `channels` und `form_routes`

## [0.2.0] – 2026-12-18

### Hinzugefügt
- Monorepo mit pnpm workspaces: `apps/backend`, `packages/shared`
- Cloudflare Worker mit Hono: `GET /` und `GET /health` (liefert Name, Version, Umgebung)
- Zentrale Versionsnummer und Footer-Text in `packages/shared/src/version.ts`
- TypeScript (strict), ESLint, `wrangler deploy --dry-run` als Prüfungen; GitHub-Actions-CI
- Lokaler Test-Mailserver (Mailpit) unter `prj-miscs/smtp-test-server/`
- `tools/release-tags.sh`: legt fehlende GitHub-Releases für alle Versionen auf `main` an

### Geändert
- Spezifikation nach `docs/anforderungen.md` verschoben

### Hinweis
- TypeScript ist auf 6.x gepinnt, weil typescript-eslint TypeScript 7 noch nicht unterstützt.

## [0.1.1] – 2026-12-18

### Hinzugefügt
- README mit Projektbeschreibung, Einbindung und Entwicklungs-Hinweisen
- Umsetzungsplan (`docs/plan.md`) mit Versionen und Meilensteinen
- Konzept (`docs/konzept.md`): Architektur, Kanäle, Sicherheit, E2E, Betriebsmodell, Entscheidungen
- Dieses Changelog

## [0.1.0]

- Technische Spezifikation (`projektbeschreibung_jb.md`)
