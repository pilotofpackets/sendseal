# SendSeal – Umsetzungsplan

> Grundlage: [`konzept.md`](konzept.md) (Was und Warum) und [`anforderungen.md`](anforderungen.md) (technische Rahmenbedingungen).
> Dieses Dokument beschreibt das **Wie und in welcher Reihenfolge**.

## Arbeitsweise

- **Kleine Versionen:** Jede Funktion bekommt eine eigene Version. Laut Spezifikation steigt `Y` bei jeder neuen Funktion und `Z` bei Bugfixes. Nur der Auftraggeber setzt `X`.
- **Ein Merge pro Version:** Entwickelt wird auf einem Feature-Branch. Jede Version kommt als eigener Pull Request bzw. Merge-Commit `Merge vX.Y.Z: <Titel>` nach `main`.
- **Tags / Releases:** In der Cloud-Umgebung, in der Claude arbeitet, lassen sich keine Tags pushen. Fehlende Releases legt `tools/release-tags.sh` lokal nach (braucht die `gh` CLI).
- **Prüfung:** `pnpm typecheck`, `pnpm lint` und `wrangler deploy --dry-run`, laut Spezifikation ohne Integrationstests.
  ⚠️ Echte Ende-zu-Ende-Tests auf Cloudflare sind **erst möglich, wenn wieder Test-Kontingent da ist**. Bis dahin ist der Code nur statisch geprüft.
- **Versionsnummer** steht an genau einer Stelle (`packages/shared/src/version.ts`). Sie wird unter `/health` ausgeliefert und später im Footer des Dashboards angezeigt.
- Änderungen pro Version: [`CHANGELOG.md`](../CHANGELOG.md).

## Meilenstein 1 – MVP „Es kommt an" (nur für mich) ✅

Umgesetzt und lokal getestet (`wrangler dev`, Headless-Chromium). **Offen:** erstes echtes Deployment auf Cloudflare nach [setup.md](setup.md).

| Version | Inhalt | Status |
|---|---|---|
| `v0.1.1` | Doku: README, Umsetzungsplan, Changelog | ✅ |
| `v0.2.0` | Monorepo-Gerüst: pnpm workspaces, TypeScript, ESLint, Wrangler, Hono mit `/health`, CI, Mailpit für lokale Tests | ✅ |
| `v0.3.0` | Datenbank: D1-Schema und Migrationen, AES-GCM-Verschlüsselung für Kanal-Secrets | ✅ |
| `v0.4.0` | Form-Config laden: D1 mit KV-Cache | ✅ |
| `v0.5.0` | Ingest-Endpunkt `POST /f/:formId`: Formdaten/JSON einlesen, Limits, Steuerfelder, Redirect- bzw. JSON-Antwort, CORS | ✅ |
| `v0.6.0` | Schutz: Origin-Allowlist, Honeypot, Rate Limit, Turnstile | ✅ |
| `v0.7.0` | Kanal-Framework: Adapter-Schnittstelle, Darstellung und Escaping, Dispatcher (Fan-out, Fallback, `waitUntil`) | ✅ |
| `v0.8.0` | Kanal **E-Mail** (Cloudflare Email Routing `send_email`) | ✅ |
| `v0.9.0` | Kanal **Telegram** | ✅ |
| `v0.10.0` | Kanäle **Slack** und **Discord** | ✅ |
| `v0.11.0` | Kanal **Microsoft Teams** (Workflows-Webhook, Adaptive Card) | ✅ |
| `v0.12.0` | Kanal **Webhook** (HMAC-Signatur, SSRF-Schutz) | ✅ |
| `v0.13.0` | `embed.js`: AJAX-Versand, Statusmeldungen, Honeypot, Zeitprüfung | ✅ |
| `v0.14.0` | **E2E Stufe 1:** PGP-Verschlüsselung im Browser, verschlüsselte Mail, Hinweis in Chat-Kanälen | ✅ |
| `v0.15.0` | CLI zum Einrichten (Forms, Kanäle, PGP-Schlüssel), Setup-Anleitung, Statistik über Analytics Engine | ✅ |

## Meilenstein 2 – Zuverlässig & bedienbar

| Version | Inhalt | Status |
|---|---|---|
| `v0.16.0` | Zustellung über **Queues**: ein Job pro Kanal, Backoff, Ersatzkanal, Dead-Letter-Queue | ✅ |
| `v0.17.0` | **Admin-API** `/api/*` hinter Cloudflare Access, Rollen Admin/User | ✅ |
| `v0.18.0` | **Dashboard** (Svelte + Vite): Grundgerüst, Formulare, Version im Footer | ✅ |
| `v0.19.0` | Dashboard: Kanäle, Routen, Test-Senden | ✅ |
| `v0.20.0` | Dashboard: PGP-Schlüssel und E2E-Einstellungen | ✅ |
| `v0.21.0` | **Telegram** per Deep-Link verknüpfen | ✅ |
| `v0.22.0` | `embed.js` versioniert mit **SRI**-Hashes | ✅ |
| `v0.23.0` | **E2E Stufe 2 (Web-Modus), Teil 1:** HPKE-Paket, Schlüssel im Browser erzeugen mit Passwort-Backup, Entschlüsselungsseite `/open/` | ✅ |
| `v0.24.0` | **E2E Stufe 2, Teil 2:** Verschlüsseln in `embed.js`, Annahme im Server, Link „Nachricht öffnen“ in Mail und Chat-Kanälen | ✅ |

