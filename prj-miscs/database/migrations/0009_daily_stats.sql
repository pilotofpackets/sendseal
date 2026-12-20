-- v0.43.0: Tageszähler pro Formular und Ereignis (received, delivered, failed, spam, filtered, rejected, unrouted).
-- Keine Inhalte, keine IP-Adressen – nur Zahlen. Grundlage für die Statistik im Dashboard und den Monatsbericht.
-- Einträge älter als 400 Tage und solche gelöschter Formulare entfernt der tägliche Cron.
CREATE TABLE daily_stats (
    day     TEXT NOT NULL,              -- UTC, YYYY-MM-DD
    form_id TEXT NOT NULL,
    event   TEXT NOT NULL,
    count   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, form_id, event)
);
CREATE INDEX idx_daily_stats_form ON daily_stats(form_id, day);
