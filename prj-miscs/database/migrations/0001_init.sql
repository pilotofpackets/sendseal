-- SendSeal – Initiales Schema (D1 / SQLite)
-- Basiert auf docs/anforderungen.md (roles, users, forms) und docs/konzept.md (Abschnitt 7).
-- Abweichung zur Spezifikation: forms.target_email entfällt, Ziele liegen in channels/form_routes.
-- Formular-Inhalte werden NIE gespeichert (No-Storage-Prinzip).

PRAGMA foreign_keys = ON;

CREATE TABLE roles (
    id   INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);

INSERT INTO roles (id, name) VALUES (0, 'Admin'), (1, 'User');

CREATE TABLE users (
    id            TEXT PRIMARY KEY,                 -- zufällige ID
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT,                             -- NULL, wenn Login über Cloudflare Access
    role_id       INTEGER NOT NULL DEFAULT 1 REFERENCES roles(id),
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE forms (
    id                 TEXT PRIMARY KEY,            -- öffentliche Form-ID (nicht erratbar)
    user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name               TEXT NOT NULL DEFAULT 'Unbenannt',
    is_active          INTEGER NOT NULL DEFAULT 1,
    redirect_url       TEXT,                        -- Standard-Redirect nach Erfolg (_next)
    allowed_origins    TEXT NOT NULL DEFAULT '[]',  -- JSON-Array; leer = alle Origins erlaubt
    turnstile_required INTEGER NOT NULL DEFAULT 0,
    e2e_mode           TEXT NOT NULL DEFAULT 'off' CHECK (e2e_mode IN ('off', 'pgp', 'hpke')),
    e2e_plain_fields   TEXT NOT NULL DEFAULT '[]',  -- JSON-Array erlaubter Klartext-Felder
    created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_forms_user ON forms(user_id);

CREATE TABLE channels (
    id               TEXT PRIMARY KEY,
    user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type             TEXT NOT NULL,                 -- email | telegram | slack | teams | discord | webhook
    label            TEXT NOT NULL,
    config_encrypted TEXT NOT NULL,                 -- AES-GCM (siehe packages/shared/src/crypto.ts)
    verified_at      TEXT,                          -- NULL = noch nicht bestätigt, wird nicht beliefert
    created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_channels_user ON channels(user_id);

CREATE TABLE form_routes (
    id                  TEXT PRIMARY KEY,
    form_id             TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    channel_id          TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    condition           TEXT,                       -- JSON-Regel (Meilenstein 3), NULL = immer
    template            TEXT,                       -- optionale Vorlage
    fallback_channel_id TEXT REFERENCES channels(id) ON DELETE SET NULL,
    position            INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_routes_form ON form_routes(form_id, position);

CREATE TABLE form_keys (
    id          TEXT PRIMARY KEY,                   -- = kid im Envelope
    form_id     TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    alg         TEXT NOT NULL CHECK (alg IN ('pgp', 'hpke-x25519-aes256gcm')),
    public_key  TEXT NOT NULL,                      -- nur der ÖFFENTLICHE Schlüssel
    fingerprint TEXT NOT NULL,
    label       TEXT,
    active      INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_keys_form ON form_keys(form_id, active);

CREATE TABLE api_keys (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    prefix       TEXT NOT NULL,
    key_hash     TEXT NOT NULL UNIQUE,              -- SHA-256, nie der Klartext
    last_used_at TEXT,
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
