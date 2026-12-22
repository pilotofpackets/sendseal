// Unit-Tests für @sendseal/channels (Node 22, direkt auf den TS-Quellen).
import assert from "node:assert/strict";
import { dotStuff, sendSmtp } from "../src/smtp.ts";
import { smtpAdapter } from "../src/adapters/smtp.ts";
import { emailAdapter } from "../src/adapters/email.ts";
import { ntfyAdapter } from "../src/adapters/ntfy.ts";
import { signalAdapter } from "../src/adapters/signal.ts";
import { slackAdapter } from "../src/adapters/slack.ts";
import { webhookAdapter } from "../src/adapters/webhook.ts";
import { isBlockedHost } from "../src/ssrf.ts";

let failed = 0;
const queue = [];
const t = (name, fn) => queue.push([name, fn]);

/**
 * In-Memory-SMTP-Server: antwortet zeilenweise wie ein echter Server.
 * opts: { starttls, auth: { user, pass }, rejectRcpt, greet }
 */
function fakeServer(opts = {}) {
  const state = { log: [], data: null, tls: false, authed: false };
  const make = () => {
    let push;
    const readable = new ReadableStream({ start: (c) => (push = (s) => c.enqueue(new TextEncoder().encode(s))) });
    let inData = false;
    let buf = "";
    const lines = [];
    const reply = (s) => push(s + "\r\n");
    const onLine = (l) => {
      if (inData) {
        if (l === ".") {
          inData = false;
          state.data = lines.join("\r\n");
          return reply("250 queued");
        }
        return lines.push(l.startsWith("..") ? l.slice(1) : l);
      }
      const up = l.toUpperCase();
      state.log.push((up.startsWith("AUTH") ? "AUTH" : l) + (state.tls ? " [tls]" : ""));
      if (up.startsWith("EHLO")) {
        const caps = ["fake"];
        if (opts.starttls && !state.tls) caps.push("STARTTLS");
        if (opts.authCaps) caps.push(opts.authCaps);
        caps.forEach((c, i) => reply((i === caps.length - 1 ? "250 " : "250-") + c));
      } else if (up === "STARTTLS") reply("220 go");
      else if (up.startsWith("AUTH PLAIN")) {
        const [, u, p] = Buffer.from(l.split(" ")[2], "base64").toString("utf8").split("\0");
        state.authed = u === opts.auth?.user && p === opts.auth?.pass;
        reply(state.authed ? "235 ok" : "535 5.7.8 nope");
      } else if (up === "AUTH LOGIN") {
        state.loginStep = 1;
        reply("334 VXNlcm5hbWU6");
      } else if (state.loginStep === 1) {
        state.loginUser = Buffer.from(l, "base64").toString("utf8");
        state.loginStep = 2;
        reply("334 UGFzc3dvcmQ6");
      } else if (state.loginStep === 2) {
        state.loginStep = 0;
        state.authed = state.loginUser === opts.auth?.user && Buffer.from(l, "base64").toString("utf8") === opts.auth?.pass;
        reply(state.authed ? "235 ok" : "535 nope");
      } else if (up.startsWith("MAIL FROM")) reply("250 ok");
      else if (up.startsWith("RCPT TO")) reply(opts.rejectRcpt ? "550 5.1.1 unknown" : opts.tempFail ? "451 4.3.0 try later" : "250 ok");
      else if (up === "DATA") {
        inData = true;
        reply("354 go");
      } else if (up === "QUIT") reply("221 bye");
      else reply("502 ?");
    };
    const writable = new WritableStream({
      write(chunk) {
        buf += new TextDecoder().decode(chunk);
        let i;
        while ((i = buf.indexOf("\r\n")) >= 0) {
          const l = buf.slice(0, i);
          buf = buf.slice(i + 2);
          onLine(l);
        }
      },
    });
    return {
      readable,
      writable,
      push,
      startTls() {
        state.tls = true;
        return make();
      },
      close: async () => {},
    };
  };
  const connect = (host, port, security) => {
    state.connected = { host, port, security };
    const s = make();
    if (opts.greet !== false) s.push(opts.greet ?? "220 fake ESMTP\r\n");
    return s;
  };
  return { state, connect };
}

const mail = (o = {}) => ({ host: "mail.example.com", port: 587, security: "starttls", from: "f@example.com", to: "t@example.com", helo: "example.com", data: "Subject: x\r\n\r\nHallo\r\n.Punkt am Anfang\r\n", ...o });

