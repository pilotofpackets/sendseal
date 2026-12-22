// Tests für die wrangler.toml-Helfer (node --import ../packages/shared/test/ts-resolve.mjs test/run.mjs)
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { compareSchema } from "../../apps/backend/src/schema.ts";
import { emptyCounts, lastDays, monthName, monthRange, previousMonth, reportFields } from "../../apps/backend/src/report.ts";
import { autoUpdate, autoUpdateInfo, deployHook, fetchLatest, triggerUpdate } from "../../apps/backend/src/update.ts";
import { compareVersions, parseVersion, updateSource } from "../../packages/shared/src/version.ts";
import { enableR2, getVar, isHostname, setCustomDomain, setVar, tomlString, unsetVar } from "../src/toml.ts";
import { activeVars, CODE_VARS, cloudToml, INSTALL_VARS, parseJsonc, siteSettings } from "../../apps/backend/scripts/cloud-config.mjs";
import { checkOrigin, checkRateLimit, rateLimitIp, verifyTurnstile } from "../../apps/backend/src/ingest/protect.ts";
import { cleanName } from "../../apps/backend/src/ingest/files.ts";
import { disposition } from "../../apps/backend/src/files/store.ts";
import { assertKeyInfo, fetchKey } from "../../packages/embed/src/e2e.ts";
import { embedSnippet } from "../../apps/dashboard/src/lib/snippet.ts";
import { collectImprint, imprintErrors, imprintToDelete, normalizeAddress } from "../src/imprint.ts";

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const real = readFileSync(new URL("../../apps/backend/wrangler.toml", import.meta.url), "utf8");
const mini = `name = "x"\n# routes = [{ pattern = "a.b.de", custom_domain = true }]\n\n[vars]\nA = "1"\n# B = "alt"\n\n[observability]\nenabled = true\n`;

test("getVar liest nur aktive Werte aus [vars]", () => {
  assert.equal(getVar(mini, "A"), "1");
  assert.equal(getVar(mini, "B"), undefined);
  assert.equal(getVar(real, "ENVIRONMENT"), "production");
});

