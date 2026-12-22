# SendSeal

**Sicher einsammeln, versiegelt weiterleiten.**

SendSeal ist ein selbst gehostetes Form-Backend auf Cloudflare, ähnlich wie Formspree, FormSubmit oder Web3Forms. Du bindest ein Formular auf einer beliebigen Webseite ein. SendSeal nimmt die Einsendungen entgegen, sortiert Spam aus und leitet sie weiter an **E-Mail, Telegram, Slack, Microsoft Teams, Discord oder einen Webhook**.

> 🚧 **Status:** Alle vier Meilensteine sind umgesetzt (MVP, Sicherheit und E2E, Komfort, Auslieferung an Kunden). Alles ist lokal getestet, aber **noch nicht auf Cloudflare deployt**. Siehe [Umsetzungsplan](docs/plan.md) und [Installation](docs/installation.md).

## Was SendSeal anders macht

- 🔐 **Ende-zu-Ende-Verschlüsselung (optional):** Die Nachricht wird schon im Browser verschlüsselt. Server, Mail-Anbieter und Chat-Dienste sehen nur Chiffretext.
- 🗄️ **Keine Speicherung:** Nachrichten werden nur weitergeleitet, nie in der Datenbank abgelegt.
- 📣 **Mehrere Kanäle gleichzeitig:** eine Einsendung an Mail *und* Telegram *und* Slack, mit Ersatzkanal, wenn einer ausfällt.
- ☁️ **Nur Cloudflare, kein eigener Server:** Workers, D1, KV, Email Service und Turnstile. Jede Installation läuft autark im eigenen Cloudflare-Konto, im Free-Tier.
- 🛡️ **Spam-Schutz:** Honeypot, Origin-Allowlist, Rate Limit und Cloudflare Turnstile.

## So wird es eingebunden

```html
<form action="https://f.sendseal.de/f/DEINE_FORM_ID" method="POST">
  <input type="text"  name="name" required>
  <input type="email" name="email" required>
  <textarea name="message" required></textarea>
  <input type="text" name="_gotcha" style="display:none" tabindex="-1" autocomplete="off">
  <button type="submit">Senden</button>
</form>
```

Oder mit JavaScript (AJAX, optional mit E2E-Verschlüsselung):

```html
<script src="https://f.sendseal.de/embed.js" data-form="DEINE_FORM_ID" defer></script>
<form data-sendseal> ... </form>
```

Mit Ende-zu-Ende-Verschlüsselung (Formular serverseitig als E2E-Formular eingerichtet): `embed.js` per SRI-Hash und den Fingerprint des öffentlichen Schlüssels fest ins HTML schreiben. So fällt ein ausgetauschtes Skript oder ein ausgetauschter Schlüssel auf. Den fertigen Code liefert das Dashboard.

```html
<script src="https://f.sendseal.de/v/0.27.0/embed.js" integrity="sha384-..." crossorigin="anonymous" defer></script>
<form data-sendseal="DEINE_FORM_ID" data-fingerprint="AF31 81CE 398E 642C ..." method="dialog">
  ...
  <div class="cf-turnstile" data-sitekey="..."></div>  <!-- bei E2E Pflicht -->
</form>
```

Oder ganz ohne eigenes HTML als **fertiges Formular**, gestaltet im Dashboard:

```html
<script src="https://f.sendseal.de/embed.js" defer></script>
<div data-sendseal-form="DEINE_FORM_ID"></div>                       <!-- eingebettet -->
<button data-sendseal-open="DEINE_FORM_ID">Kontakt</button>          <!-- als Pop-up -->
```