t("dotStuff: Punkte am Zeilenanfang, CRLF, Abschluss", () => {
  assert.equal(dotStuff("a\n.b\r\n..c"), "a\r\n..b\r\n...c\r\n.\r\n");
});

t("STARTTLS + AUTH PLAIN mit Umlauten im Passwort, Dot-Stuffing", async () => {
  const s = fakeServer({ starttls: true, authCaps: "AUTH PLAIN LOGIN", auth: { user: "max", pass: "geheim€" } });
  await sendSmtp(s.connect, mail({ username: "max", password: "geheim€" }), 2000);
  assert.deepEqual(s.state.log, ["EHLO example.com", "STARTTLS", "EHLO example.com [tls]", "AUTH [tls]", "MAIL FROM:<f@example.com> [tls]", "RCPT TO:<t@example.com> [tls]", "DATA [tls]", "QUIT [tls]"]);
  assert.ok(s.state.authed);
  assert.match(s.state.data, /\r\n\.Punkt am Anfang$/);
});

t("AUTH LOGIN, wenn der Server nur LOGIN kann", async () => {
  const s = fakeServer({ starttls: true, authCaps: "AUTH LOGIN", auth: { user: "max", pass: "pw" } });
  await sendSmtp(s.connect, mail({ username: "max", password: "pw" }), 2000);
  assert.ok(s.state.authed);
});

t("Fehler: falsches Passwort, Empfänger abgelehnt, 4xx, kein STARTTLS, Zeitüberschreitung", async () => {
  const code = async (srv, m, ms = 2000) => sendSmtp(srv.connect, m, ms).then(() => "ok", (e) => `${e.code}/${e.permanent ? "perm" : "temp"}`);
  assert.equal(await code(fakeServer({ starttls: true, authCaps: "AUTH PLAIN", auth: { user: "a", pass: "b" } }), mail({ username: "a", password: "x" })), "smtp_auth_failed/perm");
  assert.equal(await code(fakeServer({ starttls: true, rejectRcpt: true }), mail()), "smtp_rejected_recipient/perm");
  assert.equal(await code(fakeServer({ starttls: true, tempFail: true }), mail()), "smtp_rejected_recipient/temp");
  assert.equal(await code(fakeServer({ starttls: false }), mail()), "smtp_no_starttls/perm");
  assert.equal(await code(fakeServer({ greet: false }), mail(), 150), "timeout/temp");
  assert.equal(await code(fakeServer({ starttls: true }), mail({ to: "a@b.de>\r\nRCPT TO:<x@y.de" })), "smtp_config/perm");
});

const err0 = (cfg) => { try { smtpAdapter.parseConfig(cfg); return "ok"; } catch (e) { return e.message; } };
t("Konfiguration: Ports, Verschlüsselung, interne Hosts, Pflichtfelder", () => {
  const base = { host: "smtp.example.com", from: "f@example.com", to: "t@example.com" };
  assert.deepEqual(smtpAdapter.parseConfig({ ...base }), { ...base, to: ["t@example.com"], port: 587, security: "starttls" });
  const multi = smtpAdapter.parseConfig({ ...base, to: "a@example.com; b@example.com\nA@example.com", cc: ["c@example.com"] });
  assert.deepEqual(multi.to, ["a@example.com", "b@example.com"], "Liste, ohne Doppelte");
  assert.deepEqual(multi.cc, ["c@example.com"]);
  assert.match(err0({ ...base, to: "a@example.com, kaputt" }), /kaputt/);
  assert.match(err0({ ...base, to: Array.from({ length: 11 }, (_, i) => `a${i}@example.com`) }), /höchstens 10/);
  assert.equal(smtpAdapter.parseConfig({ ...base, security: "tls" }).port, 465);
  assert.equal(smtpAdapter.parseConfig({ ...base, port: "2525" }).port, 2525);
  const err = (cfg) => { try { smtpAdapter.parseConfig(cfg); return "ok"; } catch (e) { return e.message; } };
  assert.match(err({ ...base, port: 25 }), /Port 25/);
  assert.match(err({ ...base, host: "10.0.0.5" }), /internen Host/);
  assert.match(err({ ...base, host: "mail.local" }), /internen Host/);
  assert.match(err({ ...base, security: "none" }), /localhost/);
  assert.equal(err({ ...base, host: "localhost", security: "none", port: 2525 }), "ok");
  assert.match(err({ ...base, host: "localhost", security: "none", username: "u", password: "p" }), /verschlüsselte/);
  assert.match(err({ ...base, username: "u" }), /password/);
  assert.match(err({ ...base, from: "kaputt" }), /from/);
  assert.match(err({ ...base, host: "bad host" }), /Hostname/);
});

