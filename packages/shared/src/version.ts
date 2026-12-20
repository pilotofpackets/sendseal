/**
 * Einzige Quelle der Versionsnummer (siehe docs/plan.md).
 * Format vX.Y.Z laut Spezifikation: X = Auftraggeber, Y = Feature, Z = Bugfix.
 */
export const VERSION = "0.47.0";

export const PRODUCT_NAME = "SendSeal";

/** Footer-Text laut Spezifikation (Abschnitt 6). */
export function footerText(year = new Date().getUTCFullYear()): string {
  return `© ${year} ${PRODUCT_NAME} | Systemstatus: Operational | Version v${VERSION}`;
}

/** "v1.2.3" oder "1.2.3" → [1, 2, 3]; sonst null */
export function parseVersion(input: string): [number, number, number] | null {
  const m = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(input.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** < 0: a ist älter, 0: gleich, > 0: a ist neuer. Ungültige Versionen gelten als älteste. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return pa ? 1 : pb ? -1 : 0;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i]! - pb[i]!;
  return 0;
}

/** Repository, in dem neue Versionen erscheinen (Update-Hinweis, ab v0.45) */
export const DEFAULT_UPDATE_REPO = "pilotofpackets/contact-mail-services";

/**
 * Woher der Update-Hinweis die neueste Version liest: die Release-Liste von embed.js im Hauptzweig
 * (packages/embed/releases/manifest.json, Feld "latest"). raw.githubusercontent.com statt der GitHub-API,
 * weil deren Limit ohne Token pro IP gilt und Cloudflare-Worker sich IPs teilen.
 *
 * setting: "off" (aus), "owner/repo" oder eine eigene https-URL zu einer JSON-Datei mit { "latest": "x.y.z" }.
 */
export function updateSource(setting: string | undefined): { manifestUrl: string; changelogUrl: string | null } | null {
  const s = (setting ?? DEFAULT_UPDATE_REPO).trim();
  if (s === "" || s === "off") return null;
  if (/^[\w.-]+\/[\w.-]+$/.test(s)) {
    return {
      manifestUrl: `https://raw.githubusercontent.com/${s}/main/packages/embed/releases/manifest.json`,
      changelogUrl: `https://github.com/${s}/blob/main/CHANGELOG.md`,
    };
  }
  try {
    const u = new URL(s);
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (u.protocol === "https:" || (u.protocol === "http:" && local)) return { manifestUrl: u.toString(), changelogUrl: null };
  } catch {
    // ungültig → aus
  }
  return null;
}