Außerdem: schwebender Kontakt-Button, eigene Formularseite `/f/<id>` (mit QR-Code), iframe und klassisch ohne JavaScript. Alle Varianten: [Einrichtung, Abschnitt 8](docs/setup.md#8-auf-der-webseite-einbinden).

Details zu Steuerfeldern wie `_subject` und `_next`: [Konzept, Abschnitt 3](docs/konzept.md#3-einbindung-auf-webseiten-developer-experience).

## Aufbau des Repos

```
apps/
  backend/      Cloudflare Worker (Hono): Formular-Endpunkt, Kanäle, Admin-API, REST-API
  dashboard/    Dashboard (Svelte + Vite) unter /admin/
  open/         Entschlüsselungsseite für den E2E-Web-Modus unter /open/ (ohne Login, ohne Netz)
packages/
  shared/       gemeinsame Typen, Version, Krypto-Helfer
  channels/     ein Adapter pro Kanal (E-Mail, Telegram, Slack, ...)
  embed/        embed.js für Webseiten (inkl. E2E-Verschlüsselung)
  hpke/         E2E-Web-Modus: HPKE (RFC 9180), Schlüssel-Backup, Link-Format
prj-miscs/      Datenbank-Schema, lokaler Test-Mailserver (Mailpit)
tools/          CLI zum Einrichten (Formulare, Kanäle, PGP-Schlüssel), release-tags.sh
docs/           Konzept und Umsetzungsplan
```

## Entwicklung

Voraussetzungen: Node.js 22+, pnpm (Version aus `package.json`), ein Cloudflare-Konto für das Deployment.

```bash
pnpm install
```

```bash
pnpm verify
```

`pnpm verify` führt Typecheck, Lint und `wrangler deploy --dry-run` aus. Die GitHub-Actions-CI macht dasselbe, startet aber nur manuell, damit keine Actions-Minuten verbraucht werden.

```bash
pnpm --filter @sendseal/backend dev
```

## Installieren

**Ohne Rechner, ganz im Browser:** Der Button legt im eigenen GitHub-Konto ein Repository mit den Einstellungen an. Cloudflare Workers Builds deployt daraus bei jedem Build die neueste SendSeal-Version, mit Datenbank, Cache, Warteschlangen und Migrationen. Mit einem Deploy Hook installiert SendSeal neue Versionen danach selbst.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/pilotofpackets/sendseal/tree/main/deploy)

Wie das zusammenspielt, steht in der Einrichtung ([Deploy-Button und Workers Builds](docs/setup.md#ohne-rechner-deploy-button-und-workers-builds)).

**Mit Rechner:** ein Befehl im eigenen Cloudflare-Konto. Er fragt Absender, Admin, Domain und Impressum ab, legt alles an und deployt:

```bash
pnpm install && pnpm --filter @sendseal/backend exec wrangler login && pnpm cli setup
```

Updates: `git pull && pnpm install && pnpm --filter @sendseal/backend run deploy` (Migrationen laufen automatisch mit).

Schritt für Schritt, ohne Rechner, mit E-Mail-Versand, Login und automatischen Updates: **[docs/installation.md](docs/installation.md)**. Alle Details: [docs/setup.md](docs/setup.md). Formulare, Kanäle, Schlüssel und Benutzer verwaltest du im **Dashboard** unter `/admin/` (hinter Cloudflare Access) oder mit dem CLI (`pnpm --silent cli help`). Für Skripte gibt es die REST-API unter `/v1` mit API-Schlüsseln.

## Dokumentation

- [Installation](docs/installation.md): der rote Faden für eine neue Installation ohne Rechner (Deploy-Button), mit E-Mail-Versand, Access, automatischen Updates, Übergabe an Kunden und Fehlerbehebung
- [Einrichtung](docs/setup.md): Schritt für Schritt auf Cloudflare, Kanäle, E2E (Web-Modus und PGP), Einbindung
- [Datenschutz-Textbausteine](docs/datenschutz.md): Vorlagen für die Datenschutzerklärung (keine Rechtsberatung)
- [Admin- und REST-API](docs/api.md): Endpunkte für Formulare, Kanäle, Schlüssel und Benutzer, REST-API mit API-Schlüsseln für Skripte
- [Konzept](docs/konzept.md): Architektur, Kanäle, Sicherheit, E2E, Betriebsmodell
- [Umsetzungsplan](docs/plan.md): Versionen und Meilensteine
- [Anforderungen / technische Spezifikation](docs/anforderungen.md): Rahmenbedingungen (Cloudflare, No-Storage, RBAC, Versionierung)
- [Changelog](CHANGELOG.md)

## Versionierung

`vX.Y.Z`: `X` setzt der Auftraggeber, `Y` steigt bei jeder neuen Funktion, `Z` bei Bugfixes. Jede Version ist ein eigener Pull Request bzw. Merge-Commit `Merge vX.Y.Z: …` auf `main`. Zu jeder Version gehört eine unveränderliche `embed.js` unter `packages/embed/releases/` (`pnpm --filter @sendseal/embed release`). Fehlende GitHub-Releases/Tags legt `tools/release-tags.sh` an.

## Lizenz

[GNU AGPL, Version 3](LICENSE) (`AGPL-3.0-only`), Copyright (C) 2026 pilotofpackets.

Du darfst SendSeal nutzen, ändern und weitergeben, auch gewerblich. Wer eine **geänderte** Version anderen über das Netz bereitstellt, muss ihnen auch deren Quellcode anbieten. Verbindlich ist der Lizenztext. Mitgelieferte Bibliotheken behalten ihre eigenen Lizenzen (MIT, ISC und LGPL-3.0+ für OpenPGP.js).

## Impressum

[Impressum · Imprint](IMPRESSUM.md): Vorlage mit Platzhaltern. Das Impressum einer Installation wird bei der Installation gesetzt.
