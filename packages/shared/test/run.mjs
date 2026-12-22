// Tests für die Routing-Regeln (Node ≥ 22, Type-Stripping, ohne Framework)
import assert from "node:assert/strict";
import { describeCondition, globMatch, hiddenFields, parseCondition, readCondition, selectRoutes } from "../src/routing.ts";
import { matchFilter, parseFilters, readFilters } from "../src/filters.ts";
import { applyTemplate, parseTemplate, readTemplate, templatePlaceholders } from "../src/template.ts";
import { fileExtension, formatBytes, isAllowedFile, parseFileSettings, readFileSettings } from "../src/files.ts";
import { describeSpam, isDisposableDomain, parseSpamSettings, readSpamSettings, spamScore } from "../src/spam.ts";
import { ERROR_TEXTS, TEXTS, errorText, langFromAcceptLanguage, pickLang } from "../src/i18n.ts";
import { DEFAULT_UI, parseUiSettings, readUiSettings } from "../src/ui.ts";
import { buildConfigFile, inlineSql, parseConfigFile, planImport, referencedIds } from "../src/config-file.ts";
import { parseHpkePublicKey } from "../src/keys.ts";
import { decryptString, encryptString, generateSecretsKey, importSecretsKey } from "../src/crypto.ts";

let failed = 0;
const t = (name, fn) => {
  try {
    fn();
    console.log("  ✓", name);
  } catch (e) {
    failed++;
    console.log("  ✗", name, "\n   ", e.message);
  }
};
const sub = (fields, extra = {}) => ({
  id: "s", formId: "f", formName: "F", fields, subject: null, replyTo: null, envelope: null,
  meta: { receivedAt: "", origin: "https://shop.example", country: "DE" }, ...extra,
});
const route = (id, condition) => ({ id, condition: condition === null ? null : JSON.stringify(condition) });
const ids = (routes, s) => selectRoutes(routes, s).map((r) => r.id).join(",");

console.log("@sendseal/shared – Routing");

t("ohne Regel: immer", () => assert.equal(ids([route("a", null)], sub({ x: "1" })), "a"));

t("equals ohne Groß-/Kleinschreibung, Mehrfachwerte", () => {
  const r = [route("a", { match: "all", rules: [{ field: "thema", op: "equals", value: "Support" }] })];
  assert.equal(ids(r, sub({ thema: "  support " })), "a");
  assert.equal(ids(r, sub({ thema: ["Vertrieb", "SUPPORT"] })), "a");
  assert.equal(ids(r, sub({ thema: "Vertrieb" })), "");
});

t("contains / starts_with / ends_with / not_*", () => {
  const s = sub({ email: "Ada@Firma.de", msg: "Bitte Rückruf" });
  const one = (rule) => ids([route("a", { match: "all", rules: [rule] })], s) === "a";
  assert.ok(one({ field: "msg", op: "contains", value: "rückruf" }));
  assert.ok(one({ field: "email", op: "ends_with", value: "@firma.de" }));
  assert.ok(one({ field: "email", op: "starts_with", value: "ada" }));
  assert.ok(one({ field: "msg", op: "not_contains", value: "spam" }));
  assert.ok(one({ field: "msg", op: "not_equals", value: "x" }));
  assert.ok(!one({ field: "msg", op: "not_contains", value: "bitte" }));
});

t("empty / not_empty, fehlende Felder", () => {
  const s = sub({ tel: "  ", name: "Ada" });
  const one = (rule) => ids([route("a", { match: "all", rules: [rule] })], s) === "a";
  assert.ok(one({ field: "tel", op: "empty" }));
  assert.ok(one({ field: "fehlt", op: "empty" }));
  assert.ok(one({ field: "name", op: "not_empty" }));
});

t("all vs. any", () => {
  const rules = [{ field: "a", op: "equals", value: "1" }, { field: "b", op: "equals", value: "2" }];
  const s = sub({ a: "1", b: "3" });
  assert.equal(ids([route("x", { match: "all", rules })], s), "");
  assert.equal(ids([route("x", { match: "any", rules })], s), "x");
});

t("$origin und $country", () => {
  const r = [route("de", { match: "all", rules: [{ field: "$country", op: "equals", value: "de" }] }), route("shop", { match: "all", rules: [{ field: "$origin", op: "contains", value: "shop." }] })];
  assert.equal(ids(r, sub({})), "de,shop");
});

