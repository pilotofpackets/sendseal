-- SendSeal – API-Schlüssel für die REST-API /v1 (v0.28.0)
-- Die Tabelle api_keys stammt aus 0001 (prefix, key_hash, last_used_at), hier kommen Name, Berechtigung und Ablauf dazu.
-- Gespeichert wird nur der SHA-256-Hash. Der Schlüssel selbst wird einmal angezeigt und ist danach nicht wiederherstellbar.

ALTER TABLE api_keys ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE api_keys ADD COLUMN scope TEXT NOT NULL DEFAULT 'read' CHECK (scope IN ('read', 'write'));
ALTER TABLE api_keys ADD COLUMN expires_at TEXT;    -- NULL = läuft nicht ab

CREATE INDEX idx_api_keys_user ON api_keys(user_id);
