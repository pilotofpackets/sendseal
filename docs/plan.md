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

- Queues mit Retries und Dead-Letter-Queue
- Admin-Dashboard (**Svelte** + Vite) hinter Cloudflare Access, mit Versionsnummer im Footer
- Telegram per Deep-Link verknüpfen
- `embed.js` mit SRI-Hashes und versionierten Builds
- **E2E Stufe 2:** Web-Modus (HPKE) mit Entschlüsselungsseite

## Meilenstein 3 – Komfort

- Routing-Regeln und Vorlagen pro Kanal
- Datei-Uploads über R2 (bei E2E im Browser verschlüsselt)
- Kontakt-Widget (schwebender Button)
- REST-API mit API-Keys
- SMTP-Transport für einen eigenen Mailserver (optional, nicht Standard)

## Meilenstein 4 – Auslieferung an Kunden

- „Deploy to Cloudflare"-Button und Setup-Skript
- Update-Weg mit automatischen D1-Migrationen
- Installations-Anleitung und Datenschutz-Textbausteine