t("sonst-Route nur, wenn keine Regel zutrifft; Routen ohne Regel zählen nicht", () => {
  const r = [route("immer", null), route("support", { match: "all", rules: [{ field: "thema", op: "equals", value: "support" }] }), route("sonst", { otherwise: true })];
  assert.equal(ids(r, sub({ thema: "support" })), "immer,support");
  assert.equal(ids(r, sub({ thema: "rechnung" })), "immer,sonst");
});

t("E2E: nur Klartext-Felder sichtbar", () => {
  const r = [route("a", { match: "all", rules: [{ field: "email", op: "ends_with", value: ".de" }] }), route("b", { match: "all", rules: [{ field: "thema", op: "not_empty" }] })];
  const s = sub({ thema: "geheim" }, { envelope: { v: 1, alg: "pgp", kid: "k", ct: "x", plain: { email: "a@b.de" } } });
  assert.equal(ids(r, s), "a");
});

t("Validierung", () => {
  assert.equal(parseCondition(null), null);
  assert.deepEqual(parseCondition({ otherwise: true }), { otherwise: true });
  assert.deepEqual(parseCondition({ rules: [{ field: " thema ", op: "contains", value: " x " }] }), { match: "all", rules: [{ field: "thema", op: "contains", value: "x" }] });
  assert.throws(() => parseCondition({ rules: [] }), /Mindestens/);
  assert.throws(() => parseCondition({ rules: [{ field: "a b", op: "equals", value: "x" }] }), /Feldname/);
  assert.throws(() => parseCondition({ rules: [{ field: "a", op: "regex", value: "x" }] }), /Vergleich/);
  assert.throws(() => parseCondition({ rules: [{ field: "a", op: "equals" }] }), /Wert fehlt/);
  assert.throws(() => parseCondition({ rules: Array(11).fill({ field: "a", op: "empty" }) }), /Höchstens/);
  assert.equal(readCondition("{kaputt"), null);
});

t("Beschreibung", () => {
  assert.equal(describeCondition(parseCondition({ match: "any", rules: [{ field: "thema", op: "equals", value: "Support" }, { field: "$country", op: "not_empty" }] })), "thema ist „Support“ oder Land ist ausgefüllt");
});

const subOf = (fields, meta = {}) => ({ id: "s", formId: "f", formName: "F", fields, subject: null, replyTo: null, envelope: null, meta: { receivedAt: "", origin: null, country: null, ...meta } });
const cond = (rules, match = "all") => parseCondition({ match, rules });
const hit = (c, sub) => selectRoutes([{ condition: JSON.stringify(c) }], sub).length === 1;

t("Regelwerk: ganze Wörter, Listen, irgendein Feld", () => {
  const sub = subOf({ betreff: "Frage zur Rechnung!", nachricht: "Bitte um Rückruf", tags: ["a", "Mahnung"] });
  assert.ok(hit(cond([{ field: "betreff", op: "contains_word", value: "rechnung" }]), sub));
  assert.ok(!hit(cond([{ field: "betreff", op: "contains_word", value: "rech" }]), sub));
  assert.ok(!hit(cond([{ field: "betreff", op: "contains_word", value: "rechnungsadresse" }]), sub));
  assert.ok(hit(cond([{ field: "betreff", op: "contains_word", value: "angebot, zur rechnung" }]), sub), "Wortfolge in Liste");
  assert.ok(hit(cond([{ field: "$any", op: "contains_word", value: "rückruf" }]), sub), "Umlaute, irgendein Feld");
  assert.ok(hit(cond([{ field: "$any", op: "contains_word", value: "MAHNUNG" }]), sub), "Mehrfachwerte");
  assert.ok(hit(cond([{ field: "betreff", op: "not_contains_word", value: "spam\ncasino" }]), sub));
  assert.ok(hit(cond([{ field: "tags", op: "one_of", value: "x, mahnung" }]), sub));
  assert.ok(!hit(cond([{ field: "betreff", op: "one_of", value: "rechnung" }]), sub), "eines von = ganzer Wert");
  assert.equal(cond([{ field: "a", op: "one_of", value: " x ,, y\n z " }]).rules[0].value, "x, y, z");
  assert.throws(() => cond([{ field: "a", op: "one_of", value: Array(31).fill("x").join(",") }]), /höchstens 30/);
});

