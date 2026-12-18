# Changelog

Alle Änderungen pro Version. Format angelehnt an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung laut [Spezifikation](docs/anforderungen.md#-6-release---versionierungs-regeln).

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
