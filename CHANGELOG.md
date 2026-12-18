# Changelog

Alle Änderungen pro Version. Format angelehnt an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung laut [Spezifikation](docs/anforderungen.md#-6-release---versionierungs-regeln).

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
