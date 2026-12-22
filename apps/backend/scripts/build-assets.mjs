/**
 * Stellt die Static Assets des Workers zusammen (apps/backend/.assets, nicht eingecheckt):
 *   /embed.js, /embed-pgp.js   ← packages/embed/dist (aktuelle Version)
 *   /v/<version>/embed.js       ← packages/embed/releases (unveränderlich, für SRI)
 *   /v/pgp-<hash>.js            ← openpgp-Bundle unter Inhalts-Hash (ebenso hpke-, widget-*.js/.css)
 *   /widget.css                 CSS der fertigen Formulare zum Selbst-Hosten (data-css="none")
 *   /embed-manifest.json        alle Versionen mit integrity-Werten
 *   /admin/…                    ← apps/dashboard/dist
 *   /open/…                     ← apps/open/dist (Entschlüsselungsseite, ohne Login, ohne Netz)
 *   /_headers                   Sicherheits-Header (CSP) für Dashboard und /open/
 *
 * Static Assets werden vor dem Worker ausgeliefert. Das Dashboard enthält keine Daten;
 * alles Schützenswerte kommt über /api, das der Worker selbst prüft.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..");
const out = join(here, "..", ".assets");
const embed = join(root, "packages", "embed", "dist");
const dashboard = join(root, "apps", "dashboard", "dist");
const openPage = join(root, "apps", "open", "dist");
const releases = join(root, "packages", "embed", "releases");

for (const [name, dir] of [["embed", embed], ["dashboard", dashboard], ["open", openPage]]) {
  if (!existsSync(dir)) {
    console.error(`${name} ist nicht gebaut (${dir}) – erst: pnpm --filter @sendseal/${name} build`);
    process.exit(1);
  }
}

// Nur den Inhalt leeren, nicht das Verzeichnis selbst – sonst verliert `wrangler dev` den Datei-Watcher
mkdirSync(out, { recursive: true });
for (const entry of readdirSync(out)) rmSync(join(out, entry), { recursive: true, force: true });
cpSync(embed, out, { recursive: true });
cpSync(dashboard, join(out, "admin"), { recursive: true });
cpSync(openPage, join(out, "open"), { recursive: true });

// Veröffentlichte Versionen: releases/v1.2.3/ → /v/1.2.3/, releases/pgp-*.js → /v/
if (existsSync(releases)) {
  mkdirSync(join(out, "v"), { recursive: true });
  for (const entry of readdirSync(releases)) {
    if (entry === "manifest.json") cpSync(join(releases, entry), join(out, "embed-manifest.json"));
    else if (/^v\d/.test(entry)) cpSync(join(releases, entry), join(out, "v", entry.slice(1)), { recursive: true });
    else cpSync(join(releases, entry), join(out, "v", entry));
  }
}

const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

// /open/ (Assets wie JS/CSS) – die HTML-Seite selbst liefert der Worker mit connect-src <origin>/files/ aus (src/open-page.ts).
// Fallback für die statische Auslieferung: connect-src 'none' garantiert,
// dass der Klartext die Seite nicht verlassen kann – auch nicht durch eingeschleusten Code.
const openCsp = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'none'",
  "font-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

writeFileSync(
  join(out, "_headers"),
  `# embed.js wird fremd eingebunden; CORS ist für Subresource Integrity (crossorigin) nötig
/embed.js
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=300
  X-Content-Type-Options: nosniff

/embed-pgp.js
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=300
  X-Content-Type-Options: nosniff

/widget.css
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=300
  X-Content-Type-Options: nosniff

/embed-manifest.json
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=60
  X-Content-Type-Options: nosniff

# Versionierte Dateien ändern sich nie
/v/*
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=31536000, immutable
  X-Content-Type-Options: nosniff

/admin/*
  Content-Security-Policy: ${csp}
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()

/open/*
  Content-Security-Policy: ${openCsp}
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Robots-Tag: noindex, nofollow
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
`,
);

// Deploy nur, wenn die aktuelle Version als embed.js-Release vorliegt (sonst zeigt der Einbinde-Code ins Leere)
const version = /VERSION\s*=\s*"([^"]+)"/.exec(readFileSync(join(root, "packages", "shared", "src", "version.ts"), "utf8"))?.[1];
if (!existsSync(join(releases, `v${version}`, "embed.js"))) {
  const msg = `embed.js v${version} ist nicht veröffentlicht – erst: pnpm --filter @sendseal/embed release`;
  if (process.argv.includes("--strict")) {
    console.error(msg);
    process.exit(1);
  }
  console.warn(`Hinweis: ${msg}`);
}

console.info(`Static Assets → ${out}`);
