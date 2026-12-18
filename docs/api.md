# Admin-API

Grundlage für das Dashboard. Sie liegt unter `/api/*` auf derselben Domain wie der Formular-Endpunkt.

- **Anmeldung:** über [Cloudflare Access](setup.md#11-dashboard-und-admin-api-cloudflare-access). Jeder Request trägt das Access-JWT (`Cf-Access-Jwt-Assertion`), der Worker prüft Signatur, Aussteller, Audience und Ablauf selbst.
- **Rollen:** `admin` sieht und ändert alles, inklusive Benutzerverwaltung. `user` sieht nur die eigenen Formulare und Kanäle. Fremde Objekte liefern `404`.
- **Format:** Requests mit Body müssen `Content-Type: application/json` haben. Fremde `Origin` werden abgelehnt (CSRF-Schutz). Antworten sind immer JSON mit `Cache-Control: no-store`.
- **Fehler:** `{ "ok": false, "error": "<code>", "message": "<Text für Menschen>" }`

| Code | Status | Bedeutung |
|---|---|---|
| `unauthenticated` | 401 | kein oder ungültiges Access-Token |
| `unknown_user` | 403 | E-Mail ist in dieser Installation nicht eingetragen |
| `forbidden` | 403 | nur für Admins |
| `cross_origin` / `json_required` | 403 / 415 | CSRF-Schutz |
| `not_found` | 404 | gibt es nicht oder gehört jemand anderem |
| `invalid_input` / `invalid_json` / `invalid_config` | 400 | Eingabe fehlerhaft, `message` nennt das Feld |
| `invalid_key` / `private_key` | 400 | PGP-Schlüssel unlesbar bzw. privat |
| `route_exists` / `key_exists` / `user_exists` | 409 | gibt es schon |
| `e2e_needs_key` | 409 | E2E braucht mindestens einen aktiven Schlüssel |
| `admin_not_configured` | 503 | `ACCESS_TEAM_DOMAIN` / `ACCESS_AUD` fehlen |

## Allgemein

`GET /api/me`: angemeldeter Benutzer, Version und was eingerichtet ist.

```json
{ "ok": true, "user": { "id": "u_…", "email": "du@sendseal.de", "role": "admin" },
  "version": "0.17.0", "publicBaseUrl": "https://f.sendseal.de",
  "channelTypes": ["email", "telegram", "slack", "discord", "teams", "webhook"],
  "features": { "queue": true, "email": true, "mailFrom": "formular@sendseal.de", "telegram": false, "turnstile": true } }
```

## Formulare

| Methode | Pfad | Body |
|---|---|---|
| `GET` | `/api/forms` | Admins: alle (Filter `?user=<id>`), sonst die eigenen |
| `POST` | `/api/forms` | `name`, optional `allowedOrigins[]`, `redirectUrl`, `turnstileRequired`, `userId` (nur Admins) |
| `GET` | `/api/forms/:id` | Formular mit `routes`, `keys`, `warnings` |
| `PATCH` | `/api/forms/:id` | beliebige von `name`, `isActive`, `redirectUrl`, `allowedOrigins[]`, `turnstileRequired`, `e2eMode` (`off`/`pgp`), `e2ePlainFields[]` |
| `DELETE` | `/api/forms/:id` | |

`warnings` zeigt, was für eine zuverlässige Zustellung fehlt: `no_routes`, `turnstile_secret_missing`, `mailer_missing`, `telegram_token_missing`, `all_origins_allowed`.

### Routen (Formular → Kanal)

| Methode | Pfad | Body |
|---|---|---|
| `POST` | `/api/forms/:id/routes` | `channelId`, optional `fallbackChannelId` |
| `PATCH` | `/api/forms/:id/routes/:routeId` | `fallbackChannelId` (oder `null`), `position` |
| `DELETE` | `/api/forms/:id/routes/:routeId` | |

Kanal und Ersatzkanal müssen dem Besitzer des Formulars gehören.

### Öffentliche Schlüssel (E2E)

| Methode | Pfad | Body |
|---|---|---|
| `POST` | `/api/forms/:id/keys` | `publicKey` (ASCII-armored), optional `label`, `enableE2e: true` |
| `PATCH` | `/api/forms/:id/keys/:keyId` | `active`, `label` |
| `DELETE` | `/api/forms/:id/keys/:keyId` | |

Der Server berechnet den Fingerprint selbst (v4 und v6) und lehnt private Schlüssel ab. Die Antwort enthält `fingerprint` für `data-fingerprint` im HTML.

## Kanäle

| Methode | Pfad | Body |
|---|---|---|
| `GET` | `/api/channels` | Admins: alle (Filter `?user=<id>`), sonst die eigenen |
| `POST` | `/api/channels` | `type`, `label`, `config` (siehe [setup.md](setup.md#kanäle-im-detail)), optional `userId` |
| `GET` | `/api/channels/:id` | |
| `PATCH` | `/api/channels/:id` | `label` und/oder `config` (komplett neu) |
| `DELETE` | `/api/channels/:id` | entfernt auch die Routen zu diesem Kanal |
| `POST` | `/api/channels/:id/test` | Testnachricht, Antwort `{ "result": { "delivered": true, "error": null } }` |

**Konfigurationen sind write-only.** Sie werden verschlüsselt gespeichert und nie wieder ausgeliefert. Stattdessen gibt es `hint` (z. B. `du…@sendseal.de`, `hooks.slack.com/…`) und `configOk` (`false`, wenn sie sich nicht mehr entschlüsseln lässt, etwa nach einem Wechsel von `SECRETS_KEY`).

## Telegram per Deep-Link

| Methode | Pfad | Body |
|---|---|---|
| `POST` | `/api/telegram/links` | optional `label`, `userId` (nur Admins) → `{ token, url, groupUrl, botUsername, expiresAt, webhook }` |
| `GET` | `/api/telegram/links/:token` | `{ status: "pending" \| "linked" \| "expired", channelId }` |

Der Link ist 15 Minuten gültig und nur einmal benutzbar. Tippt jemand im Bot-Chat auf „Start“, schickt Telegram `/start <token>` an `POST /telegram/webhook` (geschützt mit `X-Telegram-Bot-Api-Secret-Token`, abgeleitet aus `SECRETS_KEY`). Daraufhin wird ein Telegram-Kanal mit dieser Chat-ID angelegt. Fehler: `telegram_not_configured` (503), `telegram_needs_https` (400), `telegram_unavailable` (502).

## Benutzer (nur Admins)

| Methode | Pfad | Body |
|---|---|---|
| `GET` | `/api/users` | |
| `POST` | `/api/users` | `email`, optional `role` (`admin`/`user`) |
| `PATCH` | `/api/users/:id` | `role` |
| `DELETE` | `/api/users/:id` | löscht auch Formulare, Kanäle und Schlüssel des Benutzers |

Sich selbst löschen oder herabstufen geht nicht, damit man sich nicht aussperrt.

## Lokal ausprobieren

In `apps/backend/.dev.vars` `DEV_ADMIN_EMAIL` auf einen vorhandenen Benutzer setzen. Das ersetzt Access, aber nur bei `ENVIRONMENT=development`. Mit dem Header `X-SendSeal-Dev-User: andere@adresse` lässt sich ein anderer Benutzer simulieren.

```bash
curl -s localhost:8787/api/me
```

```bash
curl -s -X POST localhost:8787/api/forms -H 'content-type: application/json' -d '{"name":"Kontakt","allowedOrigins":["https://example.com"]}'
```
