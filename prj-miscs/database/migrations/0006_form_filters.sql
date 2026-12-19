-- v0.31.0: Filter pro Formular (verwerfen / als Spam markieren), laufen vor den Routen.
-- JSON: [{ "label", "condition": { "match", "rules": [...] }, "action": "drop" | "spam" }]; NULL = keine
ALTER TABLE forms ADD COLUMN filters TEXT;
