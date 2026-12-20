// Tests für die Routing-Regeln (Node ≥ 22, Type-Stripping, ohne Framework)
import assert from "node:assert/strict";
import { describeCondition, globMatch, hiddenFields, parseCondition, readCondition, selectRoutes } from "../src/routing.ts";
import { matchFilter, parseFilters, readFilters } from "../src/filters.ts";
import { applyTemplate, parseTemplate, readTemplate, templatePlaceholders } from "../src/template.ts";
import { fileExtension, formatBytes, isAllowedFile, parseFileSettings, readFileSettings } from "../src/files.ts";
import { describeSpam, isDisposableDomain, parseSpamSettings, readSpamSettings, spamScore } from "../src/spam.ts";
import { ERROR_TEXTS, TEXTS, errorText, langFromAcceptLanguage, pickLang } from "../src/i18n.ts";
import { DEFAULT_UI, parseUiSettings, readUiSettings } from "../src/ui.ts";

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

if (failed) process.exit(1);
console.log("\nAlle Tests bestanden");
