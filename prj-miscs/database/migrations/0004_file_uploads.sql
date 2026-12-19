-- v0.29.0: Datei-Uploads über R2 (optional). NULL = Formular nimmt keine Dateien an.
-- JSON: { "maxFiles": 3, "maxFileMb": 5, "types": ["pdf", …], "retentionDays": 7 }
ALTER TABLE forms ADD COLUMN file_settings TEXT;