t("Spam-Score bleibt bei langen Texten ohne @ schnell", () => {
  const fields = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`f${i}`, "a".repeat(10_000)]));
  const start = performance.now();
  spamScore({ fields, envelope: null, replyTo: null, subject: null });
  const ms = performance.now() - start;
  // vorher rund 900 ms; großzügige Grenze, damit langsame Rechner nicht stören
  assert.ok(ms < 300, `${ms.toFixed(0)} ms`);
  assert.ok(spamScore({ fields: { mail: `${"x".repeat(200)}@mailinator.com` }, envelope: null, replyTo: null, subject: null }).score >= 3);
});

t("Regelwerk: Seite, Muster, Spam-Markierung, E2E", () => {
  assert.ok(globMatch("/jobs/*", "/jobs/entwickler"));
  assert.ok(globMatch("/jobs/*", "/jobs/"));
  assert.ok(!globMatch("/jobs/*", "/job"));
  assert.ok(globMatch("*/kontakt", "/de/kontakt"));
  assert.ok(globMatch("/a?c", "/abc") && !globMatch("/a?c", "/abbc"));
  assert.ok(!globMatch("*a*a*a*a*a*b", "a".repeat(2000)), "kein Hängen bei bösartigen Mustern");
  const page = subOf({ x: "1" }, { page: "/Jobs/Entwickler" });
  assert.ok(hit(cond([{ field: "$page", op: "matches", value: "/jobs/*" }]), page));
  assert.ok(!hit(cond([{ field: "$page", op: "matches", value: "/shop/*" }]), page));
  assert.ok(!hit(cond([{ field: "$page", op: "matches", value: "/jobs/*" }]), subOf({ x: "1" })), "ohne _page leer");
  assert.throws(() => cond([{ field: "$page", op: "matches", value: "**" }]), /Muster/);
  assert.ok(hit(cond([{ field: "$spam", op: "not_empty" }]), subOf({}, { spam: true })));
  assert.ok(hit(cond([{ field: "$spam", op: "empty" }]), subOf({})));
  const e2e = { ...subOf({}), envelope: { v: 1, alg: "pgp", kid: "k", ct: "x", plain: { thema: "Bewerbung" } } };
  assert.ok(hit(cond([{ field: "$any", op: "contains_word", value: "bewerbung" }]), e2e));
  assert.ok(!hit(cond([{ field: "nachricht", op: "not_empty" }]), e2e), "verschlüsselt = leer");
  assert.deepEqual(hiddenFields(cond([{ field: "thema", op: "not_empty" }, { field: "nachricht", op: "not_empty" }, { field: "$page", op: "not_empty" }, { field: "$any", op: "not_empty" }]), ["thema"]), ["nachricht"]);
  assert.equal(describeCondition(cond([{ field: "$page", op: "matches", value: "/jobs/*" }, { field: "$any", op: "contains_word", value: "a, b" }], "any")), "Seite passt auf „/jobs/*“ oder irgendein Feld enthält das Wort „a, b“");
});

t("Filter: erste passende Regel entscheidet, Prüfungen", () => {
  const f = parseFilters([
    { label: " Werbung ", action: "drop", condition: { rules: [{ field: "$any", op: "contains_word", value: "casino, viagra" }] } },
    { action: "spam", condition: { match: "any", rules: [{ field: "email", op: "ends_with", value: ".ru" }, { field: "$any", op: "contains_word", value: "casino" }] } },
  ]);
  assert.equal(f[0].label, "Werbung");
  assert.deepEqual(matchFilter(f, subOf({ nachricht: "Bestes Casino!" })), { index: 0, action: "drop" });
  assert.deepEqual(matchFilter(f, subOf({ email: "a@b.ru" })), { index: 1, action: "spam" });
  assert.equal(matchFilter(f, subOf({ nachricht: "Hallo" })), null);
  assert.deepEqual(parseFilters(null), []);
  assert.throws(() => parseFilters([{ action: "delete", condition: { rules: [{ field: "a", op: "empty" }] } }]), /Aktion/);
  assert.throws(() => parseFilters([{ action: "drop", condition: { otherwise: true } }]), /mindestens eine Regel/);
  assert.throws(() => parseFilters([{ action: "drop", condition: { rules: [{ field: "a b", op: "empty" }] } }]), /Filter 1: .*Feldname/);
  assert.throws(() => parseFilters(Array(11).fill({ action: "drop", condition: { rules: [{ field: "a", op: "empty" }] } })), /Höchstens 10/);
  assert.deepEqual(readFilters("{kaputt"), []);
});

console.log("@sendseal/shared – Vorlagen");

