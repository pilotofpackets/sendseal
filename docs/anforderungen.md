# Technische Spezifikation: Cloudflare-Native Form-Backend v0.1.0

## 📝 Dokumenten-Metadaten
* **Rolle:** Senior Web Developer & Infrastructure Administrator
* **Architektur-Ansatz:** Cloudflare-Native Serverless & Edge First
* **Version:** `v0.1.0` (Feature Added: Core Cloudflare & D1 Spec, RBAC, Repo-Structure)

---

## 🚀 1. Management Summary & Zielsetzung

Dieses Dokument beschreibt die Architektur und das Repository-Design für einen hochskalierbaren, extrem kosteneffizienten **Formspree-Klon**. Als Grundlage dient der **Cloudflare-Stack** (**Workers** für Compute, **D1** als relationale SQL-Datenbank). 

Da der E-Mail-Versand (SMTP, SendGrid, Mailgun etc.) entkoppelt über externe APIs oder Drittanbieter-Relays erfolgt, entfällt der Bedarf für klassische, teure Server-Infrastrukturen (VPS). Das gesamte System operiert direkt an der Edge.

### 🔋 Free-Tier Optimierung (D1 / Workers)
Aufgrund der strengen Free-Tier-Limits von Cloudflare (insb. 5 Millionen Lese- und 100.000 Schreibzugriffe pro Tag bei D1) wird die Architektur konsequent auf **Ressourcensparsamkeit** getrimmt:
* **Write-Minimierung:** Formulardaten werden **niemals persistent in der Datenbank gespeichert** (No-Storage Proxy-Prinzip). Sie werden im Worker-Memory verarbeitet und direkt an den Mail-Provider gestreamt.
* **Read-Caching:** Die Zuordnung von `form_id` zu den Kunden- und Routing-Informationen wird aggressiv via **Cloudflare KV** oder In-Memory-Caching im Worker zwischengespeichert, um D1-Datenbankabfragen (Reads) bei jedem Formular-Inbound gegen Null zu senken.

---

## 📁 2. Repository-Struktur (Monorepo)

Das Repository ist als professionelles Monorepo organisiert. Es trennt Concerns strikt nach funktionalen Layers, um Wartbarkeit, CI/CD-Pipelines und lokale Entwicklung sauber zu isolieren.

```
├── .github/                # CI/CD Workflows (Syntax-Checks, Deployment)
├── apps/
│   ├── backend/            # Cloudflare Worker Code (Wrangler, Hono API)
│   └── frontend/           # Admin-Dashboard (Vite, React/Svelte/Vue)
├── infrastructure/         # Terraform / Wrangler Environments (Dev, Prod)
├── packages/               # Shared Utilities / Shared Types
├── prj-miscs/              # Wiederverwendbare, projektunabhängige Assets (z.B. SQL-Snippets, Docker-Dev-Mail-Server)
├── tools/                  # Build-Skripte, Migrations-Tools, CLI-Hilfsmittel
├── package.json            # Monorepo Workspace Konfiguration
└── README.md               # Diese Spezifikation
```

---

## 🔐 3. Identitäts- & Rechtemanagement (RBAC)

Das Admin-Menü verfügt über eine native User- und Rollenverwaltung, die direkt in der Cloudflare D1 Instanz abgebildet wird. Wir starten mit einer zweistufigen Hierarchie:

### Rollen-Definition
1. **Admin (Rolle `0`):** Voller Systemzugriff. Kann Benutzer anlegen, Passwörter zurücksetzen, Rollen verändern, globale SMTP/API-Mail-Gateways konfigurieren und alle Form-Mappings einsehen.
2. **User (Rolle `1`):** Eingeschränkter Zugriff. Kann nur die ihm explizit zugewiesenen Form-IDs verwalten, Log-Statistiken einsehen und Destinations (Ziel-E-Mails) für eigene Formulare ändern.

### Minimales Datenbankschema (D1)
```sql
-- prj-miscs/database/schema.sql
CREATE TABLE roles (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);

INSERT INTO roles (id, name) VALUES (0, 'Admin'), (1, 'User');

CREATE TABLE users (
    id TEXT PRIMARY KEY, -- UUID
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role_id INTEGER NOT NULL REFERENCES roles(id),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE forms (
    id TEXT PRIMARY KEY, -- Die öffentliche Form-ID (UUID)
    user_id TEXT NOT NULL REFERENCES users(id),
    target_email TEXT NOT NULL,
    custom_redirect TEXT, -- _next URL
    is_active INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

---

## 🛠️ 4. Qualitätssicherung (Testing-Strategie)

Um die Pipeline schlank und die Entwicklungsgeschwindigkeit hoch zu halten, verzichten wir bewusst auf schwerfällige Integrationstests (wie Playwright, lokale Express-Instanzen oder emulierte Browser-Szenarien).

### Testing-Scope:
* **Syntax- & Type-Checks:** Validierung mittels TypeScript (`tsc --noEmit`) und ESLint im Pre-Commit-Hook sowie in der CI/CD-Pipeline.
* **Wrangler Validation:** Automatische Syntax- und Konfigurationsprüfung der `wrangler.toml` vor jedem Edge-Deployment.

---

## 📦 5. Das "prj-miscs" Verzeichnis
Alle Werkzeuge und Konfigurationen, die universell einsetzbar sind, wandern strikt in dieses Verzeichnis, um die Business-Logik im Kern-Repository sauber zu halten:
* `/prj-miscs/database/`: Globale SQL-Initialisierungsskripte.
* `/prj-miscs/smtp-test-server/`: Ein lokales Docker-Compose-Setup für einen Test-Mailserver (z. B. Mailpit), um Mail-Inbounds lokal ohne Gmail-Kontingent-Verbrauch zu testen.

---

## 🔄 6. Release- & Versionierungs-Regeln

Das Projekt folgt einer strikten, an SemVer angelehnten Versionierungs-Infrastruktur. **Die aktuellste Versionsnummer muss zwingend in der Fußzeile des Admin-Frontends ausgegeben werden.**

### Format: `vX.Y.Z`
* **`X` (Major Release):** Exklusiv vom Product Owner / Auftraggeber vorgegeben. Technischer Start bei `0`.
* **`Y` (Feature Added):** Wird bei jeder funktionalen Erweiterung inkrementiert (z. B. Integration neuer Mail-Provider, RBAC-Erweiterung).
* **`Z` (Bugfix):** Inkrementierung bei reinen Fehlerbehebungen, Syntax-Korrekturen oder Security-Patches.

***

### 📄 Fußzeile / Footer-Spezifikation
```
© 2026 Cloudflare-Native Formspree-Klon | Systemstatus: Operational | Version v0.1.0
```
