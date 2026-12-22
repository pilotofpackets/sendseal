# Datenschutz: Textbausteine für SendSeal

> ⚠️ **Keine Rechtsberatung.** Die Bausteine sind ein Ausgangspunkt für die Datenschutzerklärung einer Webseite, die Formulare über SendSeal verschickt. Sie beschreiben, was SendSeal technisch tut (Stand v0.35). Ob sie für deinen Fall reichen, prüft am besten jemand mit Rechtskenntnis, z. B. dein Datenschutzbeauftragter. Angaben zu Drittanbietern (Sitz, Zertifizierungen) vor der Verwendung selbst nachprüfen, sie ändern sich.

Platzhalter stehen in `[eckigen Klammern]`. Nur die Bausteine übernehmen, die zur eigenen Einrichtung passen.

## Was SendSeal technisch verarbeitet

Zum Nachschlagen. Daraus sind die Bausteine abgeleitet.

| Daten | Wo | Wie lange |
|---|---|---|
| Formular-Inhalte | nur auf dem Weg zum Ziel-Kanal (Mail, Telegram, …) | Nicht gespeichert. Bei Zustellproblemen verschlüsselt in der Warteschlange, bis zu etwa einer Stunde. Nur wenn der Betreiber es einschaltet: nach endgültig fehlgeschlagener Zustellung verschlüsselt in der Datenbank, bis zum erneuten Senden, höchstens [24 Stunden / 3 Tage / 7 Tage]. |
| Metadaten fehlgeschlagener Zustellungen | Formular, Kanal, Fehlercode, Zeitpunkt, Nachrichten-ID; keine Inhalte | 30 Tage |
| Formular-Inhalte bei Ende-zu-Ende-Verschlüsselung | im Browser verschlüsselt, nur der Empfänger kann sie lesen | wie oben |
| IP-Adresse | für die Begrenzung der Anfragen pro Minute, als gekürzter Hashwert zusammen mit der Formular-ID | Zähler laufen nach 60 Sekunden ab. Nicht in der Datenbank. |
| Herkunft (Webseite und Seitenpfad), Zeitpunkt | in der Nachricht an den Empfänger | wie die Nachricht beim Empfänger |
| Land (von Cloudflare aus der IP-Adresse abgeleitet) | nur im Webhook-Kanal | wie beim Empfänger |
| Datei-Anhänge (falls eingeschaltet) | verschlüsselt in Cloudflare R2 | je Formular eingestellte Frist (1–30 Tage), danach automatisch gelöscht |
| Statistik | Zähler pro Formular und Ereignis (z. B. „zugestellt"), ohne Inhalte und ohne IP-Adresse | Cloudflare Analytics Engine, [3 Monate]; Tageszähler in der Datenbank 400 Tage |
| Protokolle | Formular-ID, Nachrichten-ID, Kanal-Typ, Fehlercode; keine Inhalte | Cloudflare Workers Logs, [wenige Tage] |
| Konfiguration | Formulare, Kanal-Ziele (verschlüsselt), öffentliche Schlüssel, Benutzer des Dashboards | bis zur Löschung im Dashboard; exportierte Sicherungsdateien enthalten Kanal-Ziele (z. B. E-Mail-Adressen, je nach Wahl verschlüsselt), aber nie Einsendungen |

Alles läuft im Cloudflare-Konto des Betreibers der Webseite. Es gibt keinen weiteren Dienstleister zwischen Webseite und Empfänger, außer den gewählten Zustellwegen.

## Baustein 1: Kontaktformular (Grundtext)

> **Kontaktformular**
>
> Wenn Sie uns über das Kontaktformular eine Nachricht senden, verarbeiten wir die von Ihnen eingegebenen Daten ([Name, E-Mail-Adresse, Nachricht, weitere Felder]), um Ihre Anfrage zu beantworten. Zusätzlich werden der Zeitpunkt sowie die Seite, auf der Sie das Formular abgeschickt haben, mit übermittelt.
>
> Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO, soweit Ihre Anfrage mit einem Vertrag oder dessen Anbahnung zusammenhängt, und im Übrigen unser berechtigtes Interesse an der Beantwortung von Anfragen (Art. 6 Abs. 1 lit. f DSGVO).
>
> Das Formular wird über einen von uns selbst betriebenen Dienst („SendSeal") auf der Infrastruktur der Cloudflare, Inc. verarbeitet und direkt an uns weitergeleitet. Die Inhalte werden dabei nicht gespeichert. Gelingt die Zustellung nicht sofort, werden sie verschlüsselt für höchstens etwa eine Stunde zwischengespeichert und danach gelöscht. Ihre Anfrage bewahren wir in unserem [E-Mail-Postfach / Ticketsystem] auf, solange es für die Bearbeitung erforderlich ist, und löschen sie danach, sofern keine gesetzlichen Aufbewahrungspflichten bestehen.
>
> Zum Schutz vor Missbrauch wird Ihre IP-Adresse kurzzeitig in gekürzter, gehashter Form verwendet, um die Zahl der Anfragen pro Minute zu begrenzen. Sie wird nicht gespeichert (Art. 6 Abs. 1 lit. f DSGVO, berechtigtes Interesse an einem sicheren Betrieb).

## Baustein 2: Cloudflare als Auftragsverarbeiter

> **Cloudflare**
>
> Für den Betrieb des Kontaktformulars nutzen wir Dienste der Cloudflare, Inc., 101 Townsend St., San Francisco, CA 94107, USA. Cloudflare verarbeitet die Daten in unserem Auftrag; mit Cloudflare besteht ein Vertrag zur Auftragsverarbeitung nach Art. 28 DSGVO. Eine Übermittlung in die USA ist nicht ausgeschlossen. Cloudflare ist nach dem EU-US Data Privacy Framework zertifiziert; ergänzend gelten die Standardvertragsklauseln der EU-Kommission. Weitere Informationen: https://www.cloudflare.com/privacypolicy/

Hinweis für Betreiber: Der Vertrag zur Auftragsverarbeitung (Data Processing Addendum) ist bei Cloudflare Teil der Nutzungsbedingungen und gilt auch im Free-Plan. Zertifizierung und Adresse vor der Verwendung prüfen.

## Baustein 3: Schutz vor Spam (Cloudflare Turnstile)

Nur, wenn Turnstile im Formular eingeschaltet ist.

> **Cloudflare Turnstile**
>
> Zum Schutz vor automatisierten Anfragen (Spam) verwenden wir Cloudflare Turnstile. Turnstile prüft anhand technischer Merkmale Ihres Browsers (z. B. IP-Adresse, Browser-Informationen), ob die Anfrage von einem Menschen stammt. Dabei werden keine Cookies zu Werbezwecken gesetzt. Rechtsgrundlage ist unser berechtigtes Interesse an der Abwehr von Missbrauch (Art. 6 Abs. 1 lit. f DSGVO). Anbieter ist die Cloudflare, Inc. (siehe oben). Weitere Informationen: https://www.cloudflare.com/turnstile-privacy-policy/

Hinweis für Betreiber: Ob für Turnstile eine Einwilligung (TTDSG/TDDDG, § 25) nötig ist, wird unterschiedlich bewertet. Im Zweifel prüfen lassen.

## Baustein 4: Zustellwege

Nur die Kanäle übernehmen, die tatsächlich verbunden sind.

> **Weiterleitung der Anfragen**
>
> Ihre Anfrage wird an folgende Dienste weitergeleitet, über die wir sie empfangen:

| Kanal | Text |
|---|---|
| E-Mail (Cloudflare) | > per E-Mail über den Cloudflare Email Service an unser Postfach bei [Anbieter des Postfachs]. |
| E-Mail (SMTP) | > per E-Mail über den Mailserver von [Anbieter, Sitz] an unser Postfach. |
| Telegram | > als Nachricht im Messenger Telegram (Telegram FZ-LLC, Dubai, Vereinigte Arabische Emirate). Für die VAE liegt kein Angemessenheitsbeschluss der EU vor. |
| Slack | > in den Chat-Dienst Slack (Slack Technologies, LLC bzw. Salesforce; für Kunden in der EU: Slack Technologies Limited, Dublin, Irland). |
| Microsoft Teams | > in Microsoft Teams (Microsoft Ireland Operations Limited, Dublin, Irland). |
| Discord | > in den Chat-Dienst Discord (Discord Inc., San Francisco, USA). |
| ntfy | > als Push-Nachricht über den Dienst ntfy ([ntfy.sh, betrieben von Philipp C. Heckel, USA] bzw. [eigener Server]). |
| Signal | > als Nachricht im Messenger Signal (Signal Technology Foundation, USA) über eine von uns betriebene Schnittstelle. |
| Webhook | > an ein von uns betriebenes System ([Name, z. B. CRM / Ticketsystem]). |

> Rechtsgrundlage ist dieselbe wie für das Kontaktformular. Mit den Anbietern bestehen, soweit erforderlich, Verträge zur Auftragsverarbeitung.

Hinweis für Betreiber: Chat-Dienste wie Telegram oder Discord sind für vertrauliche Inhalte nur bedingt geeignet. Mit Ende-zu-Ende-Verschlüsselung (Baustein 5) bekommen sie nur einen Link auf die verschlüsselte Nachricht bzw. einen verschlüsselten Block, aber nicht den Inhalt.

## Baustein 5: Ende-zu-Ende-Verschlüsselung

Nur bei Formularen mit eingeschalteter Verschlüsselung.

> **Verschlüsselte Übertragung**
>
> Die Inhalte dieses Formulars werden bereits in Ihrem Browser verschlüsselt, bevor sie abgeschickt werden. Nur wir können sie mit unserem privaten Schlüssel lesen. Weder Cloudflare noch die in Baustein 4 genannten Zustelldienste haben Zugriff auf den Inhalt. Unverschlüsselt bleiben nur [die Felder, die nicht verschlüsselt werden, z. B. „Betreff" / keine] sowie Zeitpunkt und Herkunftsseite.

## Baustein 6: Datei-Anhänge

Nur, wenn Datei-Uploads für das Formular eingeschaltet sind.

> **Datei-Anhänge**
>
> Wenn Sie dem Formular Dateien beifügen, werden diese verschlüsselt im Speicherdienst R2 der Cloudflare, Inc. abgelegt. Wir erhalten einen Link zum Abruf. Die Dateien werden nach [7] Tagen automatisch gelöscht. Bitte senden Sie uns nur Dateien, die für Ihre Anfrage erforderlich sind.

## Baustein 7: Hinweis direkt am Formular

Kurz und neben dem Absende-Knopf. Ein Pflicht-Häkchen ist meist nicht nötig, wenn die Rechtsgrundlage nicht die Einwilligung ist.

> Mit dem Absenden werden Ihre Angaben zur Bearbeitung Ihrer Anfrage an uns übermittelt. Details in der [Datenschutzerklärung](/datenschutz).

Fertige Formulare von SendSeal haben dafür unter **Gestaltung** das Feld *Link zur Datenschutzerklärung*. Ist es gesetzt, erscheint ein Pflicht-Häkchen „Ich habe die Datenschutzerklärung gelesen". Wer kein Häkchen möchte, lässt das Feld leer und schreibt den Hinweis in den Einleitungstext.

## Für Dienstleister

Richtet jemand SendSeal im Cloudflare-Konto eines Kunden ein und betreut es weiter (Dashboard-Zugang, Updates), kann er Auftragsverarbeiter des Kunden sein. Dann gehört ein Vertrag nach Art. 28 DSGVO zwischen beiden dazu. Hat der Dienstleister keinen Zugang mehr zum Konto, entfällt das in der Regel.

Ins Verzeichnis von Verarbeitungstätigkeiten des Betreibers gehört: Zweck „Bearbeitung von Kontaktanfragen", Kategorien der Daten (Formular-Felder, technische Daten laut Tabelle oben), Empfänger (Cloudflare, gewählte Zustelldienste), Löschfristen und als technische Maßnahmen Transportverschlüsselung, verschlüsselte Kanal-Ziele, optional Ende-zu-Ende-Verschlüsselung, Zugangsschutz über Cloudflare Access.