t("Adapter: unverschlüsselt nur mit allowInsecureSmtp, Fehler ohne Retry bei Ablehnung", async () => {
  const sub = { id: "sub_1", formId: "f", formName: "Kontakt", fields: { name: "Erika" }, subject: null, replyTo: "e@example.com", envelope: null, meta: { receivedAt: "2026-12-19T10:00:00Z", origin: null, country: null } };
  const cfg = smtpAdapter.parseConfig({ host: "localhost", security: "none", port: 2525, from: "f@example.com", to: "t@example.com" });
  const s = fakeServer();
  assert.deepEqual(await smtpAdapter.send(sub, cfg, { fetch, timeoutMs: 2000, smtpConnect: s.connect }), { ok: false, retryable: false, error: "smtp_insecure" });
  assert.deepEqual(await smtpAdapter.send(sub, cfg, { fetch, timeoutMs: 2000, smtpConnect: s.connect, allowInsecureSmtp: true }), { ok: true });
  assert.match(s.state.data, /^From: .*f@example\.com/m);
  assert.match(s.state.data, /^Reply-To: <e@example\.com>/m);
  const r = await smtpAdapter.send(sub, cfg, { fetch, timeoutMs: 2000, smtpConnect: fakeServer({ rejectRcpt: true }).connect, allowInsecureSmtp: true });
  assert.deepEqual(r, { ok: false, retryable: false, error: "smtp_rejected_recipient" });
});

t("SMTP: mehrere Empfänger und Cc – ein RCPT pro Adresse, Kopfzeilen To/Cc", async () => {
  const sub = { id: "sub_3", formId: "f", formName: "Kontakt", fields: { name: "Erika" }, subject: null, replyTo: null, envelope: null, meta: { receivedAt: "2026-12-20T10:00:00Z", origin: null, country: null } };
  const cfg = smtpAdapter.parseConfig({ host: "localhost", security: "none", port: 2525, from: "f@example.com", to: "a@example.com, b@example.com", cc: "c@example.com" });
  const s = fakeServer();
  assert.deepEqual(await smtpAdapter.send(sub, cfg, { fetch, timeoutMs: 2000, smtpConnect: s.connect, allowInsecureSmtp: true }), { ok: true });
  assert.deepEqual(s.state.log.filter((l) => l.startsWith("RCPT")), ["RCPT TO:<a@example.com>", "RCPT TO:<b@example.com>", "RCPT TO:<c@example.com>"]);
  assert.match(s.state.data, /^To: <a@example\.com>, <b@example\.com>$/m);
  assert.match(s.state.data, /^Cc: <c@example\.com>$/m);
});

t("E-Mail (Cloudflare): jeder Empfänger einzeln, teilweise zugestellt ohne Retry", async () => {
  const sub = { id: "sub_4", formId: "f", formName: "Kontakt", fields: { name: "Erika" }, subject: null, replyTo: null, envelope: null, meta: { receivedAt: "2026-12-20T10:00:00Z", origin: null, country: null } };
  const cfg = emailAdapter.parseConfig({ to: ["a@example.com", "b@example.com"], cc: "c@example.com" });
  assert.deepEqual(emailAdapter.parseConfig({ to: "alt@example.com" }), { to: ["alt@example.com"] }, "alte Konfiguration mit einer Adresse");
  const sent = [];
  const ok = await emailAdapter.send(sub, cfg, { fetch, timeoutMs: 1000, mailFrom: "f@example.com", sendRawEmail: async (_f, to, raw) => sent.push([to, raw]) });
  assert.deepEqual(ok, { ok: true });
  assert.deepEqual(sent.map((x) => x[0]), ["a@example.com", "b@example.com", "c@example.com"]);
  assert.match(sent[0][1], /^Cc: <c@example\.com>$/m);
  const partial = await emailAdapter.send(sub, cfg, { fetch, timeoutMs: 1000, mailFrom: "f@example.com", sendRawEmail: async (_f, to) => { if (to === "b@example.com") throw new Error("destination address not verified"); } });
  assert.deepEqual(partial, { ok: false, retryable: false, error: "email_partial" });
  const none = await emailAdapter.send(sub, cfg, { fetch, timeoutMs: 1000, mailFrom: "f@example.com", sendRawEmail: async () => { throw new Error("temporarily unavailable"); } });
  assert.deepEqual(none, { ok: false, retryable: true, error: "email_send_failed" });
});

