# SendSeal-Installation

Dieses Repository gehört zu deiner SendSeal-Installation in Cloudflare. Es enthält **nur die Einstellungen**, nicht den Code: Bei jedem Build holt Cloudflare die aktuelle SendSeal-Version und deployt sie in dein Konto. Einen eigenen Rechner oder Server brauchst du dafür nicht.

| Datei | Wozu |
|---|---|
| `wrangler.jsonc` | Einstellungen deiner Installation (Absender, Admin, Login, Domain). Auf GitHub bearbeiten und speichern: Cloudflare deployt automatisch neu. |
| `sendseal.mjs` | lädt SendSeal und deployt es. Nicht ändern. |
| `package.json`, `.dev.vars.example`, `placeholder.js` | für die Einrichtung über den Deploy-Button. Nicht ändern. |

**Geheime Werte** (`SECRETS_KEY`, Impressum, `TURNSTILE_SECRET`, `UPDATE_DEPLOY_HOOK`) stehen nicht hier, sondern im Cloudflare-Dashboard beim Worker unter *Einstellungen → Variablen und Geheimnisse*.

**Updates** installiert SendSeal selbst, sobald ein Deploy Hook eingerichtet ist. Ohne Deploy Hook: im Cloudflare-Dashboard beim Worker unter *Bereitstellungen* bzw. *Builds* einen neuen Build starten.

Lizenz: SendSeal steht unter der [GNU AGPL, Version 3](https://github.com/pilotofpackets/sendseal/blob/main/LICENSE).

Anleitung: [SendSeal installieren](https://github.com/pilotofpackets/sendseal/blob/main/docs/installation.md)
