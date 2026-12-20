# SendSeal installieren – von Grund auf

Diese Anleitung richtet SendSeal in **deinem eigenen Cloudflare-Konto** ein, auch wenn dort noch nichts existiert: keine Datenbank, kein Worker, nichts. Am Ende nimmt deine Webseite Formulare an, und SendSeal stellt sie per E-Mail, Telegram, Slack, Teams, Discord, Signal, ntfy, Webhook oder SMTP zu. Es gibt keinen Server, den du betreiben musst, und keinen fremden Dienst zwischen deiner Webseite und dir.

| | |
|---|---|
| **Dauer** | etwa 45 Minuten, davon viel Warten auf Bestätigungsmails |
| **Kosten** | Für typische Webseiten reicht der kostenlose Plan von Cloudflare. |
| **Du brauchst** | einen Rechner (Windows, macOS oder Linux), eine eigene Domain und eine E-Mail-Adresse |
| **Ergebnis** | Formular-Backend unter z. B. `https://f.kunde.de`, Dashboard unter `https://f.kunde.de/admin/` |

> Details zu jedem Schritt stehen in der [technischen Einrichtung](setup.md). Diese Seite ist der rote Faden. Beispiel auf dieser Seite: Die Firma hat `kunde.de`, Formulare laufen über `f.kunde.de`, Mails kommen von `formular@forms.kunde.de`.

## Überblick

| Schritt | Wo | Was |
|---|---|---|
| 1 | eigener Rechner | Werkzeuge installieren, SendSeal herunterladen |
| 2 | Cloudflare | Konto anlegen, Domain hinzufügen |
| 3 | Cloudflare | E-Mail-Versand über eine Subdomain einschalten |
| 4 | Terminal | `pnpm cli setup` legt Datenbank, Worker und alles Weitere an |
| 5 | Cloudflare | Login fürs Dashboard (Cloudflare Access) |
| 6 | Cloudflare | Spam-Schutz (Turnstile), empfohlen |
| 7 | Dashboard | Kanal und Formular anlegen, auf der Webseite einbinden |
| 8 | Webseite | Datenschutzerklärung ergänzen, testen, live gehen |

## 1. Werkzeuge und SendSeal

Einmalig auf dem Rechner, von dem aus du installierst. Danach brauchst du ihn nur noch für Updates.

