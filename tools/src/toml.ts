/**
 * Kleine, gezielte Änderungen an apps/backend/wrangler.toml – Kommentare und Reihenfolge bleiben erhalten.
 * Bewusst kein vollständiger TOML-Parser: es werden nur einfache Zeilen der Form KEY = "wert" angefasst.
 */

const SECTION = /^\s*\[/;

function lines(text: string): string[] {
  return text.split("\n");
}

/** Index der Kopfzeile [name] und der ersten Zeile danach, die nicht mehr dazugehört. */
function sectionRange(ls: string[], name: string): { start: number; end: number } | null {
  const start = ls.findIndex((l) => l.trim() === `[${name}]`);
  if (start < 0) return null;
  let end = start + 1;
  while (end < ls.length && !SECTION.test(ls[end]!)) end++;
  return { start, end };
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** TOML-String (Basic String, JSON-kompatibel für einfache Werte). */
export function tomlString(value: string): string {
  // Zeilenumbrüche sind erlaubt (als \n geschrieben, z. B. die Anschrift im Impressum), andere Steuerzeichen nicht
  // eslint-disable-next-line no-control-regex -- genau diese Zeichen sollen abgelehnt werden
  if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(value)) throw new Error("Steuerzeichen sind in Werten nicht erlaubt");
  return JSON.stringify(value);
}

/** Liest einen (nicht auskommentierten) Wert aus [vars]. */
export function getVar(text: string, key: string): string | undefined {
  const ls = lines(text);
  const r = sectionRange(ls, "vars");
  if (!r) return undefined;
  const re = new RegExp(`^\\s*${escapeRe(key)}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"`);
  for (let i = r.start + 1; i < r.end; i++) {
    const m = re.exec(ls[i]!);
    if (m) return JSON.parse(`"${m[1]}"`) as string;
  }
  return undefined;
}

/**
 * Setzt KEY in [vars]. Eine vorhandene – auch auskommentierte – Zeile wird ersetzt,
 * sonst wird die Zeile am Ende des Abschnitts angehängt.
 */
export function setVar(text: string, key: string, value: string): string {
  if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new Error(`Ungültiger Variablenname: ${key}`);
  const ls = lines(text);
  const r = sectionRange(ls, "vars");
  if (!r) throw new Error("[vars] fehlt in wrangler.toml");
  const line = `${key} = ${tomlString(value)}`;
  const active = new RegExp(`^\\s*${escapeRe(key)}\\s*=`);
  const commented = new RegExp(`^\\s*#\\s*${escapeRe(key)}\\s*=`);
  let hit = -1;
  for (let i = r.start + 1; i < r.end; i++) if (active.test(ls[i]!)) hit = i;
  if (hit < 0) for (let i = r.start + 1; i < r.end; i++) if (commented.test(ls[i]!)) { hit = i; break; }
  if (hit >= 0) {
    ls[hit] = line;
  } else {
    let at = r.end;
    while (at > r.start + 1 && ls[at - 1]!.trim() === "") at--;
    ls.splice(at, 0, line);
  }
  return ls.join("\n");
}

/** Entfernt eine aktive Zeile KEY = … aus [vars] (auskommentierte bleiben). */
export function unsetVar(text: string, key: string): string {
  const ls = lines(text);
  const r = sectionRange(ls, "vars");
  if (!r) return text;
  const active = new RegExp(`^\\s*${escapeRe(key)}\\s*=`);
  return ls.filter((l, i) => !(i > r.start && i < r.end && active.test(l))).join("\n");
}

/** Hostname einer eigenen (Sub-)Domain, z. B. f.example.de. */
export function isHostname(host: string): boolean {
  return host.length <= 253 && /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host);
}

/**
 * Trägt die eigene Domain als Custom Domain ein (routes = …). routes muss auf oberster Ebene stehen,
 * also vor dem ersten [Abschnitt]: vorhandene oder auskommentierte Zeile dort ersetzen, sonst davor einfügen.
 */
export function setCustomDomain(text: string, host: string): string {
  if (!isHostname(host)) throw new Error(`Ungültiger Hostname: ${host}`);
  const ls = lines(text);
  const firstSection = ls.findIndex((l) => SECTION.test(l));
  const top = firstSection < 0 ? ls.length : firstSection;
  const line = `routes = [{ pattern = ${tomlString(host.toLowerCase())}, custom_domain = true }]`;
  let hit = -1;
  for (let i = 0; i < top; i++) if (/^\s*routes\s*=/.test(ls[i]!)) hit = i;
  if (hit < 0) for (let i = 0; i < top; i++) if (/^\s*#\s*routes\s*=/.test(ls[i]!)) { hit = i; break; }
  if (hit >= 0) {
    ls[hit] = line;
  } else {
    let at = top;
    while (at > 0 && ls[at - 1]!.trim() === "") at--;
    ls.splice(at, 0, line);
  }
  return ls.join("\n");
}

/** Schaltet den auskommentierten R2-Block (Datei-Uploads, Binding FILES) ein. */
export function enableR2(text: string): string {
  if (/^\s*\[\[r2_buckets\]\]/m.test(text)) return text;
  const ls = lines(text);
  const start = ls.findIndex((l) => /^\s*#\s*\[\[r2_buckets\]\]/.test(l));
  if (start < 0) throw new Error("R2-Block nicht gefunden – bitte von Hand eintragen (docs/setup.md, Abschnitt 12)");
  for (let i = start; i < ls.length && /^\s*#/.test(ls[i]!); i++) {
    if (i > start && !/^\s*#\s*(binding|bucket_name)\s*=/.test(ls[i]!)) break;
    ls[i] = ls[i]!.replace(/^\s*#\s?/, "");
  }
  return ls.join("\n");
}
