-- v0.42.0: Fehlgeschlagene Zustellungen, Zustand der Kanäle und Systemeinstellungen.

-- Endgültig fehlgeschlagene Zustellungen (nach Retries und Ersatzkanal). Metadaten immer;
-- die Einsendung nur, wenn die Aufbewahrung eingeschaltet ist – verschlüsselt mit SECRETS_KEY
-- (Kontext "failure:<id>") und nur bis expires_at, danach löscht der tägliche Cron sie.
CREATE TABLE delivery_failures (
    id            TEXT PRIMARY KEY,
    form_id       TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    route_id      TEXT,
    channel_id    TEXT REFERENCES channels(id) ON DELETE SET NULL,
    channel_type  TEXT NOT NULL,
    channel_label TEXT NOT NULL,
    submission_id TEXT NOT NULL,
    error         TEXT NOT NULL,
    attempts      INTEGER NOT NULL DEFAULT 1,
    payload       TEXT,
    expires_at    TEXT,
    failed_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    resent_at     TEXT
);
CREATE INDEX idx_delivery_failures_form ON delivery_failures(form_id, failed_at);
CREATE INDEX idx_delivery_failures_expires ON delivery_failures(expires_at) WHERE payload IS NOT NULL;

-- Zustand pro Kanal: aufeinanderfolgende Fehlschläge, letzter Fehler, wann alarmiert wurde
CREATE TABLE channel_health (
    channel_id     TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,
    fail_count     INTEGER NOT NULL DEFAULT 0,
    last_error     TEXT,
    last_failed_at TEXT,
    last_ok_at     TEXT,
    alerted_at     TEXT
);

-- Systemweite Einstellungen (nur Admins): Alarm-Kanal, Aufbewahrung, Schwellwert
CREATE TABLE settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