t("Platzhalter: Felder, Meta, unbekannt leer, Mehrfachwerte", () => {
  const s = sub({ name: "Ada", thema: ["A", "B"] }, { subject: "Hallo", id: "sub_1" });
  const out = applyTemplate({ subject: "Neu: {{ name }} / {{subject}}", body: "{{thema}} | {{fehlt}} | {{form}} | {{origin}} | {{country}} | {{id}}" }, s);
  assert.equal(out.presentation.title, "Neu: Ada / Hallo");
  assert.equal(out.presentation.body, "A, B |  | F | https://shop.example | DE | sub_1");
});

t("{{fields}} listet alle Felder", () => {
  const out = applyTemplate({ body: "{{fields}}" }, sub({ first_name: "Ada", msg: "Zeile 1\nZeile 2" }));
  assert.equal(out.presentation.body, "First name: Ada\nMsg:\nZeile 1\nZeile 2");
});

t("Betreff: Zeilenumbrüche aus Werten entfernt", () => {
  assert.equal(applyTemplate({ subject: "{{x}}" }, sub({ x: "a\nb" })).presentation.title, "a b");
});

t("E2E: nur Klartext-Felder, sonst 🔒", () => {
  const s = sub({}, { envelope: { v: 1, alg: "pgp", kid: "k", ct: "x", plain: { email: "a@b.de" } } });
  assert.equal(applyTemplate({ body: "{{email}} {{nachricht}}" }, s).presentation.body, "a@b.de 🔒");
});

t("ohne Vorlage unverändert; Validierung", () => {
  const s = sub({ a: "1" });
  assert.equal(applyTemplate(null, s), s);
  assert.equal(parseTemplate({ subject: "  ", body: "" }), null);
  assert.deepEqual(parseTemplate({ subject: "a\nb", body: " x\r\ny " }), { subject: "a b", body: "x\ny" });
  assert.throws(() => parseTemplate({ subject: "x".repeat(201) }), /zu lang/);
  assert.throws(() => parseTemplate({ body: 5 }), /Text/);
  assert.equal(readTemplate("kaputt"), null);
  assert.deepEqual(templatePlaceholders({ subject: "{{a}}", body: "{{b}} {{ a }}" }), ["a", "b"]);
});

t("Datei-Einstellungen: Standardwerte, Normalisierung, Grenzen", () => {
  const d = parseFileSettings({});
  assert.equal(d.maxFiles, 3);
  assert.equal(d.retentionDays, 7);
  assert.deepEqual(parseFileSettings({ types: [".PDF", "pdf", " png "] }).types, ["pdf", "png"]);
  assert.throws(() => parseFileSettings({ maxFiles: 6 }), /maxFiles/);
  assert.throws(() => parseFileSettings({ maxFileMb: 11 }), /maxFileMb/);
  assert.throws(() => parseFileSettings({ retentionDays: 0 }), /retentionDays/);
  assert.throws(() => parseFileSettings({ types: [] }), /nicht-leere/);
  assert.throws(() => parseFileSettings({ types: ["svg"] }), /Sicherheitsgründen/);
  assert.throws(() => parseFileSettings({ types: ["p.df"] }), /Ungültige/);
  assert.throws(() => parseFileSettings(null), /Objekt/);
  assert.equal(readFileSettings(null), null);
  assert.equal(readFileSettings("kaputt"), null);
});

t("Datei-Endung und Typprüfung", () => {
  const s = parseFileSettings({ types: ["pdf", "jpg"] });
  assert.equal(fileExtension("Rechnung.März.PDF"), "pdf");
  assert.equal(fileExtension("ohne-endung"), "");
  assert.ok(isAllowedFile("a.JPG", s));
  assert.ok(!isAllowedFile("a.pdf.exe", s));
  assert.ok(!isAllowedFile("pdf", s));
  assert.equal(formatBytes(500), "500 B");
  assert.equal(formatBytes(1536 * 1024), "1,5 MB");
});

