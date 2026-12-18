# prj-miscs

Wiederverwendbare, projektunabhängige Hilfsmittel (siehe [Anforderungen, Abschnitt 5](../docs/anforderungen.md)).

| Ordner | Inhalt |
|---|---|
| `database/migrations/` | D1-Migrationen (Quelle der Wahrheit für das Schema), anwenden mit `pnpm --filter @sendseal/backend db:migrate:local` bzw. `:remote` |
| `smtp-test-server/` | Mailpit per Docker Compose: lokaler Test-Mailserver mit Web-Oberfläche, z. B. für den späteren SMTP-Transport |