t("E-Mail (Cloudflare): Fehlercodes des Email Service werden eingeordnet", async () => {
  const sub = { id: "sub_5", formId: "f", formName: "Kontakt", fields: { name: "Erika" }, subject: null, replyTo: null, envelope: null, meta: { receivedAt: "2026-12-20T10:00:00Z", origin: null, country: null } };
  const cfg = emailAdapter.parseConfig({ to: "a@example.com" });
  const fail = (err) => emailAdapter.send(sub, cfg, { fetch, timeoutMs: 1000, mailFrom: "f@example.com", sendRawEmail: async () => { throw err; } });
  const coded = (code, message = "x") => Object.assign(new Error(message), { code });
  for (const [err, error, retryable] of [
    [coded("E_SENDER_DOMAIN_NOT_CONFIGURED"), "email_sender_domain", false],
    [coded("E_SENDER_DOMAIN_NOT_AVAILABLE"), "email_sender_domain", false],
    [new Error("E_SENDER_NOT_VERIFIED: sender address not allowed"), "email_sender_domain", false],
    [coded("E_RECIPIENT_PLAN_RESTRICTED"), "email_recipient_unverified", false],
    [coded("E_RECIPIENT_NOT_ALLOWED"), "email_recipient_unverified", false],
    [coded("E_RECIPIENT_SUPPRESSED"), "email_recipient_suppressed", false],
    [coded("E_CONTENT_TOO_LARGE"), "email_send_failed", false],
    [coded("E_EMAIL_SENDING_NOT_READY"), "email_send_failed", true],
    [coded("E_RATE_LIMIT_EXCEEDED"), "email_send_failed", true],
    [coded("E_DELIVERY_FAILED", "destination not reachable"), "email_send_failed", true],
    [new Error("destination address not verified"), "email_send_failed", false],
  ]) assert.deepEqual(await fail(err), { ok: false, retryable, error }, String(err.code ?? err.message));
});

// ---- ntfy und Signal ----
const chatSub = { id: "sub_2", formId: "f", formName: "Kontakt", fields: { name: "Erika *fett*", message: "Hallo" }, subject: null, replyTo: null, envelope: null, meta: { receivedAt: "2026-12-20T10:00:00Z", origin: "https://www.example.de", country: null } };
function fakeFetch(status = 200) {
  const calls = [];
  return { calls, fetch: async (url, init) => (calls.push({ url, init, body: JSON.parse(init.body) }), new Response("{}", { status })) };
}

t("ntfy: Konfiguration mit Standardserver, Priorität und Prüfungen", () => {
  assert.deepEqual(ntfyAdapter.parseConfig({ topic: "sendseal-abc_123" }), { server: "https://ntfy.sh", topic: "sendseal-abc_123", priority: 3 });
  const c = ntfyAdapter.parseConfig({ server: "https://push.example.de/", topic: "t", token: "tk_abcdefgh", priority: "5" });
  assert.equal(c.server, "https://push.example.de");
  assert.equal(c.priority, 5);
  assert.throws(() => ntfyAdapter.parseConfig({ topic: "mit leerzeichen" }));
  assert.throws(() => ntfyAdapter.parseConfig({ topic: "t", server: "http://ntfy.sh" }));
  assert.throws(() => ntfyAdapter.parseConfig({ topic: "t", server: "https://192.168.1.5" }));
  assert.throws(() => ntfyAdapter.parseConfig({ topic: "t", priority: 9 }));
});

t("ntfy: sendet JSON an die Server-Wurzel mit Titel, Markdown und Token", async () => {
  const f = fakeFetch();
  const r = await ntfyAdapter.send(chatSub, ntfyAdapter.parseConfig({ topic: "abc", token: "tk_abcdefgh", priority: 4 }), { fetch: f.fetch, timeoutMs: 1000 });
  assert.equal(r.ok, true);
  assert.equal(f.calls[0].url, "https://ntfy.sh/");
  assert.equal(f.calls[0].init.headers.authorization, "Bearer tk_abcdefgh");
  const b = f.calls[0].body;
  assert.equal(b.topic, "abc");
  assert.equal(b.priority, 4);
  assert.equal(b.markdown, true);
  assert.match(b.title, /Kontakt/);
  assert.match(b.message, /Erika \\\*fett\\\*/, "Markdown entschärft");
});

t("ntfy: 429 wird wiederholt, 403 nicht", async () => {
  const cfg = ntfyAdapter.parseConfig({ topic: "abc" });
  assert.deepEqual(await ntfyAdapter.send(chatSub, cfg, { fetch: fakeFetch(429).fetch, timeoutMs: 1000 }), { ok: false, retryable: true, error: "http_429" });
  assert.equal((await ntfyAdapter.send(chatSub, cfg, { fetch: fakeFetch(403).fetch, timeoutMs: 1000 })).retryable, false);
});

