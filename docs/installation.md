# SendSeal installieren

Diese Anleitung richtet SendSeal in **deinem eigenen Cloudflare-Konto** ein. Danach nimmt deine Webseite Formulare an und SendSeal stellt sie per Mail, Telegram, Slack, Teams, Discord, Webhook oder SMTP zu. Es gibt keinen Server, den du betreiben musst, und keinen Dienst eines Dritten zwischen deiner Webseite und dir.

Dauer: etwa 30 Minuten. Kosten: Der Free-Plan von Cloudflare reicht für typische Webseiten.

> Details zu jedem Schritt stehen in der [technischen Einrichtung](setup.md). Diese Seite ist der rote Faden.

## Überblick

| Schritt | Wo | Was |
|---|---|---|
| 1 | Cloudflare | Konto und Domain |
| 2 | Cloudflare | E-Mail-Subdomain mit Email Routing |
| 3 | Terminal | `pnpm cli setup`: legt alles an und deployt |
| 4 | Cloudflare | Login fürs Dashboard (Cloudflare Access) |
| 5 | Dashboard | Formular und Kanal anlegen, auf der Webseite einbinden |
| 6 | Webseite | Datenschutzerklärung ergänzen, Test, live |

Beispiel auf dieser Seite: Die Firma hat `kunde.de`, Formulare laufen über `f.kunde.de`, Mails kommen von `formular@forms.kunde.de`.

## 1. Cloudflare-Konto und Domain