## Meilenstein 3 – Komfort

| Version | Inhalt | Status |
|---|---|---|
| `v0.25.0` | **Routing-Regeln** pro Kanal: immer / nur wenn … / sonst | ✅ |
| `v0.26.0` | **Vorlagen** pro Kanal: eigener Betreff und Text mit Platzhaltern | ✅ |
| `v0.27.0` | **Kontakt-Widget**: schwebender Button mit fertigem Formular | ✅ |
| `v0.28.0` | **REST-API mit API-Keys** (ohne Cloudflare Access, für Skripte und Automationen) | ✅ |
| `v0.29.0` | **Datei-Uploads** über R2 mit automatischer Löschung (bei E2E im Browser verschlüsselt) | ✅ |
| `v0.30.0` | **Einbindungs-Varianten**: eingebettetes Formular, Pop-up an eigenem Button, gehostete Formularseite (Link/QR), iframe – alles im Dashboard zum Kopieren | ✅ |
| `v0.31.0` | **Regelwerk**: Schlagwort in beliebigem Feld, „eines von“-Listen, Seite/Pfad als Herkunft, Aktionen verwerfen/Spam, Regeltester im Dashboard | ✅ |
| `v0.32.0` | **SMTP-Transport** für einen eigenen Mailserver (optional, nicht Standard) | ✅ |

## Meilenstein 4 – Auslieferung an Kunden

| Version | Inhalt | Status |
|---|---|---|
| `v0.33.0` | **Setup-Skript** und „Deploy to Cloudflare“-Button | ✅ |
| `v0.34.0` | **Update-Weg** mit automatischen D1-Migrationen und Hinweis im Dashboard | ✅ |
| `v0.35.0` | **Installations-Anleitung** und **Datenschutz-Textbausteine** | ✅ |

## Meilenstein 5 – Betrieb und Ausbau

| Version | Inhalt | Status |
|---|---|---|
| `v0.36.0` | **Impressum** auf Deutsch und Englisch (`/impressum`, `/imprint`, Repository) | ✅ |
| `v0.37.0` | **Kanäle Signal und ntfy** | ✅ |
| `v0.38.0` | **Mehrere Empfänger und CC** für E-Mail und SMTP | ✅ |
| `v0.39.0` | **Mehrsprachige Formulare** (Deutsch/Englisch) | ✅ |
| `v0.40.0` | **Widget-CSS als Datei** für Webseiten mit strenger CSP | ✅ |
| `v0.41.0` | **Spam-Score** aus Links, Wegwerf-Adressen und weiteren Merkmalen | ✅ |
| `v0.42.0` | **Zustellfehler** im Dashboard (erneut senden) und **Alarm**, wenn ein Kanal ausfällt | ✅ |
| `v0.43.0` | **Statistik in D1** und **Monatsbericht** | ✅ |
| `v0.44.0` | **Export/Import** der Einstellungen und **Konfiguration per Datei** | ✅ |
| `v0.45.0` | **Update-Hinweis** im Dashboard | ✅ |
| `v0.46.0` | Import fragt **fehlende Zugangsdaten** ab, eigene **Dateiauswahl** im Dashboard | ✅ |
| `v0.47.0` | **Impressum-Angaben pro Installation**: keine Vorbelegung, bei der Einrichtung Pflicht | ✅ |
| `v0.47.1` | **Installationsanleitung von Grund auf**: vom leeren Rechner bis zum Livegang, mit Übergabe an Kunden | ✅ |
| `v0.48.0` | **Installation ohne Rechner**: Deploy-Button mit `deploy/`-Vorlage, Workers Builds holt bei jedem Build die neueste Version | ✅ |
| `v0.49.0` | **Automatische Updates** per Deploy Hook | ✅ |
| `v0.50.0` | **Anleitung ohne Rechner** als Hauptweg | ✅ |
| `v0.50.1` | **Impressum im Repository als Vorlage** mit Platzhaltern | ✅ |
| `v0.51.0` | **Abhängigkeiten und Build abgesichert**: alles aktuell, pnpm 12, keine Installationsskripte, Build ohne Cloudflare-Token | ✅ |
| `v0.52.0` | **Sicherheitsaudit des eigenen Codes**: E2E sendet nie Klartext, Rate Limit, SSRF-Schutz, Spam-Score, Dateinamen | ✅ |
| `v0.52.1` | **Repository umbenannt** in `pilotofpackets/sendseal`, jetzt öffentlich | ✅ |
| `v0.52.2` | **E-Mail-Versand über Email Sending** (Subdomain ohne Eingriff in die Hauptdomain), Installation mit vorhandenem Repository, Lizenz AGPL-3.0 | ✅ |