t("Gestaltung: Standardwerte, Feldreihenfolge, Prüfungen", () => {
  assert.deepEqual(parseUiSettings({}), DEFAULT_UI);
  const u = parseUiSettings({ fields: ["message", "name", "file"], color: "#ABCDEF", title: "  Hallo\nWelt ", intro: "a\r\n\r\nb" });
  assert.deepEqual(u.fields, ["name", "message", "file"]);
  assert.equal(u.color, "#abcdef");
  assert.equal(u.title, "Hallo Welt");
  assert.equal(u.intro, "a\n\nb");
  assert.equal(parseUiSettings({ title: "   " }).title, DEFAULT_UI.title);
  assert.throws(() => parseUiSettings({ fields: ["name", "phone"] }), /E-Mail oder Nachricht/);
  assert.throws(() => parseUiSettings({ fields: ["email", "geburtstag"] }), /Erlaubte Felder/);
  assert.throws(() => parseUiSettings({ color: "red" }), /color/);
  assert.throws(() => parseUiSettings({ privacyUrl: "http://example.com" }), /https/);
  assert.throws(() => parseUiSettings({ privacyUrl: 'https://x.de/"><script>' }), /https/);
  assert.throws(() => parseUiSettings({ submit: "x".repeat(41) }), /zu lang/);
  assert.throws(() => parseUiSettings({ hostedPage: "ja" }), /hostedPage/);
  assert.equal(parseUiSettings({ lang: "en" }).lang, "en");
  assert.throws(() => parseUiSettings({ lang: "fr" }), /lang/);
  assert.throws(() => parseUiSettings([]), /Objekt/);
  assert.deepEqual(readUiSettings(null), DEFAULT_UI);
  assert.deepEqual(readUiSettings("{kaputt"), DEFAULT_UI);
});

t("Sprache: pickLang, Accept-Language, Texte", () => {
  assert.equal(pickLang("en-US"), "en");
  assert.equal(pickLang("EN"), "en");
  assert.equal(pickLang("fr"), "de");
  assert.equal(pickLang(""), "de");
  assert.equal(pickLang(undefined), "de");
  assert.equal(langFromAcceptLanguage("en-GB,en;q=0.9,de;q=0.8"), "en");
  assert.equal(langFromAcceptLanguage("de-DE,de;q=0.9,en;q=0.8"), "de");
  assert.equal(langFromAcceptLanguage("fr-FR,en;q=0.7,de;q=0.9"), "de");
  assert.equal(langFromAcceptLanguage("fr-FR,en;q=0.7"), "en");
  assert.equal(langFromAcceptLanguage(null), "de");
  assert.deepEqual(Object.keys(TEXTS.en).sort(), Object.keys(TEXTS.de).sort());
  assert.deepEqual(Object.keys(ERROR_TEXTS.en).sort(), Object.keys(ERROR_TEXTS.de).sort());
  assert.match(errorText("rate_limited", "en"), /[a-z]/);
  assert.equal(errorText("gibt_es_nicht", "en"), ERROR_TEXTS.en.internal_error);
});

t("Spam-Score", () => {
  const plain = (fields, replyTo = null) => ({ fields, envelope: null, replyTo, subject: null });
  const codes = (r) => r.reasons.map((x) => x.code).sort().join(",");
  // normale Anfrage: 0 Punkte, ein Link zur eigenen Seite: 1
  assert.equal(spamScore(plain({ name: "Erika Muster", email: "erika@example.de", nachricht: "Hallo, wann habt ihr geöffnet? Danke!" })).score, 0);
  assert.equal(spamScore(plain({ nachricht: "Unsere Seite: https://example.de – gern Rückruf zum Angebot." })).score, 1);
  // typischer Werbe-Spam
  const s = spamScore(plain({ name: "SEO", email: "x@mailinator.com", message: "We offer SEO services and backlinks! https://a.example https://b.example https://c.example" }, "x@mailinator.com"));
  assert.equal(codes(s), "disposable_email,keywords,links");
  assert.equal(s.score, 4 + 4 + 3);
  assert.match(describeSpam(s), /Links im Text \(3\) \+4/);
  // nur ein Link, BBCode, Großbuchstaben, Link im Namen
  assert.equal(codes(spamScore(plain({ nachricht: "https://spam.example/x" }))), "links,only_link");
  assert.ok(spamScore(plain({ nachricht: "[url=https://x.example]hier[/url]" })).reasons.some((r) => r.code === "link_markup"));
  assert.ok(spamScore(plain({ nachricht: "KAUFEN SIE JETZT UNSERE TOLLEN PRODUKTE SOFORT" })).reasons.some((r) => r.code === "shouting"));
  assert.ok(spamScore(plain({ name: "best-deals.example/shop", nachricht: "hi" })).reasons.some((r) => r.code === "link_in_name"));
  // Wörter nur als ganze Wörter: „Casinostraße“ ist kein Treffer, „Krypto“ ebenso nicht
  assert.equal(spamScore(plain({ nachricht: "Wir wohnen in der Casinostraße 3" })).score, 0);
  // E2E: nur unverschlüsselte Felder zählen
  const e2e = { fields: {}, replyTo: null, subject: null, envelope: { v: 1, alg: "pgp", kid: "k", ct: "viagra casino", plain: { email: "a@yopmail.com" } } };
  assert.equal(codes(spamScore(e2e)), "disposable_email");
  assert.ok(isDisposableDomain("sub.mailinator.com"));
  assert.ok(!isDisposableDomain("notmailinator.com"));
  // Einstellungen
  assert.deepEqual(parseSpamSettings(undefined), { mode: "off", threshold: 5 });
  assert.deepEqual(parseSpamSettings({ mode: "drop", threshold: 8 }), { mode: "drop", threshold: 8 });
  assert.throws(() => parseSpamSettings({ mode: "loeschen" }), /spam.mode/);
  assert.throws(() => parseSpamSettings({ threshold: 0 }), /threshold/);
  assert.throws(() => parseSpamSettings({ threshold: 2.5 }), /threshold/);
  assert.deepEqual(readSpamSettings("{kaputt"), { mode: "off", threshold: 5 });
});