test("setVar ersetzt vorhandene und auskommentierte Zeilen", () => {
  let t = setVar(mini, "A", "2");
  assert.match(t, /^A = "2"$/m);
  t = setVar(t, "B", "neu");
  assert.match(t, /^B = "neu"$/m);
  assert.doesNotMatch(t, /# B =/);
  assert.equal(getVar(t, "B"), "neu");
});

test("setVar hängt neue Schlüssel ans Ende von [vars] (nicht in den nächsten Abschnitt)", () => {
  const t = setVar(mini, "C", "x");
  const lines = t.split("\n");
  assert.ok(lines.indexOf('C = "x"') < lines.indexOf("[observability]"));
  assert.ok(lines.indexOf('C = "x"') > lines.indexOf("[vars]"));
});

test("setVar quotet Sonderzeichen und lehnt Steuerzeichen ab", () => {
  const t = setVar(mini, "A", 'a"b\\c');
  assert.equal(getVar(t, "A"), 'a"b\\c');
  assert.throws(() => tomlString("a\tb"));
  assert.equal(tomlString("a\nb"), '"a\\nb"', "Zeilenumbruch als \\n");
  assert.equal(getVar(setVar(mini, "A", "Weg 1\n12345 Ort"), "A"), "Weg 1\n12345 Ort");
  assert.throws(() => setVar(mini, "kleingeschrieben", "x"));
});

test("setVar auf der echten wrangler.toml", () => {
  let t = setVar(real, "MAIL_FROM", "formular@example.de");
  t = setVar(t, "BOOTSTRAP_ADMIN_EMAIL", "admin@example.de");
  t = setVar(t, "ACCESS_TEAM_DOMAIN", "team.cloudflareaccess.com");
  assert.equal(getVar(t, "MAIL_FROM"), "formular@example.de");
  assert.equal(getVar(t, "BOOTSTRAP_ADMIN_EMAIL"), "admin@example.de");
  assert.equal(getVar(t, "ACCESS_TEAM_DOMAIN"), "team.cloudflareaccess.com");
  assert.equal(t.split("\n").length, real.split("\n").length, "nur ersetzt, nichts eingefügt");
});

test("setCustomDomain schreibt routes auf oberste Ebene", () => {
  for (const src of [mini, real, mini.replace(/^# routes.*\n/m, "")]) {
    const t = setCustomDomain(src, "F.Example.de");
    const lines = t.split("\n");
    const at = lines.findIndex((l) => l.startsWith("routes = "));
    const firstSection = lines.findIndex((l) => l.startsWith("["));
    assert.ok(at >= 0 && at < firstSection, "vor dem ersten Abschnitt");
    assert.equal(lines[at], 'routes = [{ pattern = "f.example.de", custom_domain = true }]');
    assert.equal(setCustomDomain(t, "g.example.de").split("\n").filter((l) => l.startsWith("routes")).length, 1);
  }
  assert.throws(() => setCustomDomain(mini, "https://f.example.de"));
  assert.throws(() => setCustomDomain(mini, "localhost"));
});

test("isHostname", () => {
  assert.ok(isHostname("f.sendseal.de"));
  assert.ok(isHostname("team.cloudflareaccess.com"));
  assert.ok(!isHostname("f.sendseal.de/admin"));
  assert.ok(!isHostname("-x.de"));
});

test("enableR2 schaltet nur den R2-Block ein", () => {
  const t = enableR2(real);
  assert.match(t, /^\[\[r2_buckets\]\]\nbinding = "FILES"\nbucket_name = "sendseal-files"$/m);
  assert.match(t, /^# REST-API/m, "folgender Kommentar bleibt Kommentar");
  assert.equal(enableR2(t), t, "idempotent");
});

test("EXPECTED_MIGRATION im Backend passt zur neuesten Migrationsdatei", () => {
  const dir = new URL("../../prj-miscs/database/migrations/", import.meta.url);
  const files = readdirSync(dir).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
  const src = readFileSync(new URL("../../apps/backend/src/schema.ts", import.meta.url), "utf8");
  const expected = /EXPECTED_MIGRATION = "([^"]+)"/.exec(src)?.[1];
  assert.equal(expected, files.at(-1), "neue Migration angelegt? Dann EXPECTED_MIGRATION in apps/backend/src/schema.ts anpassen");
});

test("compareSchema", () => {
  assert.equal(compareSchema("0006_form_filters.sql", "0006_form_filters.sql").state, "ok");
  assert.equal(compareSchema("0004_file_uploads.sql", "0006_form_filters.sql").state, "behind");
  assert.equal(compareSchema("0007_neu.sql", "0006_form_filters.sql").state, "ahead");
  assert.equal(compareSchema(null).state, "unknown");
  assert.equal(compareSchema("kaputt.sql").state, "unknown");
});

test("Statistik: Zeiträume und Monatsbericht", () => {
  assert.deepEqual(lastDays(7, "2026-03-03"), { from: "2026-02-25", to: "2026-03-03" });
  assert.deepEqual(monthRange("2028-02"), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(monthRange("2026-12"), { from: "2026-12-01", to: "2026-12-31" });
  assert.equal(previousMonth(new Date("2027-01-01T03:17:00Z")), "2026-12");
  assert.equal(previousMonth(new Date("2026-12-01T03:17:00Z")), "2026-11");
  assert.equal(monthName("2026-03"), "März 2026");
  const c = (o) => ({ ...emptyCounts(), ...o });
  const stats = { from: "x", to: "y", days: [], totals: c({ received: 12, delivered: 11, failed: 1, spam: 3 }), forms: [{ formId: "f1", formName: "Kontakt", ...c({ received: 12, delivered: 11, failed: 1, spam: 3 }) }] };
  const f = reportFields(stats, 1);
  assert.equal(f.Gesamt, "12 eingegangen · 11 zugestellt · 1 fehlgeschlagen · 3 Spam");
  assert.equal(f["Formular „Kontakt“"], f.Gesamt);
  assert.match(f["Offene Fehlschläge"], /^1 /);
  assert.equal(reportFields({ ...stats, totals: emptyCounts(), forms: [] }, 0).Hinweis, "Keine Einsendungen in diesem Monat.");
  const many = { ...stats, forms: Array.from({ length: 18 }, (_, i) => ({ formId: `f${i}`, formName: `F${i}`, ...emptyCounts() })) };
  assert.equal(reportFields(many, 0)["Weitere Formulare"], "3");
});

test("Vorlage wrangler.toml enthält kein Impressum", () => {
  for (const k of ["IMPRINT_NAME", "IMPRINT_ADDRESS", "IMPRINT_EMAIL", "IMPRINT_PHONE", "IMPRINT_FAX"]) assert.equal(getVar(real, k), undefined, k);
  assert.equal(getVar(real, "IMPRINT"), undefined);
});

test("unsetVar entfernt nur aktive Zeilen in [vars]", () => {
  const t = unsetVar(setVar(mini, "IMPRINT_NAME", "X GmbH"), "IMPRINT_NAME");
  assert.equal(getVar(t, "IMPRINT_NAME"), undefined);
  assert.match(unsetVar(mini, "B"), /# B = "alt"/);
  assert.equal(unsetVar(mini, "A").includes('A = "1"'), false);
});

test("Impressum: Anschrift, Prüfung, zu löschende Felder", () => {
  assert.equal(normalizeAddress(" Weg 1 | 12345 Ort |"), "Weg 1\n12345 Ort");
  assert.equal(normalizeAddress("Weg 1\\n12345 Ort"), "Weg 1\n12345 Ort");
  const ok = { IMPRINT_NAME: "Kunde GmbH", IMPRINT_ADDRESS: "Weg 1\n12345 Ort", IMPRINT_EMAIL: "info@kunde.de" };
  assert.deepEqual(imprintErrors(ok), {});
  assert.deepEqual(Object.keys(imprintErrors({ ...ok, IMPRINT_ADDRESS: "nur eine Zeile", IMPRINT_COUNTRY: "Deutschland" })).sort(), ["IMPRINT_ADDRESS", "IMPRINT_COUNTRY"]);
  assert.ok(imprintErrors({}).IMPRINT_NAME && imprintErrors({}).IMPRINT_EMAIL);
  assert.deepEqual(imprintToDelete(ok, ["IMPRINT_NAME", "IMPRINT_FAX", "SECRETS_KEY"]), ["IMPRINT_FAX"]);
});

test("Versionen vergleichen und Update-Quelle", () => {
  assert.deepEqual(parseVersion("v0.45.0"), [0, 45, 0]);
  assert.equal(parseVersion("0.45"), null);
  assert.ok(compareVersions("0.45.0", "0.44.9") > 0);
  assert.ok(compareVersions("0.9.0", "0.10.0") < 0);
  assert.equal(compareVersions("v1.0.0", "1.0.0"), 0);
  assert.ok(compareVersions("kaputt", "0.0.1") < 0);
  assert.match(updateSource(undefined).manifestUrl, /^https:\/\/raw\.githubusercontent\.com\/pilotofpackets\/contact-mail-services\/main\//);
  assert.equal(updateSource("off"), null);
  assert.equal(updateSource(""), null);
  assert.equal(updateSource("ich/fork").changelogUrl, "https://github.com/ich/fork/blob/main/CHANGELOG.md");
  assert.equal(updateSource("https://example.de/m.json").changelogUrl, null);
  assert.ok(updateSource("http://127.0.0.1:8080/m.json"));
  assert.equal(updateSource("http://example.de/m.json"), null);
  assert.equal(updateSource("javascript:alert(1)"), null);
});

const fakeFetch = (status, body) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
assert.deepEqual(
  { ...(await fetchLatest("https://x", fakeFetch(200, { latest: "0.99.0" }))), checkedAt: 0 },
  { latest: "0.99.0", checkedAt: 0, error: null },
);
assert.equal((await fetchLatest("https://x", fakeFetch(404, "Not Found"))).error, "http_404");
assert.equal((await fetchLatest("https://x", fakeFetch(200, { latest: "neu" }))).error, "invalid_manifest");
assert.equal((await fetchLatest("https://x", fakeFetch(200, "<html>"))).error, "invalid_manifest");
assert.equal((await fetchLatest("https://x", async () => { throw new TypeError("offline"); })).error, "network_error");
passed++;
console.log("ok - Update-Prüfung: Antworten und Fehler");

{
  const flags = { "imprint-name": "Kunde GmbH", "imprint-address": "Weg 1|12345 Ort", "imprint-email": "info@kunde.de", "imprint-country": "at" };
  assert.deepEqual(await collectImprint(flags, null), {
    IMPRINT_NAME: "Kunde GmbH", IMPRINT_ADDRESS: "Weg 1\n12345 Ort", IMPRINT_COUNTRY: "AT", IMPRINT_EMAIL: "info@kunde.de",
  });
  await assert.rejects(() => collectImprint({ "imprint-name": "X" }, null), /Anschrift.*--imprint-address.*--no-imprint/);
  // interaktiv: ungültige Eingabe wird neu erfragt, Vorschläge aus alten Variablen werden übernommen
  const answers = ["", "nur eine Zeile", "Weg 2 | 54321 Stadt", "", "info@x.de", "", "", ""];
  const asked = [];
  const ask = async (q, d) => { asked.push(q); const a = answers.shift(); return a || d; };
  const got = await collectImprint({}, ask, { IMPRINT_NAME: "Alt GmbH" });
  assert.equal(got.IMPRINT_NAME, "Alt GmbH");
  assert.equal(got.IMPRINT_ADDRESS, "Weg 2\n54321 Stadt");
  assert.equal(got.IMPRINT_COUNTRY, "DE");
  assert.equal(asked.filter((q) => q.includes("Anschrift")).length, 2);
  passed++;
  console.log("ok - Impressum abfragen (Flags und interaktiv)");
}

test("Cloud: wrangler.jsonc lesen (Kommentare, Kommas, URLs in Strings)", () => {
  const cfg = parseJsonc(`// Kopf
{
  "name": "sendseal", /* Block */
  "vars": { "PUBLIC_BASE_URL": "https://f.example.de", "X": "a // b, ]", },
}`);
  assert.deepEqual(cfg, { name: "sendseal", vars: { PUBLIC_BASE_URL: "https://f.example.de", X: "a // b, ]" } });
  assert.throws(() => parseJsonc("{ nein }"), /kein gültiges JSON/);
  // die echte Vorlage
  const tpl = parseJsonc(readFileSync(new URL("../../deploy/wrangler.jsonc", import.meta.url), "utf8"));
  const site = siteSettings(tpl);
  assert.equal(site.name, "sendseal");
  assert.deepEqual(site.vars, { UPDATE_CHECK: "pilotofpackets/contact-mail-services" }); // leere Werte bleiben weg
  for (const k of Object.keys(tpl.vars)) assert.ok(INSTALL_VARS.includes(k), `${k} in INSTALL_VARS`);
});

test("Cloud: Einstellungen prüfen", () => {
  assert.throws(() => siteSettings({ name: "Mein Worker" }), /Worker-Name/);
  assert.throws(() => siteSettings({ name: "x", vars: { SECRETS_KEY: "abc" } }), /Secret ins Cloudflare-Dashboard/);
  assert.throws(() => siteSettings({ name: "x", vars: { "a-b": "1" } }), /ungültiger Variablenname/);
  assert.throws(() => siteSettings({ name: "x", vars: { A: { b: 1 } } }), /muss Text sein/);
  assert.throws(() => siteSettings({ name: "x", routes: "f.de" }), /Liste/);
  const s = siteSettings({
    name: "kontakt",
    vars: { MAIL_FROM: " a@b.de ", N: 5, LEER: "  " },
    d1_databases: [{ binding: "DB", database_name: "kontakt-db", database_id: "abc-123" }],
    kv_namespaces: [{ binding: "FORMS_CACHE", id: "kv1" }],
    r2_buckets: [{ binding: "FILES" }],
    routes: [{ pattern: "f.kunde.de", custom_domain: true }, "kunde.de/form/*"],
    workers_dev: false,
  });
  assert.deepEqual(s, {
    name: "kontakt",
    vars: { MAIL_FROM: "a@b.de", N: "5" },
    d1: { name: "kontakt-db", id: "abc-123" },
    kvId: "kv1",
    filesBucket: "kontakt-files",
    routes: [{ pattern: "f.kunde.de", custom_domain: true }, "kunde.de/form/*"],
    workersDev: false,
  });
});

test("Cloud: wrangler.toml aus Vorlage und Einstellungen", () => {
  // jede Variable der Vorlage ist eingeordnet
  for (const k of activeVars(real)) assert.ok(CODE_VARS.includes(k) || INSTALL_VARS.includes(k), k);
  const plain = cloudToml(real, siteSettings({ name: "sendseal", vars: { UPDATE_CHECK: "a/b" } }));
  const top = plain.split("\n").slice(0, plain.split("\n").findIndex((l) => l.startsWith("[")));
  assert.ok(top.includes('name = "sendseal"') && top.includes("keep_vars = true"));
  assert.equal(getVar(plain, "MAIL_FROM"), undefined); // Wert der Vorlage gehört nicht zur Installation
  assert.equal(getVar(plain, "ENVIRONMENT"), "production");
  assert.equal(getVar(plain, "UPDATE_CHECK"), "a/b");
  assert.match(plain, /^database_name = "sendseal"$/m);
  assert.doesNotMatch(plain, /^(database_id|id) = /m);
  assert.match(plain, /queue = "sendseal-delivery"/);
  assert.doesNotMatch(plain, /^routes/m);
  assert.match(plain, /^# \[\[r2_buckets\]\]/m);

  const full = cloudToml(real, siteSettings({
    name: "kontakt",
    vars: { MAIL_FROM: "formular@forms.kunde.de", IMPRINT_ADDRESS: 'Weg "1" | Ort', ACCESS_AUD: "aud" },
    d1_databases: [{ binding: "DB", database_name: "kontakt-db", database_id: "abc-123" }],
    kv_namespaces: [{ binding: "FORMS_CACHE", id: "kv1" }],
    r2_buckets: [{ binding: "FILES", bucket_name: "dateien" }],
    routes: [{ pattern: "f.kunde.de", custom_domain: true }],
    workers_dev: false,
  }));
  assert.equal(getVar(full, "MAIL_FROM"), "formular@forms.kunde.de");
  assert.match(full, /^IMPRINT_ADDRESS = "Weg \\"1\\" \| Ort"$/m);
  assert.match(full, /^routes = \[\{ pattern = "f\.kunde\.de", custom_domain = true \}\]$/m);
  assert.match(full, /^workers_dev = false$/m);
  assert.match(full, /binding = "DB"\ndatabase_id = "abc-123"\ndatabase_name = "kontakt-db"|database_name = "kontakt-db"[\s\S]*database_id = "abc-123"|database_id = "abc-123"[\s\S]*database_name = "kontakt-db"/);
  assert.match(full, /\[\[kv_namespaces\]\]\nid = "kv1"\nbinding = "FORMS_CACHE"|binding = "FORMS_CACHE"\nid = "kv1"|\[\[kv_namespaces\]\]\nid = "kv1"/);
  assert.match(full, /queue = "kontakt-delivery"/);
  assert.match(full, /dead_letter_queue = "kontakt-delivery-dlq"/);
  assert.match(full, /dataset = "kontakt_events"/);
  assert.match(full, /^\[\[r2_buckets\]\]\nbinding = "FILES"\nbucket_name = "dateien"$/m);
  // [vars] bleibt ein Abschnitt; nichts rutscht in den nächsten
  const vars = full.slice(full.indexOf("[vars]"), full.indexOf("[[d1_databases]]"));
  assert.match(vars, /ACCESS_AUD = "aud"/);
  assert.equal((full.match(/^\[vars\]$/gm) ?? []).length, 1);
  assert.throws(() => cloudToml(real.replace('ENVIRONMENT = "production"', 'NEU = "1"'), siteSettings({ name: "x" })), /NEU/);
});

{
  const kv = () => {
    const m = new Map();
    return { m, get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), put: async (k, v) => void m.set(k, v) };
  };
  const HOOK = "https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/abc-123_X";
  assert.deepEqual(deployHook({}), { url: null, invalid: false });
  assert.deepEqual(deployHook({ UPDATE_DEPLOY_HOOK: ` ${HOOK} ` }), { url: HOOK, invalid: false });
  assert.deepEqual(deployHook({ UPDATE_DEPLOY_HOOK: "https://evil.example/deploy_hooks/x" }), { url: null, invalid: true });
  assert.deepEqual(deployHook({ UPDATE_DEPLOY_HOOK: `${HOOK}/../x` }), { url: null, invalid: true });

  const calls = [];
  const okFetch = async (url, init) => {
    calls.push([url, init.method]);
    return new Response(JSON.stringify({ success: true, result: { build_uuid: "b-1" } }), { status: 200 });
  };
  const env = { FORMS_CACHE: kv(), UPDATE_DEPLOY_HOOK: HOOK };
  const newer = { current: "0.48.0", latest: "0.49.0", newer: true, changelogUrl: null, checkedAt: null, error: null };
  // nicht neuer → nichts
  assert.equal(await autoUpdate(env, { ...newer, newer: false }, okFetch), null);
  assert.equal(await autoUpdate(env, null, okFetch), null);
  // neuer → Build starten, gemerkt
  const a = await autoUpdate(env, newer, okFetch);
  assert.equal(a.buildUuid, "b-1");
  assert.equal(a.by, "cron");
  assert.deepEqual(calls, [[HOOK, "POST"]]);
  assert.equal((await autoUpdateInfo(env)).last.version, "0.49.0");
  // dieselbe Version nicht gleich noch einmal, eine neuere schon
  assert.equal(await autoUpdate(env, newer, okFetch), null);
  assert.equal((await autoUpdate(env, { ...newer, latest: "0.49.1" }, okFetch)).version, "0.49.1");
  assert.equal(calls.length, 2);
  // abgeschaltet oder ohne Hook → nichts
  assert.equal(await autoUpdate({ ...env, FORMS_CACHE: kv(), AUTO_UPDATE: "off" }, newer, okFetch), null);
  assert.equal(await autoUpdate({ FORMS_CACHE: kv() }, newer, okFetch), null);
  assert.deepEqual(await autoUpdateInfo({ FORMS_CACHE: kv(), UPDATE_DEPLOY_HOOK: HOOK, AUTO_UPDATE: "off" }), { configured: true, invalid: false, enabled: false, last: null });
  // Fehler werden gemerkt, nicht geworfen
  const failEnv = { FORMS_CACHE: kv(), UPDATE_DEPLOY_HOOK: HOOK };
  const bad = await triggerUpdate(failEnv, "0.49.0", "admin", async () => new Response("{}", { status: 404 }));
  assert.equal(bad.error, "http_404");
  assert.equal((await autoUpdateInfo(failEnv)).last.error, "http_404");
  assert.equal((await triggerUpdate(failEnv, "0.49.0", "admin", async () => { throw new TypeError("x"); })).error, "network_error");
  assert.equal((await triggerUpdate({ FORMS_CACHE: kv() }, "0.49.0", "admin", okFetch)).error, "no_hook");
  passed++;
  console.log("ok - Automatische Updates per Deploy Hook");
}

// ---------- Schutz der Einsendungen (v0.52) ----------
{
  const req = (ip = "203.0.113.7") => new Request("https://f.example.de/f/form12345678", { method: "POST", headers: { "cf-connecting-ip": ip } });
  const form = { id: "form12345678", turnstileRequired: true, e2eMode: "off", allowedOrigins: ["https://shop.example"], ui: { hostedPage: true } };

  // Ein gesperrter Absender darf das Kontingent des Formulars nicht verbrauchen
  let formHits = 0;
  const env = { RL_IP: { limit: async () => ({ success: false }) }, RL_FORM: { limit: async () => (formHits++, { success: true }) } };
  await assert.rejects(checkRateLimit(env, form, req()));
  assert.equal(formHits, 0);
  await checkRateLimit({ ...env, RL_IP: { limit: async () => ({ success: true }) } }, form, req());
  assert.equal(formHits, 1);
  assert.equal(rateLimitIp("203.0.113.7"), "203.0.113.7");
  assert.equal(rateLimitIp("2001:db8:1:2:aaaa::1"), rateLimitIp("2001:0db8:0001:0002:bbbb:cccc:dddd:eeee"));
  assert.notEqual(rateLimitIp("2001:db8:1:2::1"), rateLimitIp("2001:db8:1:3::1"));
  assert.equal(rateLimitIp("2001:db8::1"), "2001:db8:0:0::/64");
  passed++;
  console.log("ok - Rate Limit: erst Absender, dann Formular; IPv6 pro /64");

  // Turnstile-Token der gehosteten Seite trotz Origin-Allowlist
  const realFetch = globalThis.fetch;
  const verify = async (hostname, f = form) => {
    globalThis.fetch = async () => Response.json({ success: true, hostname });
    try {
      await verifyTurnstile({ TURNSTILE_SECRET: "x", PUBLIC_BASE_URL: "https://kontakt.example.de" }, f, "token", req());
      return true;
    } catch {
      return false;
    } finally {
      globalThis.fetch = realFetch;
    }
  };
  assert.equal(await verify("shop.example"), true);
  assert.equal(await verify("f.example.de"), true);
  assert.equal(await verify("kontakt.example.de"), true);
  assert.equal(await verify("evil.example"), false);
  assert.equal(await verify("f.example.de", { ...form, ui: { hostedPage: false } }), false);
  const from = (origin) => new Request("https://f.example.de/f/x", { method: "POST", headers: { origin } });
  checkOrigin(form, from("https://f.example.de"));
  assert.throws(() => checkOrigin({ ...form, ui: { hostedPage: false } }, from("https://f.example.de")));
  passed++;
  console.log("ok - Turnstile: gehostete Seite mit Origin-Allowlist");

  globalThis.fetch = async () => Response.json({ ok: false, error: "no_key" }, { status: 503 });
  await assert.rejects(fetchKey("https://f.example.de/f/x"), /no_key/);
  globalThis.fetch = realFetch;
  passed++;
  console.log("ok - embed.js: Fehler bei der Schlüsselabfrage bleibt ein Fehler");
}

test("Dateinamen: Emoji am Schnitt, Schreibrichtung, Sonderzeichen", () => {
  const long = cleanName(`${"a".repeat(115)}${"😀".repeat(5)}.pdf`);
  assert.ok(long.length <= 120 && long.endsWith(".pdf") && long.isWellFormed());
  disposition(long);
  assert.equal(cleanName("rechnung\u202efdp.exe"), "rechnungfdp.exe");
  assert.equal(cleanName("C:\\temp\\a.pdf"), "a.pdf");
  assert.ok(cleanName(`a.${"b".repeat(500)}`).length <= 120);
  assert.ok(!/['()]/.test(disposition("it's (1)\ud83d.pdf").split("UTF-8''")[1]));
});

test("embed.js: unverschlüsselt nur, wenn der Server es sagt und kein Fingerprint festgelegt ist", () => {
  assertKeyInfo({ e2e: "off" }, undefined);
  assertKeyInfo({ e2e: "hpke" }, "AAAA");
  assert.throws(() => assertKeyInfo({ e2e: "off" }, "AAAA BBBB"), /key_mismatch/);
  for (const bad of [{}, null, { e2e: "none" }]) assert.throws(() => assertKeyInfo(bad, undefined), /internal_error/);
});

test("Einbinde-Code: E2E-Formular schickt ohne embed.js nichts ab", () => {
  const base = { id: "form12345678", turnstileRequired: false, files: null, keys: [{ active: true, alg: "hpke-x25519-aes256gcm", fingerprint: "AB".repeat(32) }] };
  const e2e = embedSnippet({ ...base, e2eMode: "hpke" }, "https://f.example.de");
  assert.match(e2e, /<form [^>]*data-fingerprint="[^"]+" method="dialog">/);
  assert.doesNotMatch(e2e, /action=/);
  assert.match(embedSnippet({ ...base, e2eMode: "off" }, "https://f.example.de"), /<form [^>]*action="https:\/\/f\.example\.de\/f\/form12345678" method="POST">/);
});

console.log(`\n${passed} Tests bestanden`);
