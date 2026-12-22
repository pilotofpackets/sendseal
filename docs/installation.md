# SendSeal installieren

Diese Anleitung richtet SendSeal in **deinem eigenen Cloudflare-Konto** ein, ganz im Browser: ohne eigenen Rechner, ohne Server, ohne Terminal. Am Ende nimmt deine Webseite Formulare an, und SendSeal stellt sie per E-Mail, Telegram, Slack, Teams, Discord, Signal, ntfy, Webhook oder SMTP zu. Neue Versionen installiert SendSeal danach selbst.

| | |
|---|---|
| **Dauer** | etwa 30 Minuten, davon viel Warten auf Bestätigungsmails und den ersten Build |
| **Kosten** | Für typische Webseiten reichen die kostenlosen Pläne von Cloudflare und GitHub. |
| **Du brauchst** | eine eigene Domain, eine E-Mail-Adresse und einen Passwort-Manager |
| **Ergebnis** | Formular-Backend unter z. B. `https://f.kunde.de`, Dashboard unter `https://f.kunde.de/admin/` |

> Beispiel auf dieser Seite: Die Firma hat `kunde.de`, Formulare laufen über `f.kunde.de`, Mails kommen von `formular@forms.kunde.de`. Technische Details stehen in der [Einrichtung](setup.md).

## So funktioniert es

```
GitHub (dein Konto)                    Cloudflare (dein Konto)
┌───────────────────────────┐ Push / ┌────────────────────────────────────┐
│ Repository „sendseal“      │ Update │ Workers Builds                     │
│  wrangler.jsonc            ├───────►│  1. holt die neueste SendSeal-     │
│  (deine Einstellungen)     │        │     Version                        │
└───────────────────────────┘        │  2. baut und deployt sie, inkl.    │
                                      │     Datenbank-Updates              │
                                      │ Worker „sendseal“ + D1 + KV + Queue │
                                      │  nimmt Formulare an, stellt zu     │
                                      └────────────────────────────────────┘
```

In deinem GitHub-Repository stehen nur die **Einstellungen** deiner Installation, kein Code. Den Code holt Cloudflare bei jedem Build aus dem SendSeal-Projekt. Geheime Werte (Schlüssel, Impressum) liegen nur in Cloudflare.

## Überblick

| Schritt | Wo | Was |
|---|---|---|
| 1 | GitHub, Cloudflare | Konten anlegen, Domain zu Cloudflare |
| 2 | Cloudflare | E-Mail-Versand für eine Subdomain einrichten |
| 3 | Browser | **Deploy to Cloudflare** klicken, Angaben ausfüllen |
| 4 | Cloudflare | eigene Domain (optional) |
| 5 | Cloudflare, GitHub | Login fürs Dashboard (Cloudflare Access) |
| 6 | Cloudflare | automatische Updates einschalten |
| 7 | Cloudflare, GitHub | Spam-Schutz (Turnstile), empfohlen |
| 8 | SendSeal-Dashboard | Kanal und Formular anlegen, auf der Webseite einbinden |
| 9 | Webseite | Datenschutzerklärung ergänzen, testen, live gehen |

## 1. Konten und Domain