- Ein Cloudflare-Konto (kostenlos) und die Domain bei Cloudflare, d. h. ihre Nameserver zeigen auf Cloudflare.
- Auf dem eigenen Rechner: [Node.js](https://nodejs.org) ab Version 22 und pnpm (`npm install -g pnpm`).

Das Repository holen (am besten als eigenen Fork, damit du deine Einstellungen einchecken kannst) und im Hauptordner:

```bash
pnpm install
```

```bash
pnpm --filter @sendseal/backend exec wrangler login
```

Es öffnet sich ein Browserfenster, in dem du Wrangler (dem Werkzeug von Cloudflare) Zugriff auf dein Konto gibst.

## 2. E-Mail über eine Subdomain

SendSeal verschickt Mails über **Cloudflare Email Routing**. Email Routing übernimmt die MX-Einträge der Domain, auf der es läuft. Liegt dein normales Postfach bei Microsoft 365, Google, IONOS oder einem anderen Anbieter, schaltest du es deshalb **nur auf einer Subdomain** ein. Dein normales Postfach bleibt unberührt.

1. Cloudflare-Dashboard → deine Domain → **Email** → **Email Routing**.
2. Ist Email Routing auf der Hauptdomain noch aus, nicht über „Get started" auf der Hauptdomain aktivieren. Stattdessen unter **Settings** → **Subdomains** die Subdomain hinzufügen, z. B. `forms.kunde.de`. Cloudflare legt MX-, SPF- und DKIM-Einträge nur für diese Subdomain an.
3. Unter **Destination addresses** jede Adresse eintragen, an die Formulare gehen sollen (z. B. `info@kunde.de`), und den Bestätigungslink in der Mail von Cloudflare anklicken. Unbestätigte Adressen bekommen nichts.
4. Absender ist später eine Adresse auf der Subdomain, z. B. `formular@forms.kunde.de`. Ein Postfach dafür braucht es nicht.

Hast du keine andere Mail auf der Domain (z. B. eine neue Domain nur für Formulare), kannst du Email Routing auch direkt auf der Hauptdomain einschalten.

> Wer lieber über den eigenen Mailserver verschickt, nimmt später im Dashboard den Kanal **E-Mail (SMTP)**. Email Routing ist dann nicht nötig, Absender und Empfänger sind frei.

## 3. Installieren mit einem Befehl

```bash
pnpm cli setup
```

Der Befehl fragt drei Dinge:

| Frage | Beispiel |
|---|---|
| Absender-Adresse | `formular@forms.kunde.de` |
| E-Mail des ersten Admins | `du@kunde.de` |
| Eigene Domain für SendSeal (optional) | `f.kunde.de` |

Danach legt er Datenbank, Cache und Warteschlangen an, erzeugt den Schlüssel für die Kanal-Zugangsdaten, lädt alles zu Cloudflare hoch und richtet die Datenbank ein. Am Ende zeigt er die Adresse des Dashboards.

**Wichtig:** Der Befehl zeigt einmal den `SECRETS_KEY`. Speichere ihn in deinem Passwort-Manager. Ohne ihn lassen sich gespeicherte Kanal-Ziele nicht mehr entschlüsseln (Nachrichten selbst speichert SendSeal nicht).

Den Befehl kannst du jederzeit erneut ausführen, z. B. um später eine eigene Domain einzutragen. Ein vorhandener Schlüssel bleibt dabei erhalten.

## 4. Login fürs Dashboard (Cloudflare Access)

Das Dashboard ist nur über **Cloudflare Access** erreichbar. Access schickt dir beim Login einen Einmal-Code per Mail. Bis 50 Benutzer kostenlos.

1. Cloudflare-Dashboard → **Zero Trust**. Beim ersten Mal einen Team-Namen wählen (z. B. `kunde`) und den Free-Plan bestätigen.
2. **Access** → **Applications** → **Add an application** → **Self-hosted**.
3. Name `SendSeal`. Als Domain `f.kunde.de` mit Pfad `admin` eintragen, eine zweite Zeile mit derselben Domain und Pfad `api`. Ohne eigene Domain stattdessen die `workers.dev`-Adresse aus Schritt 3.
4. Policy: Aktion *Allow*, Regel *Emails* mit deiner Adresse (und später denen deiner Kollegen).
5. Speichern. Unter **Overview** der Anwendung das **Application Audience (AUD) Tag** kopieren. Die Team-Domain steht unter **Settings** → **Custom Pages** bzw. **Team domain** (z. B. `kunde.cloudflareaccess.com`).
6. Beides eintragen und neu deployen:

```bash
pnpm cli setup --yes --access-team kunde.cloudflareaccess.com --access-aud <AUD-Tag>
```

Jetzt `https://f.kunde.de/admin/` öffnen und mit der Admin-Adresse aus Schritt 3 anmelden. Der erste Login legt das Admin-Konto an.

## 5. Erstes Formular

Im Dashboard:

1. **Kanäle** → **Neuer Kanal**, z. B. E-Mail an `info@kunde.de` (muss in Schritt 2 bestätigt sein) oder Telegram, Slack, Teams, Discord, Webhook. Mit **Test senden** prüfen.
2. **Formulare** → **Neues Formular**. Unter *Erlaubte Webseiten (Origins)* die Adresse der Webseite eintragen (`https://www.kunde.de`). Anfragen von anderen Seiten lehnt SendSeal ab.
3. Unter **Kanäle** des Formulars den Kanal verbinden.
4. Optional: **Ende-zu-Ende-Verschlüsselung** einschalten. Dann kann außer dir niemand die Nachricht lesen, auch Cloudflare und SendSeal nicht.
5. **Einbinden**: eine Variante wählen (eigenes Formular, fertiges Formular, Pop-up, schwebender Button, eigene Formularseite oder iframe) und den Code-Schnipsel in die Webseite kopieren.

Empfohlen: **Turnstile** gegen Spam-Bots, bei Ende-zu-Ende-Verschlüsselung Pflicht ([Einrichtung, Abschnitt 4](setup.md#4-turnstile-empfohlen-bei-e2e-pflicht)).

## 6. Vor dem Livegang

- [ ] Testnachricht über die echte Webseite geschickt und angekommen
- [ ] `SECRETS_KEY` im Passwort-Manager
- [ ] Erlaubte Webseiten (Origins) gesetzt, Turnstile aktiv
- [ ] In der Access-Policy stehen nur Personen, die das Dashboard brauchen
- [ ] Datenschutzerklärung der Webseite ergänzt: [Textbausteine](datenschutz.md)
- [ ] Neben dem Formular ein kurzer Hinweis mit Link zur Datenschutzerklärung (Baustein im selben Dokument)

## Updates

```bash
git pull && pnpm install && pnpm --filter @sendseal/backend run deploy
```

Das spielt neuen Code und Datenbank-Änderungen in der richtigen Reihenfolge ein. Fehlt doch einmal ein Datenbank-Update, zeigt das Dashboard oben einen Hinweis. Vor großen Updates die Datenbank sichern ([Einrichtung, Abschnitt 5](setup.md#5-deployen-eigene-domain-updates)).

## Wenn etwas nicht klappt

| Symptom | Ursache und Lösung |
|---|---|
| `wrangler login` öffnet keinen Browser | Den angezeigten Link von Hand öffnen. |
| Dashboard: `503 admin_not_configured` | Access-Werte fehlen. Schritt 4, Punkt 6. |
| Dashboard: `401 unauthenticated` | Access greift auf dem Pfad nicht. Domain und Pfade `admin` und `api` in der Access-Anwendung prüfen. |
| Dashboard: „Kein Zugang" | Die Adresse ist kein SendSeal-Benutzer. Als Admin unter **Benutzer** anlegen, zusätzlich in der Access-Policy eintragen. |
| Formular: `403 origin_not_allowed` | Die Webseite steht nicht unter *Erlaubte Webseiten* (genau so, wie sie im Browser steht, mit `https://` und ggf. `www`). |
| Formular: `403 turnstile_failed` | Turnstile-Widget fehlt auf der Seite, oder die Domain ist im Turnstile-Widget nicht eingetragen. |
| Formular: `503 no_channels` | Das Formular hat keinen verbundenen Kanal. |
| Mail kommt nicht an | Ziel-Adresse in Email Routing nicht bestätigt, oder `MAIL_FROM` liegt nicht auf der Domain/Subdomain mit Email Routing. Kanal im Dashboard mit **Test senden** prüfen. |
| Dashboard: „Datenbank-Update fehlt" | `pnpm --filter @sendseal/backend run deploy` erneut ausführen. |
| Deploy: Queues fehlen | Von Hand anlegen ([Einrichtung, Abschnitt 1](setup.md#von-hand)). |
