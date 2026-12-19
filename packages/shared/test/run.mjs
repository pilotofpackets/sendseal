// Tests für die Routing-Regeln (Node ≥ 22, Type-Stripping, ohne Framework)
import assert from "node:assert/strict";
import { describeCondition, parseCondition, readCondition, selectRoutes } from "../src/routing.ts";
import { applyTemplate, parseTemplate, readTemplate, templatePlaceholders } from "../src/template.ts";
import { fileExtension, formatBytes, isAllowedFile, parseFileSettings, readFileSettings } from "../src/files.ts";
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
  assert.throws(() => parseCondition({ rules: [{ field: "a", op: "matches", value: "x" }] }), /Vergleich/);
  assert.throws(() => parseCondition({ rules: [{ field: "a", op: "equals" }] }), /Wert fehlt/);
  assert.throws(() => parseCondition({ rules: Array(11).fill({ field: "a", op: "empty" }) }), /Höchstens/);
  assert.equal(readCondition("{kaputt"), null);
});

t("Beschreibung", () => {
  assert.equal(describeCondition(parseCondition({ match: "any", rules: [{ field: "thema", op: "equals", value: "Support" }, { field: "$country", op: "not_empty" }] })), "thema ist „Support“ oder Land ist ausgefüllt");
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
  assert.throws(() => parseUiSettings([]), /Objekt/);
  assert.deepEqual(readUiSettings(null), DEFAULT_UI);
  assert.deepEqual(readUiSettings("{kaputt"), DEFAULT_UI);
});

if (failed) process.exit(1);
console.log("\nAlle Tests bestanden");