1. **Node.js** in Version 22 oder neuer („LTS“) von [nodejs.org](https://nodejs.org) installieren.
2. **Ein Terminal öffnen.** Unter Windows *PowerShell*, unter macOS *Terminal*. Alle folgenden Befehle laufen dort, unter Windows genauso wie unter macOS und Linux.
3. **pnpm** installieren (der Paketmanager von SendSeal):

```bash
npm install -g pnpm
```

4. **SendSeal herunterladen.** Mit [Git](https://git-scm.com):

```bash
git clone https://github.com/pilotofpackets/contact-mail-services.git sendseal
```

   Ohne Git geht es auch mit dem ZIP-Archiv von GitHub (*Code → Download ZIP*) oder vom Anbieter, entpackt in einen Ordner `sendseal`. Ist das Repository privat, brauchst du vorher Zugang vom Anbieter.

5. In den Ordner wechseln und die Abhängigkeiten installieren:

```bash
cd sendseal
```

```bash
pnpm install
```

> **Diesen Ordner aufheben.** Das Setup schreibt die Einstellungen deiner Installation (Domain, Absender, Login) in `apps/backend/wrangler.toml`. Du brauchst ihn für Updates und Änderungen. Am besten liegt er in einem eigenen privaten Git-Repository (Fork), dann ist er auch gesichert.

## 2. Cloudflare-Konto und Domain

1. Auf [cloudflare.com](https://dash.cloudflare.com/sign-up) ein kostenloses Konto anlegen und die E-Mail-Adresse bestätigen.
2. **Domain hinzufügen:** im Cloudflare-Dashboard *Add a domain* bzw. *Domain hinzufügen*, `kunde.de` eintragen, den kostenlosen Plan wählen. Cloudflare übernimmt die vorhandenen DNS-Einträge, bitte kurz prüfen, ob die Einträge für Webseite und Mail dabei sind.
3. **Nameserver umstellen:** Cloudflare nennt zwei Nameserver. Diese beim bisherigen Domain-Anbieter (z. B. IONOS, Strato, united-domains) statt der alten eintragen. Das dauert meist wenige Minuten, manchmal bis zu 24 Stunden. Cloudflare schickt eine Mail, sobald die Domain aktiv ist.
4. **Workers aktivieren:** im Cloudflare-Dashboard links *Workers & Pages* öffnen. Beim ersten Mal fragt Cloudflare nach einer Subdomain für `workers.dev` (z. B. `kunde`). Einfach festlegen, sie wird später auch für Tests genutzt.
5. **Wrangler anmelden** (das Werkzeug von Cloudflare, im SendSeal-Ordner):

```bash
pnpm --filter @sendseal/backend exec wrangler login
```

   Es öffnet sich ein Browserfenster. Dort *Allow* klicken. Öffnet sich keins, den angezeigten Link von Hand öffnen.

## 3. E-Mail über eine Subdomain

SendSeal verschickt Mails über **Cloudflare Email Routing**. Email Routing übernimmt die MX-Einträge der Domain, auf der es läuft. Liegt dein normales Postfach bei Microsoft 365, Google, IONOS oder einem anderen Anbieter, schaltest du es deshalb **nur auf einer Subdomain** ein. Dein normales Postfach bleibt unberührt.

1. Cloudflare-Dashboard → deine Domain → **Email** → **Email Routing**.
2. Ist Email Routing auf der Hauptdomain noch aus, **nicht** über „Get started“ auf der Hauptdomain aktivieren. Stattdessen unter **Settings** → **Subdomains** die Subdomain hinzufügen, z. B. `forms.kunde.de`. Cloudflare legt MX-, SPF- und DKIM-Einträge nur für diese Subdomain an.
3. Unter **Destination addresses** jede Adresse eintragen, an die Formulare gehen sollen (z. B. `info@kunde.de`), und den Bestätigungslink in der Mail von Cloudflare anklicken. Unbestätigte Adressen bekommen nichts.
4. Absender ist später eine Adresse auf der Subdomain, z. B. `formular@forms.kunde.de`. Ein Postfach dafür braucht es nicht.

Gibt es keine andere Mail auf der Domain (z. B. eine neue Domain nur für Formulare), kannst du Email Routing auch direkt auf der Hauptdomain einschalten.

> Wer lieber über den eigenen Mailserver verschickt, nimmt später im Dashboard den Kanal **E-Mail (SMTP)**. Dann ist dieser Schritt nicht nötig, und Absender und Empfänger sind frei. Wer nur Telegram, Slack, Signal o. Ä. nutzt, kann ihn ebenfalls überspringen.

## 4. Installieren mit einem Befehl

```bash
pnpm cli setup
```

Der Befehl fragt nach:

| Frage | Beispiel | Hinweis |
|---|---|---|
| Absender-Adresse | `formular@forms.kunde.de` | auf der Subdomain aus Schritt 3 |
| E-Mail des ersten Admins | `du@kunde.de` | mit dieser Adresse meldest du dich später an |
| Eigene Domain für SendSeal | `f.kunde.de` | optional; leer lassen = nur die `workers.dev`-Adresse |
| **Impressum:** Name oder Firma, Anschrift, E-Mail | `Kunde GmbH`, `Musterweg 1 \| 12345 Musterstadt`, `info@kunde.de` | Pflicht, siehe unten; Telefon, Fax und Land optional |

Danach erledigt er alles in deinem Cloudflare-Konto:

- legt die **Datenbank** (D1), den **Cache** (KV) und die **Warteschlangen** (Queues) an,
- erzeugt den **Schlüssel für die Zugangsdaten** der Kanäle (`SECRETS_KEY`),
- lädt den **Worker** hoch, also das Programm, das die Formulare annimmt, und richtet die eigene Domain ein,
- spielt die **Datenbank-Tabellen** ein.

Am Ende zeigt er die Adresse des Dashboards und die nächsten Schritte.

**Wichtig: den `SECRETS_KEY` sichern.** Der Befehl zeigt ihn genau einmal. Speichere ihn im Passwort-Manager. Ohne ihn lassen sich die gespeicherten Kanal-Ziele (z. B. Webhook-Adressen, SMTP-Passwörter) nicht mehr entschlüsseln. Nachrichten selbst speichert SendSeal nicht.

**Zum Impressum:** SendSeal zeigt unter `/impressum` und `/imprint` ein Impressum, die Formularseite verlinkt es. Die Angaben sind die **deines** Unternehmens. Sie liegen nur in deinem Cloudflare-Konto, nicht im Code. Ändern geht jederzeit mit `pnpm cli imprint`. Ohne Impressum bricht die Installation ab. Wer bewusst keins braucht (siehe [Einrichtung → Impressum](setup.md#impressum)), startet das Setup mit `--no-imprint`.

Den Befehl kannst du jederzeit erneut ausführen, z. B. um später eine eigene Domain einzutragen. Vorhandener Schlüssel und Impressum bleiben dabei erhalten.

## 5. Login fürs Dashboard (Cloudflare Access)

Das Dashboard ist nur über **Cloudflare Access** erreichbar. Access schickt dir beim Login einen Einmal-Code per Mail. Bis 50 Benutzer kostenlos.

1. Cloudflare-Dashboard → **Zero Trust**. Beim ersten Mal einen Team-Namen wählen (z. B. `kunde`) und den Free-Plan bestätigen. Cloudflare fragt dabei nach einer Zahlungsmethode, berechnet im Free-Plan aber nichts.
2. **Access** → **Applications** → **Add an application** → **Self-hosted**.
3. Name `SendSeal`. Als Domain `f.kunde.de` mit Pfad `admin` eintragen, eine zweite Zeile mit derselben Domain und Pfad `api`. Ohne eigene Domain stattdessen die `workers.dev`-Adresse aus Schritt 4.
4. Policy: Aktion *Allow*, Regel *Emails* mit deiner Adresse (und später denen deiner Kollegen).
5. Speichern. Unter **Overview** der Anwendung das **Application Audience (AUD) Tag** kopieren. Die Team-Domain steht unter **Settings** (z. B. `kunde.cloudflareaccess.com`).
6. Beides eintragen und neu deployen:

```bash
pnpm cli setup --yes --access-team kunde.cloudflareaccess.com --access-aud <AUD-Tag>
```

Jetzt `https://f.kunde.de/admin/` öffnen und mit der Admin-Adresse aus Schritt 4 anmelden. Der erste Login legt das Admin-Konto an.

## 6. Spam-Schutz mit Turnstile (empfohlen)

Turnstile ist der kostenlose Bot-Schutz von Cloudflare, ohne Bilderrätsel. Für Formulare mit Ende-zu-Ende-Verschlüsselung ist er Pflicht.

1. Cloudflare-Dashboard → **Turnstile** → **Add widget**. Die Domain der Webseite (`kunde.de`) und die SendSeal-Domain (`f.kunde.de`) eintragen, Modus *Managed*.
2. Den **Secret Key** hinterlegen (der Befehl fragt nach dem Wert):

```bash
pnpm --filter @sendseal/backend exec wrangler secret put TURNSTILE_SECRET
```

3. Den **Site Key** in `apps/backend/wrangler.toml` unter `[vars]` eintragen (`TURNSTILE_SITE_KEY = "0x4AAAA…"`) und neu deployen:

```bash
pnpm --filter @sendseal/backend run deploy
```

Danach im Dashboard beim Formular *Turnstile verlangen* einschalten. Fertige Formulare und die Formularseite binden das Widget dann selbst ein.

## 7. Erstes Formular

Im Dashboard:

1. **Kanäle** → **Neuer Kanal**, z. B. E-Mail an `info@kunde.de` (in Schritt 3 bestätigt) oder Telegram, Slack, Teams, Discord, Signal, ntfy, Webhook. Mit **Test senden** prüfen.
2. **Formulare** → **Neues Formular**. Unter *Erlaubte Webseiten (Origins)* die Adresse der Webseite eintragen (`https://www.kunde.de`). Anfragen von anderen Seiten lehnt SendSeal ab.
3. Unter **Kanäle** des Formulars den Kanal verbinden.
4. Optional: **Ende-zu-Ende-Verschlüsselung** einschalten. Dann kann außer dir niemand die Nachricht lesen, auch Cloudflare und SendSeal nicht.
5. **Einbinden**: eine Variante wählen (eigenes Formular, fertiges Formular, Pop-up, schwebender Button, eigene Formularseite oder iframe) und den Code-Schnipsel in die Webseite kopieren.

## 8. Vor dem Livegang

- [ ] Testnachricht über die echte Webseite geschickt und angekommen
- [ ] `SECRETS_KEY` im Passwort-Manager
- [ ] Impressum unter `https://f.kunde.de/impressum` geprüft
- [ ] Erlaubte Webseiten (Origins) gesetzt, Turnstile aktiv
- [ ] In der Access-Policy stehen nur Personen, die das Dashboard brauchen
- [ ] Datenschutzerklärung der Webseite ergänzt: [Textbausteine](datenschutz.md)
- [ ] Neben dem Formular ein kurzer Hinweis mit Link zur Datenschutzerklärung (Baustein im selben Dokument)
- [ ] Optional: unter **Zustellung** einen Alarm-Kanal einstellen, der meldet, wenn ein Kanal ausfällt
- [ ] Optional: unter **Sicherung** die Konfiguration exportieren und aufheben

## Im Betrieb

| Aufgabe | So geht's |
|---|---|
| **Update** | Das Dashboard zeigt Admins einen Hinweis, sobald es eine neue Version gibt. Dann im SendSeal-Ordner: `git pull && pnpm install && pnpm --filter @sendseal/backend run deploy`. Das spielt neuen Code und Datenbank-Änderungen in der richtigen Reihenfolge ein. |
| **Impressum ändern** | `pnpm cli imprint` |
| **Kollegen hinzufügen** | im Dashboard unter **Benutzer** anlegen und in der Access-Policy (Schritt 5) eintragen |
| **Sichern / umziehen** | Dashboard → **Sicherung**: Formulare, Kanäle und Regeln als Datei. Zusätzlich den `SECRETS_KEY` aufheben. |
| **Stand prüfen** | `pnpm cli status --remote`: Version, offene Datenbank-Updates, neue Version verfügbar? |

Meldet `git pull` einen Konflikt in `apps/backend/wrangler.toml`, die eigenen Werte (Domain, Absender, Access) behalten und die neuen Zeilen aus dem Update übernehmen.

## Für Dienstleister: Übergabe an Kunden

- **Das Cloudflare-Konto gehört dem Kunden.** Du richtest es mit ihm ein oder lässt dich als Mitglied einladen (*Manage Account → Members*). So bleiben Daten und Verantwortung beim Kunden.
- **Den `SECRETS_KEY` bekommt der Kunde** in seinen Passwort-Manager. Wenn du die Installation weiter betreust, legst du ihn zusätzlich in deinem eigenen Tresor ab.
- **Impressum und Datenschutz** sind die Angaben des Kunden: beim Setup seine Firmendaten eintragen, die Textbausteine in seine Datenschutzerklärung übernehmen.
- **Dashboard-Zugang:** Der Kunde wird Admin, du bekommst bei Bedarf einen eigenen Zugang (Benutzer und Access-Policy).
- Den SendSeal-Ordner mit den Einstellungen am besten in einem privaten Repository des Kunden oder in deinem eigenen ablegen, pro Kunde einen.

## Wenn etwas nicht klappt

| Symptom | Ursache und Lösung |
|---|---|
| `pnpm` oder `node` „nicht gefunden“ | Terminal nach der Installation neu öffnen. Unter Windows ggf. abmelden und wieder anmelden. |
| `wrangler login` öffnet keinen Browser | Den angezeigten Link von Hand öffnen. |
| Setup: „Wrangler ist nicht angemeldet“ | Schritt 2, Punkt 5 wiederholen. |
| Setup/Deploy: „kein Impressum hinterlegt“ | `pnpm cli imprint` ausführen (oder bewusst ohne: siehe [Impressum](setup.md#impressum)). |
| Deploy: workers.dev-Subdomain fehlt | Schritt 2, Punkt 4: im Cloudflare-Dashboard unter *Workers & Pages* eine Subdomain festlegen. |
| Deploy: Queues fehlen | Von Hand anlegen ([Einrichtung, Abschnitt 1](setup.md#von-hand)). |
| Eigene Domain nicht erreichbar | Die Domain muss in diesem Cloudflare-Konto aktiv sein (Schritt 2). Das Zertifikat dauert nach dem ersten Deploy einige Minuten. |
| Dashboard: `503 admin_not_configured` | Access-Werte fehlen. Schritt 5, Punkt 6. |
| Dashboard: `401 unauthenticated` | Access greift auf dem Pfad nicht. Domain und Pfade `admin` und `api` in der Access-Anwendung prüfen. |
| Dashboard: „Kein Zugang“ | Die Adresse ist kein SendSeal-Benutzer. Als Admin unter **Benutzer** anlegen, zusätzlich in der Access-Policy eintragen. |
| Dashboard: „Datenbank-Update fehlt“ | `pnpm --filter @sendseal/backend run deploy` erneut ausführen. |
| Formular: `403 origin_not_allowed` | Die Webseite steht nicht unter *Erlaubte Webseiten* (genau so, wie sie im Browser steht, mit `https://` und ggf. `www`). |
| Formular: `403 turnstile_failed` | Turnstile-Widget fehlt auf der Seite, oder die Domain ist im Turnstile-Widget nicht eingetragen. |
| Formular: `503 no_channels` | Das Formular hat keinen verbundenen Kanal. |
| Mail kommt nicht an | Ziel-Adresse in Email Routing nicht bestätigt, oder die Absender-Adresse liegt nicht auf der Domain/Subdomain mit Email Routing. Kanal im Dashboard mit **Test senden** prüfen. |
