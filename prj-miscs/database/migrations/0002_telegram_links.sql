-- SendSeal – Telegram per Deep-Link verknüpfen (v0.21.0)
-- Einmal-Token mit kurzer Laufzeit: Der Benutzer öffnet t.me/<bot>?start=<token>,
-- der Bot bekommt /start <token> und legt den Kanal mit der Chat-ID an.

CREATE TABLE telegram_links (
    token      TEXT PRIMARY KEY,                    -- zufällig, nur einmal gültig
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label      TEXT,                                -- gewünschte Bezeichnung, sonst Chat-Name
    expires_at TEXT NOT NULL,
    channel_id TEXT REFERENCES channels(id) ON DELETE SET NULL,  -- gesetzt, sobald verknüpft
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_telegram_links_expires ON telegram_links(expires_at);