1. **GitHub:** Auf [github.com](https://github.com/signup) ein kostenloses Konto anlegen, falls noch keins da ist.
2. **Cloudflare:** Auf [cloudflare.com](https://dash.cloudflare.com/sign-up) ein kostenloses Konto anlegen und die E-Mail-Adresse bestätigen.
3. **Domain hinzufügen:** im Cloudflare-Dashboard *Domain hinzufügen*, `kunde.de` eintragen, den kostenlosen Plan wählen. Cloudflare übernimmt die vorhandenen DNS-Einträge. Kurz prüfen, ob die Einträge für Webseite und Mail dabei sind.
4. **Nameserver umstellen:** Cloudflare nennt zwei Nameserver. Diese beim bisherigen Domain-Anbieter (z. B. IONOS, Strato, united-domains) statt der alten eintragen. Das dauert meist wenige Minuten, manchmal bis zu 24 Stunden. Cloudflare schickt eine Mail, sobald die Domain aktiv ist.

> Ohne eigene Domain läuft SendSeal auch unter `sendseal.<name>.workers.dev`. E-Mail über Cloudflare (Schritt 2) braucht aber eine Domain bei Cloudflare.

## 2. E-Mail-Versand über eine Subdomain

SendSeal verschickt Mails über **Cloudflare Email Sending**. Das wird für genau eine Subdomain eingerichtet, z. B. `forms.kunde.de`. Die Einträge deines normalen Postfachs (MX der Hauptdomain) ändern sich dabei nicht, egal ob es bei Microsoft 365, Google, IONOS oder einem anderen Anbieter liegt.

1. Cloudflare-Dashboard → **Compute** → **Email Service** → **Email Sending** → **Onboard Domain**. Die Subdomain wählen bzw. eintragen (`forms.kunde.de`) und mit **Done** bestätigen. Cloudflare legt die nötigen Einträge nur unterhalb dieser Subdomain an.
2. **Vorschau ausschalten:** Bei neuen Domains speichert Cloudflare verschickte Mails rund sieben Tage als Vorschau. Unter *Email Sending* die Subdomain öffnen → **Settings** → **Enable email preview** ausschalten. Sonst liegen die Nachrichten trotz SendSeal eine Woche bei Cloudflare.
3. **Empfänger bestätigen:** *Email Service* → *Email Routing* → **Destination Addresses**. Jede Adresse eintragen, an die Formulare gehen sollen (z. B. `info@kunde.de`), und den Bestätigungslink in der Mail von Cloudflare anklicken. Email Routing selbst musst du dafür nicht einschalten. Im kostenlosen Plan bekommen unbestätigte Adressen nichts.
4. Absender ist später eine Adresse auf der Subdomain, z. B. `formular@forms.kunde.de`. Ein Postfach dafür braucht es nicht.

> ⚠️ **Email Routing nicht einschalten**, wenn auf der Domain schon ein Postfach läuft. Es ist für den Empfang da, gilt immer für die Hauptdomain und braucht deren MX-Einträge. SendSeal braucht es nicht. Schon eingeschaltet? *Email Routing* → Domain öffnen → **Settings** → **Disable Email Routing**. Danach unter *DNS* prüfen, ob die MX-Einträge deines Mail-Anbieters noch da sind.

Wer nur Telegram, Slack, Signal o. Ä. nutzt oder über den eigenen Mailserver verschickt (Kanal **E-Mail (SMTP)**), überspringt diesen Schritt.

## 3. Installieren mit einem Klick

**Vorher:** Lass deinen Passwort-Manager ein **zufälliges Passwort mit mindestens 32 Zeichen** erzeugen und speichere es unter „SendSeal SECRETS_KEY“. Damit verschlüsselt SendSeal gespeicherte Zugangsdaten (z. B. Webhook-Adressen, SMTP-Passwörter). Geht es verloren, müssen die Kanäle neu eingerichtet werden. Nachrichten selbst speichert SendSeal nicht.

Dann auf den Button klicken:

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/pilotofpackets/sendseal/tree/main/deploy)

Cloudflare führt durch eine Einrichtungsseite:

1. **Bei Cloudflare anmelden** und **GitHub verbinden**. Cloudflare legt in deinem GitHub-Konto ein neues, kleines Repository an. Es enthält nur deine Einstellungen.
2. **Namen:** Repository z. B. `sendseal-installation`, Worker `sendseal`. Der Repository-Name darf in deinem GitHub-Konto noch nicht vergeben sein.
3. **Einstellungen** ausfüllen. Jeder Wert hat eine kurze Erklärung:

| Feld | Beispiel | Hinweis |
|---|---|---|
| `MAIL_FROM` | `formular@forms.kunde.de` | auf der Subdomain aus Schritt 2; leer ohne E-Mail |
| `BOOTSTRAP_ADMIN_EMAIL` | `du@kunde.de` | wer sich damit zuerst anmeldet, wird Admin |
| `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` | leer lassen | kommen in Schritt 5 |
| `PUBLIC_BASE_URL` | leer lassen oder `https://f.kunde.de` | siehe Schritt 4 |
| übrige | leer bzw. unverändert lassen | |

4. **Geheime Werte** ausfüllen:

| Feld | Beispiel | Hinweis |
|---|---|---|
| `SECRETS_KEY` | das Passwort aus dem Passwort-Manager | |
| `IMPRINT_NAME` | `Kunde GmbH` | Impressum unter `/impressum`, Pflicht |
| `IMPRINT_ADDRESS` | `Musterweg 1 \| 12345 Musterstadt` | Zeilen mit `\|` trennen |
| `IMPRINT_EMAIL` | `info@kunde.de` | |

5. **Deployen.** Der erste Build dauert ein paar Minuten. Er lädt SendSeal, legt Datenbank, Cache und Warteschlangen an, spielt die Tabellen ein und startet den Worker. Den Fortschritt zeigt Cloudflare beim Worker unter *Builds*.

Danach antwortet `https://sendseal.<name>.workers.dev/health` mit `ok`. Die genaue Adresse steht beim Worker.

> Telefon, Fax und eine englische E-Mail fürs Impressum kannst du später beim Worker unter *Einstellungen → Variablen und Geheimnisse* ergänzen (`IMPRINT_PHONE`, `IMPRINT_FAX`, `IMPRINT_EMAIL_EN`).

### Ohne neues Repository

Der Button legt immer ein neues Repository an. Hast du SendSeal schon in deinem GitHub-Konto (als Fork oder Original), kannst du es stattdessen direkt verbinden:

1. Cloudflare-Dashboard → *Workers & Pages* → **Create application** → **GitHub** → das Repository wählen.
2. Projektname `sendseal`, *Root directory* `deploy`, *Build command* leer, *Deploy command* `npm run deploy`. Dann **Save and Deploy**.
3. Beim Worker unter *Einstellungen* → *Build* → *Branch control* die **Preview Builds** ausschalten.
4. Unter *Einstellungen* → *Variablen und Geheimnisse* die Werte aus den beiden Tabellen oben eintragen, die geheimen als Typ **Secret**.

Trage deine Werte in diesem Fall **nur im Cloudflare-Dashboard** ein, nicht in `deploy/wrangler.jsonc`: Das Repository ist öffentlich, und die Datei ist die Vorlage für neue Installationen. Das gilt auch, wo die nächsten Schritte `wrangler.jsonc` nennen.

## 4. Eigene Domain (optional)

1. Cloudflare-Dashboard → *Workers & Pages* → Worker `sendseal` → *Einstellungen* → *Domains & Routen* → *Hinzufügen* → **Benutzerdefinierte Domain**: `f.kunde.de`. Das Zertifikat dauert einige Minuten.
2. Im GitHub-Repository `wrangler.jsonc` öffnen, auf den Stift (*Edit*) klicken, bei `"PUBLIC_BASE_URL"` die Adresse eintragen (`"https://f.kunde.de"`) und mit *Commit changes* speichern. Cloudflare deployt dann automatisch neu.

## 5. Login fürs Dashboard (Cloudflare Access)

Das Dashboard ist nur über **Cloudflare Access** erreichbar. Access schickt dir beim Login einen Einmal-Code per Mail. Bis 50 Benutzer kostenlos.

1. Cloudflare-Dashboard → **Zero Trust**. Beim ersten Mal einen Team-Namen wählen (z. B. `kunde`) und den Free-Plan bestätigen. Cloudflare fragt dabei nach einer Zahlungsmethode, berechnet im Free-Plan aber nichts.
2. **Access** → **Applications** → **Add an application** → **Self-hosted**.
3. Name `SendSeal`. Als Domain `f.kunde.de` mit Pfad `admin` eintragen, eine zweite Zeile mit derselben Domain und Pfad `api`. Ohne eigene Domain die `workers.dev`-Adresse aus Schritt 3.
4. Policy: Aktion *Allow*, Regel *Emails* mit deiner Adresse (und später denen deiner Kollegen).
5. Speichern. Unter **Overview** der Anwendung das **Application Audience (AUD) Tag** kopieren. Die Team-Domain steht unter **Settings** (z. B. `kunde.cloudflareaccess.com`).
6. Im GitHub-Repository `wrangler.jsonc` bearbeiten: `"ACCESS_TEAM_DOMAIN": "kunde.cloudflareaccess.com"` und `"ACCESS_AUD": "<AUD-Tag>"`. Mit *Commit changes* speichern und den Build abwarten.

Jetzt `https://f.kunde.de/admin/` öffnen und mit der Admin-Adresse aus Schritt 3 anmelden. Der erste Login legt das Admin-Konto an. Fehlt etwas (Schlüssel, Impressum), zeigt das Dashboard oben einen Hinweis.

## 6. Automatische Updates

SendSeal installiert neue Versionen selbst, sobald es einen **Deploy Hook** kennt. Das ist eine geheime Adresse, die einen neuen Build startet.

1. Cloudflare-Dashboard → Worker `sendseal` → *Einstellungen* → *Build* → **Deploy Hooks**. Einen Hook anlegen: Name `sendseal-update`, Zweig `main`. Die Adresse kopieren.
2. Beim selben Worker unter *Einstellungen* → *Variablen und Geheimnisse* → *Hinzufügen*: Typ **Secret**, Name `UPDATE_DEPLOY_HOOK`, Wert die kopierte Adresse.

Ab jetzt prüft SendSeal jede Nacht, ob es eine neue Version gibt, und installiert sie samt Datenbank-Updates. Im Dashboard zeigt der Update-Hinweis den Stand und bietet **Jetzt installieren** an. Wer Updates lieber selbst anstößt, trägt in `wrangler.jsonc` `"AUTO_UPDATE": "off"` ein. Der Knopf bleibt.

## 7. Spam-Schutz mit Turnstile (empfohlen)

Turnstile ist der kostenlose Bot-Schutz von Cloudflare, ohne Bilderrätsel. Für Formulare mit Ende-zu-Ende-Verschlüsselung ist er Pflicht.

1. Cloudflare-Dashboard → **Turnstile** → **Add widget**. Die Domain der Webseite (`kunde.de`) und die SendSeal-Domain (`f.kunde.de`) eintragen, Modus *Managed*.
2. Den **Secret Key** beim Worker unter *Einstellungen → Variablen und Geheimnisse* als Secret `TURNSTILE_SECRET` anlegen.
3. Den **Site Key** in `wrangler.jsonc` bei `"TURNSTILE_SITE_KEY"` eintragen und speichern.

Danach im SendSeal-Dashboard beim Formular *Turnstile verlangen* einschalten. Fertige Formulare und die Formularseite binden das Widget dann selbst ein.

## 8. Erstes Formular

Im SendSeal-Dashboard:

1. **Kanäle** → **Neuer Kanal**, z. B. E-Mail an `info@kunde.de` (in Schritt 2 bestätigt) oder Telegram, Slack, Teams, Discord, Signal, ntfy, Webhook. Mit **Test senden** prüfen.
2. **Formulare** → **Neues Formular**. Unter *Erlaubte Webseiten (Origins)* die Adresse der Webseite eintragen (`https://www.kunde.de`). Anfragen von anderen Seiten lehnt SendSeal ab.
3. Unter **Kanäle** des Formulars den Kanal verbinden.
4. Optional: **Ende-zu-Ende-Verschlüsselung** einschalten. Dann kann außer dir niemand die Nachricht lesen, auch Cloudflare und SendSeal nicht.
5. **Einbinden**: eine Variante wählen (eigenes Formular, fertiges Formular, Pop-up, schwebender Button, eigene Formularseite oder iframe) und den Code-Schnipsel in die Webseite kopieren.

## 9. Vor dem Livegang

- [ ] Testnachricht über die echte Webseite geschickt und angekommen
- [ ] `SECRETS_KEY` im Passwort-Manager
- [ ] Impressum unter `https://f.kunde.de/impressum` geprüft
- [ ] Erlaubte Webseiten (Origins) gesetzt, Turnstile aktiv
- [ ] In der Access-Policy stehen nur Personen, die das Dashboard brauchen
- [ ] Automatische Updates eingerichtet (Schritt 6)
- [ ] Datenschutzerklärung der Webseite ergänzt: [Textbausteine](datenschutz.md)
- [ ] Neben dem Formular ein kurzer Hinweis mit Link zur Datenschutzerklärung (Baustein im selben Dokument)
- [ ] Optional: unter **Zustellung** einen Alarm-Kanal einstellen, der meldet, wenn ein Kanal ausfällt
- [ ] Optional: unter **Sicherung** die Konfiguration exportieren und aufheben

## Im Betrieb

**Wo steht was?**

| Was | Wo | Ändern |
|---|---|---|
| Einstellungen: Absender, Admin, Access, Domain, Turnstile-Site-Key, Update-Quelle | `wrangler.jsonc` im GitHub-Repository | Datei auf GitHub bearbeiten und speichern. Cloudflare deployt automatisch neu. |
| Geheime Werte: `SECRETS_KEY`, Impressum, `TURNSTILE_SECRET`, `UPDATE_DEPLOY_HOOK` | Cloudflare → Worker → *Einstellungen → Variablen und Geheimnisse* | Wert überschreiben. Gilt sofort. |
| Formulare, Kanäle, Benutzer | SendSeal-Dashboard | |
| Eigene Domain | Cloudflare → Worker → *Einstellungen → Domains & Routen* | |

| Aufgabe | So geht's |
|---|---|
| **Update** | automatisch (Schritt 6) oder im Dashboard **Jetzt installieren**. Ohne Deploy Hook: in Cloudflare beim Worker unter *Builds* einen neuen Build starten. |
| **Kollegen hinzufügen** | im Dashboard unter **Benutzer** anlegen und in der Access-Policy (Schritt 5) eintragen |
| **Sichern / umziehen** | Dashboard → **Sicherung**: Formulare, Kanäle und Regeln als Datei. Zusätzlich den `SECRETS_KEY` aufheben. |
| **Version prüfen** | unten auf jeder Seite des Dashboards, Build-Verlauf in Cloudflare beim Worker unter *Builds* |
| **Ältere Version zurückholen** | Cloudflare → Worker → *Bereitstellungen* → frühere Version auswählen. Datenbank-Updates sind rückwärtsverträglich. |

## Für Dienstleister: Übergabe an Kunden

- **Cloudflare- und GitHub-Konto gehören dem Kunden.** Du richtest alles mit ihm ein oder lässt dich als Mitglied einladen (Cloudflare: *Manage Account → Members*). So bleiben Daten und Verantwortung beim Kunden.
- **Den `SECRETS_KEY` bekommt der Kunde** in seinen Passwort-Manager. Betreust du die Installation weiter, legst du ihn zusätzlich in deinem eigenen Tresor ab.
- **Impressum und Datenschutz** sind die Angaben des Kunden: bei der Einrichtung seine Firmendaten eintragen, die Textbausteine in seine Datenschutzerklärung übernehmen.
- **Dashboard-Zugang:** Der Kunde wird Admin, du bekommst bei Bedarf einen eigenen Zugang (Benutzer und Access-Policy).
- **Updates prüfen, bevor sie live gehen:** Führe einen eigenen Fork von SendSeal. Trag ihn beim Kunden in `wrangler.jsonc` als `"UPDATE_CHECK": "<du>/<fork>"` ein und in Cloudflare unter *Einstellungen → Build → Variablen* als `SENDSEAL_REPO`. Dann bekommen deine Kunden eine Version erst, wenn du sie in deinen Fork übernimmst.

## Wenn etwas nicht klappt

| Symptom | Ursache und Lösung |
|---|---|
| Build: „Neueste Version nicht abrufbar (404)“ | Das SendSeal-Repository ist nicht öffentlich, oder `UPDATE_CHECK` bzw. `SENDSEAL_REPO` nennt ein falsches Repository. |
| Build: „wrangler.jsonc ist kein gültiges JSON“ | Beim Bearbeiten ist ein Anführungszeichen oder Komma verloren gegangen. Datei auf GitHub prüfen; der Verlauf (*History*) zeigt die letzte Änderung. |
| Build: „… gehört nicht ins Repository“ | Ein geheimer Wert steht in `wrangler.jsonc`. Dort entfernen, als Secret in Cloudflare anlegen. |
| Build: „kein Impressum hinterlegt“ (Warnung) | `IMPRINT_NAME`, `IMPRINT_ADDRESS`, `IMPRINT_EMAIL` als Secrets beim Worker anlegen. |
| Dashboard: „SECRETS_KEY fehlt / ist ungültig“ | Secret `SECRETS_KEY` anlegen: zufällig, mindestens 32 Zeichen. Gibt es schon Kanäle, denselben Wert wie bisher. |
| Dashboard: `503 admin_not_configured` | `ACCESS_TEAM_DOMAIN` und `ACCESS_AUD` fehlen in `wrangler.jsonc` (Schritt 5). |
| Dashboard: `401 unauthenticated` | Access greift auf dem Pfad nicht. Domain und Pfade `admin` und `api` in der Access-Anwendung prüfen. |
| Dashboard: „Kein Zugang“ | Die Adresse ist kein SendSeal-Benutzer. Als Admin unter **Benutzer** anlegen, zusätzlich in der Access-Policy eintragen. |
| Update-Hinweis: „läuft aber noch nicht“ | Der Build ist fehlgeschlagen. Protokoll in Cloudflare beim Worker unter *Builds* ansehen. |
| Eigene Domain nicht erreichbar | Die Domain muss in diesem Cloudflare-Konto aktiv sein (Schritt 1). Das Zertifikat dauert einige Minuten. |
| Formular: `403 origin_not_allowed` | Die Webseite steht nicht unter *Erlaubte Webseiten* (genau so, wie sie im Browser steht, mit `https://` und ggf. `www`). |
| Formular: `403 turnstile_failed` | Turnstile-Widget fehlt auf der Seite, oder die Domain ist im Turnstile-Widget nicht eingetragen. |
| Formular: `503 no_channels` | Das Formular hat keinen verbundenen Kanal. |
| Mail kommt nicht an | Ziel-Adresse in Cloudflare nicht als Destination Address bestätigt, oder die Absender-Adresse liegt nicht auf der Subdomain aus *Email Sending*. Kanal im Dashboard mit **Test senden** prüfen. |

## Alternative: mit Rechner und Terminal

Wer lieber vom eigenen Rechner aus installiert (z. B. als Entwickler), braucht Node.js 22, pnpm und Wrangler:

```bash
git clone https://github.com/pilotofpackets/sendseal.git
```

```bash
cd sendseal && pnpm install && pnpm --filter @sendseal/backend exec wrangler login && pnpm cli setup
```

`pnpm cli setup` fragt Absender, Admin, Domain und Impressum ab, legt alles an und deployt. Updates: `git pull && pnpm install && pnpm --filter @sendseal/backend run deploy`. Einstellungen stehen dann in `apps/backend/wrangler.toml`. Details: [Einrichtung](setup.md).
