/**
 * Impressum einer Installation (ab v0.47): Angaben abfragen, prüfen und als Worker-Secrets hochladen.
 *
 * Die Werte stehen bewusst nicht in wrangler.toml: Das Repository ist die Vorlage für alle Installationen,
 * und dort soll niemandes Impressum vorbelegt sein. Secrets liegen nur im Cloudflare-Konto der Installation
 * und bleiben bei jedem Deploy erhalten.
 */
export const IMPRINT_FIELDS = [
  { key: "IMPRINT_NAME", flag: "imprint-name", question: "Name oder Firma", required: true },
  { key: "IMPRINT_ADDRESS", flag: "imprint-address", question: "Anschrift (Zeilen mit | trennen, z. B. Musterweg 1 | 12345 Musterstadt)", required: true },
  { key: "IMPRINT_COUNTRY", flag: "imprint-country", question: "Land (ISO-Code)", required: false, fallback: "DE" },
  { key: "IMPRINT_EMAIL", flag: "imprint-email", question: "E-Mail", required: true },
  { key: "IMPRINT_EMAIL_EN", flag: "imprint-email-en", question: "E-Mail für die englische Seite (leer: dieselbe)", required: false },
  { key: "IMPRINT_PHONE", flag: "imprint-phone", question: "Telefon (leer: keins)", required: false },
  { key: "IMPRINT_FAX", flag: "imprint-fax", question: "Fax (leer: keins)", required: false },
] as const;

export type ImprintKey = (typeof IMPRINT_FIELDS)[number]["key"];
export type Imprint = Partial<Record<ImprintKey, string>>;
type Flags = Record<string, string | true>;
type Ask = (question: string, fallback: string | undefined) => Promise<string | undefined>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** „Musterweg 1 | 12345 Musterstadt“ → zwei Zeilen */
export function normalizeAddress(input: string): string {
  return input
    .split(/\||\\n|\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");
}

/** Fehler je Feld; leer = in Ordnung */
export function imprintErrors(i: Imprint): Partial<Record<ImprintKey, string>> {
  const e: Partial<Record<ImprintKey, string>> = {};
  if (!i.IMPRINT_NAME?.trim()) e.IMPRINT_NAME = "Name oder Firma fehlt";
  const lines = (i.IMPRINT_ADDRESS ?? "").split("\n").filter(Boolean);
  if (lines.length < 2) e.IMPRINT_ADDRESS = "Anschrift mit Straße und Ort angeben (Zeilen mit | trennen)";
  if (!i.IMPRINT_EMAIL || !EMAIL.test(i.IMPRINT_EMAIL)) e.IMPRINT_EMAIL = "gültige E-Mail-Adresse angeben";
  if (i.IMPRINT_EMAIL_EN && !EMAIL.test(i.IMPRINT_EMAIL_EN)) e.IMPRINT_EMAIL_EN = "gültige E-Mail-Adresse angeben";
  if (i.IMPRINT_COUNTRY && !/^[A-Za-z]{2}$/.test(i.IMPRINT_COUNTRY)) e.IMPRINT_COUNTRY = "zweistelliger Code, z. B. DE oder AT";
  for (const [k, v] of Object.entries(i)) if (v && v.length > 300) e[k as ImprintKey] = "höchstens 300 Zeichen";
  return e;
}

export function hasImprintFlags(flags: Flags): boolean {
  return IMPRINT_FIELDS.some((f) => typeof flags[f.flag] === "string");
}

/**
 * Angaben aus Flags und (interaktiv) Fragen. Pflichtfelder werden so lange erfragt, bis sie gültig sind;
 * ohne Terminal führen fehlende Pflichtangaben zu einem Fehler.
 */
export async function collectImprint(flags: Flags, ask: Ask | null, defaults: Imprint = {}, offFlag = "--no-imprint"): Promise<Imprint> {
  const out: Imprint = {};
  for (const f of IMPRINT_FIELDS) {
    const fromFlag = typeof flags[f.flag] === "string" ? (flags[f.flag] as string).trim() : undefined;
    const known = defaults[f.key] ?? ("fallback" in f ? f.fallback : undefined);
    const shown = f.key === "IMPRINT_ADDRESS" ? known?.split("\n").join(" | ") : known;
    let value = fromFlag ?? (ask ? await ask(`  Impressum: ${f.question}`, shown) : known);
    for (;;) {
      if (value !== undefined && f.key === "IMPRINT_ADDRESS") value = normalizeAddress(value);
      if (f.key === "IMPRINT_COUNTRY" && value) value = value.toUpperCase();
      const err = imprintErrors({ ...out, [f.key]: value })[f.key];
      if (!err || (!f.required && !value)) break;
      if (!ask) throw new Error(`Impressum: ${err} (--${f.flag} …, oder bewusst ohne: ${offFlag})`);
      console.log(`    ${err}`);
      value = await ask(`  Impressum: ${f.question}`, undefined);
    }
    if (value) out[f.key] = value;
  }
  return out;
}

/** Optionale Felder, die es online gibt, aber jetzt leer sind – die müssen gelöscht werden */
export function imprintToDelete(next: Imprint, existingSecrets: string[]): ImprintKey[] {
  return IMPRINT_FIELDS.map((f) => f.key).filter((k) => !next[k] && existingSecrets.includes(k));
}

export function describeImprint(i: Imprint): string {
  return [i.IMPRINT_NAME, ...(i.IMPRINT_ADDRESS ?? "").split("\n"), i.IMPRINT_EMAIL].filter(Boolean).join(", ");
}
