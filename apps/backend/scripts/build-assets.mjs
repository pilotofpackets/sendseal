/**
 * Stellt die Static Assets des Workers zusammen (apps/backend/.assets, nicht eingecheckt):
 *   /embed.js, /embed-pgp.js   ← packages/embed/dist
 *   /admin/…                    ← apps/dashboard/dist
 *   /_headers                   Sicherheits-Header (CSP) für das Dashboard
 *
 * Static Assets werden vor dem Worker ausgeliefert. Das Dashboard enthält keine Daten;
 * alles Schützenswerte kommt über /api, das der Worker selbst prüft.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..");
const out = join(here, "..", ".assets");
const embed = join(root, "packages", "embed", "dist");
const dashboard = join(root, "apps", "dashboard", "dist");

for (const [name, dir] of [["embed", embed], ["dashboard", dashboard]]) {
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

writeFileSync(
  join(out, "_headers"),
  `/admin/*
  Content-Security-Policy: ${csp}
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
`,
);

console.info(`Static Assets → ${out}`);