t("Signal: Empfängerliste aus Text, Gruppen, Grenzen", () => {
  const c = signalAdapter.parseConfig({ apiUrl: "https://signal.example.de/", number: "+4915112345678", recipients: "+4917012345678, group.YWJjZGVmZ2hpams=, +4917012345678" });
  assert.equal(c.apiUrl, "https://signal.example.de");
  assert.deepEqual(c.recipients, ["+4917012345678", "group.YWJjZGVmZ2hpams="]);
  assert.throws(() => signalAdapter.parseConfig({ apiUrl: "https://signal.example.de", number: "015112345678", recipients: ["+4917012345678"] }));
  assert.throws(() => signalAdapter.parseConfig({ apiUrl: "https://signal.example.de", number: "+4915112345678", recipients: ["0170"] }));
  assert.throws(() => signalAdapter.parseConfig({ apiUrl: "https://localhost:8080", number: "+4915112345678", recipients: ["+4917012345678"] }));
  assert.throws(() => signalAdapter.parseConfig({ apiUrl: "https://signal.example.de", number: "+4915112345678", recipients: ["+4917012345678"], accessClientId: "abcdefgh.access" }));
});

t("Signal: POST /v2/send mit Absender, Empfängern und Access-Headern", async () => {
  const f = fakeFetch(201);
  const cfg = signalAdapter.parseConfig({ apiUrl: "https://signal.example.de", number: "+4915112345678", recipients: ["+4917012345678"], accessClientId: "abcdefgh.access", accessClientSecret: "geheim-123456789" });
  const r = await signalAdapter.send(chatSub, cfg, { fetch: f.fetch, timeoutMs: 1000 });
  assert.equal(r.ok, true);
  assert.equal(f.calls[0].url, "https://signal.example.de/v2/send");
  assert.equal(f.calls[0].init.headers["cf-access-client-id"], "abcdefgh.access");
  assert.deepEqual(f.calls[0].body.recipients, ["+4917012345678"]);
  assert.equal(f.calls[0].body.number, "+4915112345678");
  assert.match(f.calls[0].body.message, /Erika \*fett\*/, "Signal: Klartext ohne Escape");
});

t("Interne Adressen sind in jeder Schreibweise gesperrt", () => {
  const blocked = [
    "localhost", "intranet", "nas.local", "127.0.0.1", "127.1", "0x7f.0.0.1", "2130706433", "10.1.2.3", "169.254.169.254", "192.0.0.1", "0.0.0.0",
    "[::1]", "::1", "[::]", "[::7f00:1]", "[::ffff:127.0.0.1]", "[64:ff9b::a9fe:a9fe]", "[2002:7f00:1::]", "[2001:0:1::1]", "[fd00::1]", "[fe80::1]", "[ff02::1]", "",
  ];
  for (const h of blocked) assert.equal(isBlockedHost(h), true, h);
  for (const h of ["example.de", "hooks.slack.com", "8.8.8.8", "192.0.1.1", "[2606:4700::1111]", "2a00:1450:4001::200e", "[2001:4860:4860::8888]"]) {
    assert.equal(isBlockedHost(h), false, h);
  }
});

t("Slack, Webhook und SMTP lehnen interne Ziele ab", () => {
  const smtp = { security: "tls", username: "u", password: "p", from: "a@example.de", to: "b@example.de" };
  for (const h of ["127.0.0.1", "127.1", "[::7f00:1]", "intranet"]) {
    assert.throws(() => slackAdapter.parseConfig({ webhookUrl: `https://${h}/x` }), /internen Host/, h);
    assert.throws(() => webhookAdapter.parseConfig({ url: `https://${h}/x`, secret: "0123456789abcdef" }), /internen Host/, h);
  }
  assert.throws(() => smtpAdapter.parseConfig({ ...smtp, host: "127.1" }), /internen Host/);
  assert.equal(slackAdapter.parseConfig({ webhookUrl: "https://hooks.slack.com/services/a/b" }).webhookUrl, "https://hooks.slack.com/services/a/b");
  assert.equal(slackAdapter.parseConfig({ webhookUrl: "https://chat.example.de/hooks/x" }).webhookUrl, "https://chat.example.de/hooks/x");
});

console.log("@sendseal/channels – SMTP, ntfy, Signal");
for (const [name, fn] of queue) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n    ${err.message}`);
  }
}
if (failed) process.exit(1);
console.log("\nAlle Tests bestanden");
