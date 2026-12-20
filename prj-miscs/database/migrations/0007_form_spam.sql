-- v0.41.0: Spam-Score pro Formular.
-- JSON: { "mode": "off" | "mark" | "drop", "threshold": 1–20 }; NULL = aus
ALTER TABLE forms ADD COLUMN spam_settings TEXT;
