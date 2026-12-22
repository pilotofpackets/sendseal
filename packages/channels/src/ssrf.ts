/**
 * Schutz vor SSRF bei frei konfigurierbaren Webhook-URLs: keine internen Hosts oder IP-Bereiche.
 * Hinweis: DNS-Rebinding lässt sich in Workers nicht vollständig verhindern (kein Zugriff auf die
 * DNS-Auflösung); Cloudflare-Egress erreicht private Netze aber ohnehin nicht.
 */
const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".intranet", ".lan", ".home.arpa", ".corp"];

export function isBlockedHost(hostname: string): boolean {
  let host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  try {
    // Schreibweisen wie 127.1, 0x7f.0.0.1 oder ::7f00:1 vereinheitlichen
    host = new URL(`https://${host.includes(":") ? `[${host}]` : host}/`).hostname.replace(/^\[|\]$/g, "");
  } catch {
    return true;
  }
  host = host.replace(/\.$/, "");
  if (host.includes(":")) return !isPublicIPv6(host);
  if (host === "localhost" || !host.includes(".")) return true;
  if (BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return isPrivateIPv4(host);
  return false;
}

function isPrivateIPv4(ip: string): boolean {
  const [a = 0, b = 0, c = 0] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    // Protokoll- und Dokumentationsbereiche
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/**
 * Nur weltweit geroutete Adressen (2000::/3) gelten als öffentlich – damit fallen alle lokalen, eingebetteten
 * (::ffff:, NAT64) und reservierten Bereiche weg. Ausgenommen sind Teredo (2001:0::), Dokumentation (2001:db8::)
 * und 6to4 (2002::), weil darin IPv4-Adressen stecken können.
 */
function isPublicIPv6(ip: string): boolean {
  if (ip.startsWith("::")) return false;
  const [first = "", second = ""] = ip.split(":");
  const g0 = parseInt(first, 16);
  const g1 = second === "" ? 0 : parseInt(second, 16);
  if (g0 < 0x2000 || g0 > 0x3fff || g0 === 0x2002) return false;
  return !(g0 === 0x2001 && (g1 === 0 || g1 === 0xdb8));
}
