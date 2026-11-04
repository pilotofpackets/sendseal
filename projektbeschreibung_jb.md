# Projektbeschreibung: Self-Hosted Form-Backend („Formspree-Klon“)

Ein leichtgewichtiges, datenschutzkonformes und extrem unkompliziertes Backend-System in **Node.js (Express)**, das Formulardaten von beliebigen Websites entgegennimmt und automatisiert per E-Mail (SMTP) weiterleitet. 

Das Produkt ist gezielt für das **Self-Hosting** konzipiert. Es verzichtet bewusst auf komplexe Datenbank-Cluster oder Nutzer-Dashboards. Stattdessen nutzt es eine dateibasierte Konfiguration und dockt direkt an bestehende Mailserver oder SMTP-Relays (z. B. Gmail, SendGrid, eigener Postfix) an.

---

## 🎯 Kern-Features

* **Zero-Configuration im Frontend:** Kunden müssen lediglich das `action`-Attribut ihres HTML-Formulars auf die Endpoint-URL anpassen.
* **UUID/Form-ID Mapping:** Kundendaten (wie die Ziel-E-Mail-Adresse) sind im Frontend unsichtbar. Die Zuordnung geschieht im Backend über eine eindeutige Formular-ID (`form-id`).
* **Dynamische Felderfassung:** Das System ist komplett agnostisch gegenüber den Formularfeldern. Es liest alle übermittelten `POST`-Parameter dynamisch aus und formatiert sie sauber als Text und HTML-Tabelle in der E-Mail.
* **Smart Reply-To:** Erkennt das System ein Feld mit dem Namen `email` oder `Email`, wird dieses automatisch als `replyTo`-Adresse in der E-Mail gesetzt. Der Kunde kann so im Mail-Programm direkt auf die Nachricht des Website-Besuchers antworten.
* **Custom Redirects (`_next`):** Unterstützt native Weiterleitungen. Übergibt das Formular ein verstecktes Feld namens `_next`, wird der Nutzer nach dem Absenden automatisch auf diese Danke-Seite weitergeleitet.
* **CORS-Enabled:** Standardmäßig so konfiguriert, dass Requests von jeder externen Domain akzeptiert werden (wichtig für den Einsatz auf verschiedenen Kunden-Websites).

---

## 🏗️ Systemarchitektur & Datenfluss

Das System basiert auf einer schlanken 3-Komponenten-Struktur:

```
[ Kunden-Website (HTML-Formular) ]
               │
               │ (HTTP POST mit Formulardaten)
               ▼
   [ Express-Server (Port 3000) ] ◄─── Liest Zuordnung ─── [ config.json ]
               │
               │ (Authentifiziert via .env)
               ▼
     [ SMTP-Server (z. B. Gmail) ]
               │
               │ (E-Mail Zustellung)
               ▼
      [ Kunde / Empfänger ]
```

1. **Anfrage:** Ein Website-Besucher füllt ein Formular aus und klickt auf Absenden.
2. **Validierung:** Der Server nimmt den Request unter `/f/:formId` entgegen und prüft in der `config.json`, ob die ID existiert und aktiv ist.
3. **Verarbeitung:** Die Daten werden in Plain-Text und HTML übersetzt.
4. **Versand:** Die E-Mail wird über den in der `.env` definierten SMTP-Zugang verschickt.
5. **Antwort:** Der Client erhält entweder ein JSON/Text-Feedback oder wird per HTTP 302 (`_next`) weitergeleitet.

---

## 🛠️ Technische Spezifikation

### 1. Umgebungsvariablen (`.env`)
Sämtliche sensiblen Zugangsdaten und Server-Konfigurationen werden über Umgebungsvariablen gesteuert.

```env
PORT=3000
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=dein-server-email@gmail.com
SMTP_PASS=dein-app-passwort
```

### 2. Datenstruktur (`config.json`)
Die Verwaltung der Formulare und Kunden erfolgt über eine flache JSON-Struktur. Dies ermöglicht schnelle Änderungen ohne Datenbank-Overhead und lässt sich bei Bedarf problemlos versionieren (z. B. via Git) oder durch ein einfaches Skript beschreiben.

```json
{
  "forms": {
    "kunden-id-marketing-2027": "marketing@zielkunde.de",
    "kontakt-firma-xyz": "info@firma-xyz.com"
  }
}
```

### 3. API-Endpunkte

#### `POST /f/:formId`
Nimmt die Formulardaten entgegen.

* **URL-Parameter:** `formId` (String) – Die in der `config.json` hinterlegte Kennung.
* **Content-Type:** `application/x-www-form-urlencoded` oder `application/json`
* **Spezial-Felder im Body:**
  * `_next` (Optional): Eine valide URL, auf die nach erfolgreichem Versand weitergeleitet wird.
  * `email` / `Email` (Optional): Wird als Antwortadresse für die E-Mail genutzt.
* **Ergebnis-Codes:**
  * `200 OK` / `302 Found`: Formular erfolgreich verarbeitet (und ggf. weitergeleitet).
  * `404 Not Found`: Die `formId` existiert nicht in der Konfiguration.
  * `500 Internal Server Error`: Fehler beim Verbindungsaufbau zum SMTP-Server.

---

## 🔒 Sicherheit & Datenschutz (GDPR / DSGVO)

Da dieses Produkt zum **Selbsthosten** gedacht ist, bietet es gegenüber Drittanbietern wie Formspree erhebliche Datenschutzvorteile:

* **Keine Datenhaltung (No-Storage):** Der Server fungiert als reiner Proxy. Formulardaten werden im Arbeitsspeicher verarbeitet, als E-Mail verschickt und **niemals** auf der lokalen Festplatte des Servers oder in einer Datenbank zwischengespeichert.
* **Eigener Mailserver:** Durch den Einsatz eines eigenen SMTP-Servers verbleiben die potenziell sensiblen Kundendaten (z. B. Bewerbungsformulare, Kontaktanfragen) komplett in der eigenen Infrastruktur.
* **IP-Anonymisierung:** Das System loggt standardmäßig keine IP-Adressen der Endnutzer in persistenten Logdateien.

---

## 🚀 Deployment & Betrieb

Das Projekt ist für den Betrieb auf einem kleinen Virtual Private Server (VPS) optimiert (schon 512 MB RAM sind absolut ausreichend).

### Ausführung mit PM2
Für den produktiven Einsatz wird der Prozessmanager **PM2** empfohlen. Er sorgt dafür, dass die Anwendung nach Server-Neustarts oder Abstürzen automatisch neu startet und loggt Fehlermeldungen.

```bash
# Abhängigkeiten installieren
npm install

# Anwendung im Hintergrund starten
pm2 start server.js --name "formspree-clone"

# Autostart bei Server-Reset einrichten
pm2 startup
pm2 save
```

### Skalierung & Erweiterbarkeit
Sollte das Produkt später wachsen, lässt sich die `config.json` ohne Code-Änderungen gegen eine relationale Datenbank (wie SQLite oder PostgreSQL) austauschen. Für den unkomplizierten Start ist die dateibasierte Variante jedoch unschlagbar wartungsarm.