// ---------- Konfiguration als Datei (async) ----------

const at = async (name, fn) => {
  try {
    await fn();
    console.log("  ✓", name);
  } catch (e) {
    failed++;
    console.log("  ✗", name, "\n   ", e.message);
  }
};
const HPKE_KEY = "AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA"; // 32 Byte 1..32, base64url
const fileOf = (extra = {}) => ({
  sendseal: "config",
  version: 1,
  channels: [{ id: "ch_neu00001", type: "webhook", label: "Hook", config: { url: "https://hook.example/x" } }],
  forms: [
    {
      id: "form00000001",
      name: "Kontakt",
      allowedOrigins: ["https://example.com/"],
      e2eMode: "hpke",
      e2ePlainFields: ["email"],
      keys: [{ id: "k_alt0000001", alg: "hpke-x25519-aes256gcm", publicKey: HPKE_KEY, label: "Laptop" }],
      routes: [{ channel: "ch_neu00001", condition: { match: "all", rules: [{ field: "email", op: "contains", value: "@" }] } }],
    },
  ],
  ...extra,
});
const ctxOf = (existing = {}) => ({
  userId: "u_me",
  allowSettings: true,
  existing: { forms: [], channels: [], keys: [], ...existing },
  parseChannelConfig: (type, raw) => {
    if (!raw.url) throw new Error("url fehlt");
    return raw;
  },
  encrypt: async (cfg, id) => `enc(${id}:${JSON.stringify(cfg)})`,
  decrypt: async (enc, id) => {
    if (!enc.startsWith(`enc(${id}:`)) throw new Error("falscher Schlüssel");
    return JSON.parse(enc.slice(`enc(${id}:`.length, -1));
  },
});

console.log("@sendseal/shared – Konfiguration als Datei");

await at("Web-Schlüssel: Fingerprint und Ablehnung", async () => {
  const k = await parseHpkePublicKey(HPKE_KEY);
  assert.match(k.fingerprint, /^[0-9A-F]{64}$/);
  await assert.rejects(() => parseHpkePublicKey("kurz"), /Web-Schlüssel/);
});

await at("Datei prüfen: normalisiert und lehnt Fehler mit Pfad ab", async () => {
  const f = parseConfigFile(fileOf());
  assert.deepEqual(f.forms[0].allowedOrigins, ["https://example.com"]);
  assert.equal(f.forms[0].isActive, true);
  assert.equal(f.forms[0].keys[0].active, true);
  assert.throws(() => parseConfigFile({ sendseal: "x", version: 1 }), /keine SendSeal-Konfiguration/);
  assert.throws(() => parseConfigFile({ ...fileOf(), version: 2 }), /version/);
  const bad = fileOf();
  bad.forms[0].routes[0].condition.rules[0].field = "nachricht";
  assert.throws(() => parseConfigFile(bad), /forms\[0\]\.routes\[0\]\.condition: nachricht bei E2E verschlüsselt/);
  const noKey = fileOf();
  noKey.forms[0].keys = [];
  assert.throws(() => parseConfigFile(noKey), /braucht einen aktiven passenden Schlüssel/);
  const dup = fileOf();
  dup.forms[0].routes.push({ channel: "ch_neu00001" });
  assert.throws(() => parseConfigFile(dup), /schon verbunden/);
  assert.throws(() => parseConfigFile({ ...fileOf(), settings: { alertThreshold: 99 } }), /settings.alertThreshold/);
});

