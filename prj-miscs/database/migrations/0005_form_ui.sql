-- v0.30.0: Gestaltung fertiger Formulare (eingebettet, Pop-up, Widget, gehostete Seite, iframe).
-- JSON: { "title", "intro", "fields": [...], "submit", "color", "success", "privacyUrl", "hostedPage" }; NULL = Standard
ALTER TABLE forms ADD COLUMN ui_settings TEXT;