await at("Import-Plan: neu anlegen, IDs behalten, Konfiguration verschlüsseln", async () => {
  const file = parseConfigFile(fileOf());
  assert.deepEqual(referencedIds(file), { forms: ["form00000001"], channels: ["ch_neu00001"], keys: ["k_alt0000001"] });
  const plan = await planImport(file, ctxOf());
  assert.deepEqual(plan.summary.channels.created, ["ch_neu00001"]);
  assert.deepEqual(plan.summary.forms.created, ["form00000001"]);
  assert.equal(plan.summary.keys, 1);
  assert.equal(plan.summary.routes, 1);
  const sql = plan.statements.map(inlineSql).join("\n");
  assert.match(sql, /INSERT INTO channels .*'ch_neu00001', 'u_me', 'webhook', 'Hook', 'enc\(ch_neu00001:/);
  assert.match(sql, /INSERT INTO form_keys .*'k_alt0000001', 'form00000001', 'hpke-x25519-aes256gcm'/);
  assert.match(sql, /'\["https:\/\/example.com"\]'/);
  assert.ok(!sql.includes("?1"));
});

await at("Import-Plan: vorhandene Objekte aktualisieren, fremde ablehnen", async () => {
  const file = parseConfigFile(fileOf());
  const mine = { forms: [{ id: "form00000001", user_id: "u_me" }], channels: [{ id: "ch_neu00001", user_id: "u_me", type: "webhook" }], keys: [{ id: "k_alt0000001", form_id: "form00000001" }] };
  const plan = await planImport(file, ctxOf(mine));
  assert.deepEqual(plan.summary.forms.updated, ["form00000001"]);
  assert.deepEqual(plan.summary.channels.updated, ["ch_neu00001"]);
  const sql = plan.statements.map((s) => s.sql).join("\n");
  assert.match(sql, /DELETE FROM form_keys WHERE form_id/);
  assert.match(sql, /DELETE FROM form_routes WHERE form_id/);
  // Schlüssel-ID bleibt, weil sie zum selben Formular gehört
  assert.ok(plan.statements.some((s) => s.params.includes("k_alt0000001")));
  await assert.rejects(() => planImport(file, ctxOf({ forms: [{ id: "form00000001", user_id: "u_other" }] })), /anderen Benutzer/);
  // Schlüssel-ID eines anderen Formulars → neue ID
  const other = await planImport(file, ctxOf({ keys: [{ id: "k_alt0000001", form_id: "fremd" }] }));
  assert.ok(!other.statements.some((s) => s.params.includes("k_alt0000001")));
});

await at("Import-Plan: Geheimnisse verschlüsselt, ohne oder mit falschem Schlüssel", async () => {
  const enc = fileOf();
  enc.channels[0] = { id: "ch_neu00001", type: "webhook", label: "Hook", configEncrypted: 'enc(ch_neu00001:{"url":"https://a.example"})' };
  const plan = await planImport(parseConfigFile(enc), ctxOf());
  assert.ok(plan.statements[0].params.includes(enc.channels[0].configEncrypted));
  enc.channels[0].configEncrypted = "enc(anderer:{})";
  await assert.rejects(() => planImport(parseConfigFile(enc), ctxOf()), /anderen SECRETS_KEY/);
  const other = await planImport(parseConfigFile(enc), { ...ctxOf(), collectMissingConfig: true });
  assert.deepEqual(other.missingConfig, [{ id: "ch_neu00001", type: "webhook", label: "Hook", reason: "other_key" }]);
  const kept = await planImport(parseConfigFile(enc), ctxOf({ channels: [{ id: "ch_neu00001", user_id: "u_me", type: "webhook" }] }));
  assert.match(kept.warnings.join(" "), /vorhandenen bleiben erhalten/);
  const none = fileOf();
  delete none.channels[0].config;
  await assert.rejects(() => planImport(parseConfigFile(none), ctxOf()), /ohne Zugangsdaten/);
  // Probelauf: fehlende Zugangsdaten melden statt abbrechen, Routen darauf bleiben gültig
  const ask = await planImport(parseConfigFile(none), { ...ctxOf(), collectMissingConfig: true });
  assert.deepEqual(ask.missingConfig, [{ id: "ch_neu00001", type: "webhook", label: "Hook", reason: "none" }]);
  assert.equal(ask.summary.routes, 1);
  assert.ok(!ask.statements.some((x) => x.sql.startsWith("INSERT INTO channels")));
  const keep = await planImport(parseConfigFile(none), ctxOf({ channels: [{ id: "ch_neu00001", user_id: "u_me", type: "webhook" }] }));
  assert.equal(keep.statements[0].sql, "UPDATE channels SET label = ?1 WHERE id = ?2");
  const badCfg = fileOf();
  badCfg.channels[0].config = { nope: 1 };
  await assert.rejects(() => planImport(parseConfigFile(badCfg), ctxOf()), /config: url fehlt/);
});

await at("Import-Plan: Routen nur zu eigenen Kanälen, Einstellungen nur mit Erlaubnis", async () => {
  const f = fileOf({ settings: { alertChannelId: "ch_neu00001", failureRetentionHours: 24, alertThreshold: 2 } });
  f.forms[0].routes.push({ channel: "ch_fremd0001" });
  await assert.rejects(() => planImport(parseConfigFile(f), ctxOf({ channels: [{ id: "ch_fremd0001", user_id: "u_other", type: "email" }] })), /ch_fremd0001 nicht gefunden/);
  f.forms[0].routes.pop();
  const plan = await planImport(parseConfigFile(f), ctxOf());
  assert.equal(plan.summary.settings, true);
  assert.match(plan.statements.map(inlineSql).join("\n"), /'failureRetentionHours', '24'/);
  const user = await planImport(parseConfigFile(f), { ...ctxOf(), allowSettings: false });
  assert.equal(user.summary.settings, false);
  assert.match(user.warnings.join(" "), /settings übersprungen/);
});

await at("Export → Import ergibt dieselbe Konfiguration", async () => {
  const rows = {
    channels: [{ id: "ch_neu00001", type: "webhook", label: "Hook", config_encrypted: 'enc(ch_neu00001:{"url":"https://a.example"})' }],
    forms: [{ id: "form00000001", name: "Kontakt", is_active: 1, redirect_url: null, allowed_origins: '["https://example.com"]', turnstile_required: 0, e2e_mode: "off", e2e_plain_fields: "[]", file_settings: null, ui_settings: null, filters: null, spam_settings: '{"mode":"mark","threshold":4}' }],
    keys: [],
    routes: [{ form_id: "form00000001", channel_id: "ch_neu00001", fallback_channel_id: null, condition: null, template: null, position: 0 }],
    settings: [{ key: "alertThreshold", value: "5" }],
  };
  const encFile = await buildConfigFile(rows, { secrets: "encrypted", app: "0.44.0", now: new Date(0) });
  assert.equal(encFile.exportedAt, "1970-01-01T00:00:00.000Z");
  assert.equal(encFile.channels[0].configEncrypted, rows.channels[0].config_encrypted);
  assert.deepEqual(encFile.settings, { alertChannelId: null, reportChannelId: null, failureRetentionHours: 0, alertThreshold: 5 });
  const back = parseConfigFile(JSON.parse(JSON.stringify(encFile)));
  assert.deepEqual(back.forms[0].spam, { mode: "mark", threshold: 4 });
  const plain = await buildConfigFile(rows, { secrets: "plain", decrypt: ctxOf().decrypt });
  assert.deepEqual(plain.channels[0].config, { url: "https://a.example" });
  const none = await buildConfigFile({ ...rows, settings: null }, { secrets: "none" });
  assert.equal(none.channels[0].config, undefined);
  assert.equal(none.settings, undefined);
  await assert.rejects(() => buildConfigFile(rows, { secrets: "plain" }), /SECRETS_KEY/);
});

await at("SECRETS_KEY: base64url oder langes Passwort", async () => {
  const b64 = generateSecretsKey();
  const k1 = await importSecretsKey(b64);
  const c = await encryptString(k1, "geheim", "channel:x");
  assert.equal(await decryptString(await importSecretsKey(` ${b64}\n`), c, "channel:x"), "geheim");
  const pw = "Xk9#pL2!vR7$wQ4@mN8&zT1*bY6^cH3%"; // 32 Zeichen wie aus dem Passwort-Manager
  const k2 = await importSecretsKey(pw);
  const c2 = await encryptString(k2, "geheim", "channel:x");
  assert.equal(await decryptString(await importSecretsKey(pw), c2, "channel:x"), "geheim");
  await assert.rejects(() => decryptString(k1, c2, "channel:x"));
  await assert.rejects(() => importSecretsKey("zu-kurz-123"), /zu kurz/);
  await assert.rejects(() => importSecretsKey(pw.slice(0, 31)), /zu kurz/);
});

if (failed) process.exit(1);
console.log("\nAlle Tests bestanden");
